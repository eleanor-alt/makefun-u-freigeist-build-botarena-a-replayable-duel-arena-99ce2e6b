// BotArena screens: arena (live duel), replay, leaderboard, version
// comparison and the developer page. Every number on every screen comes
// from runDuel / runRoundRobinLeaderboard / compareBotVersions — the same
// deterministic engine, never hard-coded results.

import { runDuel, START_CAPACITY } from "./engine.js";
import { BOT_ROSTER, ALL_BOT_VERSIONS, BOT_FAMILIES, botById, botVersionsOf } from "./bots.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "./analysis.js";
import { exportDuelLogJson, downloadDuelLog, importDuelLogJson } from "./log-io.js";

const $ = (selector) => document.querySelector(selector);
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const params = new URLSearchParams(location.search);
const shot = params.get("shot");

const state = {
  screen: "arena",
  arena: { aId: "sprint-v2", bId: "rechner-v2", seed: "424242", cursor: 0, playing: false, timer: null, log: null },
  replay: { aId: "sprint-v2", bId: "rechner-v2", seed: "424242", cursor: 42, log: null, imported: false },
  leaderboard: { seedBase: 1000, seedCount: 20, result: null },
  versions: { family: "Sprint", opponentIds: ["marge-v2", "taktik-v2", "rechner-v2"], seedBase: 2000, seedCount: 8, result: null },
  developer: { status: "", statusKind: "" },
};

function freshDuel(side) {
  side.log = runDuel(botById(side.aId), botById(side.bId), side.seed);
  return side.log;
}
freshDuel(state.arena);
freshDuel(state.replay);

// --- shared duel-state helpers ------------------------------------------------

function flatRounds(log) {
  return log.legs.flatMap((leg) => leg.rounds.map((round) => ({ leg: leg.leg, legInfo: leg, round })));
}

// Scores and capacity after `cursor` revealed rounds (0..60), from botA/botB's view.
function stateAtCursor(log, cursor) {
  const rounds = flatRounds(log);
  let scoreA = 0, scoreB = 0;
  let capacityA = START_CAPACITY, capacityB = START_CAPACITY;
  for (let i = 0; i < cursor; i++) {
    const { leg, round } = rounds[i];
    if (round.winnerSeat !== 0) {
      const winnerIsA = (leg === 1) === (round.winnerSeat === 1);
      if (winnerIsA) scoreA += round.profit; else scoreB += round.profit;
    }
    // capacityAfter is [seat1, seat2]; botA is seat 1 in leg 1, seat 2 in leg 2.
    capacityA = leg === 1 ? round.capacityAfter[0] : round.capacityAfter[1];
    capacityB = leg === 1 ? round.capacityAfter[1] : round.capacityAfter[0];
  }
  return { scoreA, scoreB, capacityA, capacityB };
}

function seatOfBotA(leg) { return leg === 1 ? 1 : 2; }

function botOptions(selectedId, versions = false) {
  const bots = versions ? ALL_BOT_VERSIONS : BOT_ROSTER;
  return bots.map((bot) =>
    `<option value="${bot.id}" ${bot.id === selectedId ? "selected" : ""}>${esc(bot.name)}</option>`).join("");
}

function seedHashBanner(log) {
  return `<div class="seed-hash">
    <span><span class="label">SEED&nbsp;</span><span class="value">${esc(log.seed)}</span></span>
    <span><span class="label">LOG HASH&nbsp;</span><span class="value hash-value">${esc(log.hash)}</span></span>
    <span class="muted">same seed + same bots = same log</span>
  </div>`;
}

function bidChip(entry, revealed) {
  if (!revealed) return `<div class="bid-chip"><span class="bid">•••</span><small>sealed bid</small></div>`;
  if (entry.bid === null) return `<div class="bid-chip"><span class="bid pass">PASS</span><small>${esc(entry.reason)}</small></div>`;
  return `<div class="bid-chip"><span class="bid">${entry.bid}</span><small>${entry.valid ? "valid bid" : esc(entry.reason)}</small></div>`;
}

function botCard({ bot, sideClass, seat, score, capacity, entry, revealed, won }) {
  const pct = Math.round((capacity / START_CAPACITY) * 100);
  return `<section class="bot-card ${sideClass} ${won ? "won" : ""}">
    <div class="seat">Seat ${seat}${seat === 1 ? " · wins ties" : ""}</div>
    <h2>${esc(bot.name)}</h2>
    <p class="desc">${esc(bot.description)}</p>
    <div class="score-row">
      <div class="score"><small>Score</small>${score}</div>
      ${bidChip(entry, revealed)}
    </div>
    <div class="capacity">
      <div class="cap-label"><span>Capacity left</span><strong>${capacity} / ${START_CAPACITY} units</strong></div>
      <div class="cap-bar"><div class="cap-fill" style="width:${pct}%"></div></div>
    </div>
  </section>`;
}

function orderTrack(log, cursor, displayIndex) {
  return log.legs.map((leg, legIdx) => {
    const chips = leg.rounds.map((round, i) => {
      const flatIndex = legIdx * 30 + i;
      let cls = "";
      if (flatIndex < cursor) {
        if (round.winnerSeat === 0) cls = "win-none";
        else cls = ((leg.leg === 1) === (round.winnerSeat === 1)) ? "win-a" : "win-b";
      }
      if (flatIndex === displayIndex) cls += " current";
      return `<span class="${cls}" title="Leg ${leg.leg} order ${round.order}: size ${round.size}, ceiling ${round.ceiling}">${round.order}</span>`;
    }).join("");
    return `<div class="track-label">Leg ${leg.leg} — ${esc(leg.seat1.name)} in seat 1 (tie priority), ${esc(leg.seat2.name)} in seat 2</div>
      <div class="track">${chips}</div>`;
  }).join("");
}

function roundRow(log, leg, round, current = false) {
  const [first, second] = round.bids;
  const winner = round.winnerSeat === 0 ? '<span class="muted">nobody</span>'
    : `<span class="${(leg === 1) === (round.winnerSeat === 1) ? "win-a-text" : "win-b-text"}">${esc(round.bids[round.winnerSeat - 1].name)}</span>`;
  const bidText = (e) => e.bid === null ? "pass" : e.valid ? String(e.bid) : `${e.bid} ✗`;
  return `<tr class="${current ? "current" : ""}">
    <td class="num">${leg}.${round.order}</td><td class="num">${round.size}</td>
    <td class="num">${round.ceiling}</td><td class="num">${round.cost}</td>
    <td class="num">${bidText(first)}</td><td class="num">${bidText(second)}</td>
    <td>${winner}</td><td class="num">${round.profit ? "+" + round.profit : "—"}</td>
    <td class="num">${round.scoreAfter[0]} : ${round.scoreAfter[1]}</td>
    <td class="num">${round.capacityAfter[0]} / ${round.capacityAfter[1]}</td></tr>`;
}

const ROUND_TABLE_HEAD = `<thead><tr><th class="num">Leg.order</th><th class="num">Size</th>
  <th class="num">Ceiling</th><th class="num">Cost</th><th class="num">Seat 1</th><th class="num">Seat 2</th>
  <th>Winner</th><th class="num">Profit</th><th class="num">Leg score</th><th class="num">Capacity</th></tr></thead>`;

// --- screen 1: arena / live duel ----------------------------------------------

function renderArena() {
  const side = state.arena;
  const log = side.log;
  const rounds = flatRounds(log);
  const cursor = side.cursor;
  const displayIndex = Math.min(Math.max(cursor - 1, 0), 59);
  const { leg, round } = rounds[displayIndex];
  const revealed = cursor > displayIndex;
  const at = stateAtCursor(log, cursor);
  const botA = botById(side.aId), botB = botById(side.bId);
  const seatA = seatOfBotA(leg);
  const entryA = round.bids[seatA - 1], entryB = round.bids[2 - seatA];
  const winnerIsA = revealed && round.winnerSeat === seatA;
  const winnerIsB = revealed && round.winnerSeat !== 0 && round.winnerSeat !== seatA;
  const finished = cursor >= 60;
  const recent = rounds.slice(Math.max(0, cursor - 7), cursor).reverse();

  $("#screen").innerHTML = `
    <div class="controls">
      <label>Bot A <select id="arena-a">${botOptions(side.aId)}</select></label>
      <label>Bot B <select id="arena-b">${botOptions(side.bId)}</select></label>
      <label>Seed <input id="arena-seed" class="seed" type="text" value="${esc(side.seed)}"></label>
      <button class="action" id="arena-new">New duel</button>
      <span class="muted">30 orders, played twice with seats swapped. Seat 1 wins equal bids.</span>
    </div>
    ${seedHashBanner(log)}
    <div class="stage">
      ${botCard({ bot: botA, sideClass: "side-a", seat: seatA, score: at.scoreA, capacity: at.capacityA, entry: entryA, revealed, won: winnerIsA })}
      <section class="panel order-card">
        <div class="leg-line">Leg ${leg} of 2 · seats ${leg === 1 ? "as drawn" : "swapped, capacity reset to 24"}</div>
        <h2>Order ${round.order} / 30</h2>
        <div class="size-blocks">${Array.from({ length: 5 }, (_, i) =>
          `<span class="${i < round.size ? "filled" : ""}">${i < round.size ? "▣" : "·"}</span>`).join("")}</div>
        <div class="order-facts">
          <div>Size<strong>${round.size}</strong></div>
          <div>Ceiling<strong>${round.ceiling}</strong></div>
          <div>Cost<strong>${round.cost}</strong></div>
          <div>Max profit<strong>${Math.max(0, round.ceiling - round.cost)}</strong></div>
        </div>
        <div class="why">${finished
          ? `<strong>Duel finished:</strong> ${esc(log.winnerName)}${log.winner === "draw" ? "" : " wins"} — totals ${log.totals.botA} : ${log.totals.botB} over both legs. Open it in Replay from seed ${esc(log.seed)}.`
          : revealed ? `<strong>Why:</strong> ${esc(round.why)}`
          : `Both bots see size ${round.size}, ceiling ${round.ceiling} and their own capacity, then bid in secret. A valid bid is above cost ${round.cost} and at most ${round.ceiling}; the lowest valid bid wins.`}</div>
        <div class="transport">
          <button class="ghost" id="arena-back" ${cursor === 0 ? "disabled" : ""}>⏮ Step back</button>
          <button class="action" id="arena-play">${side.playing ? "⏸ Pause" : "▶ Play"}</button>
          <button class="ghost" id="arena-step" ${finished ? "disabled" : ""}>Step forward ⏭</button>
          <span class="progress">${cursor} / 60 orders revealed</span>
        </div>
      </section>
      ${botCard({ bot: botB, sideClass: "side-b", seat: 3 - seatA, score: at.scoreB, capacity: at.capacityB, entry: entryB, revealed, won: winnerIsB })}
    </div>
    <section class="panel">${orderTrack(log, cursor, displayIndex)}</section>
    <section class="panel" style="margin-top:14px">
      <h3 style="margin:0 0 8px">Revealed orders <span class="muted">(amber = ${esc(botA.name)}, cyan = ${esc(botB.name)})</span></h3>
      ${recent.length ? `<table>${ROUND_TABLE_HEAD}<tbody>${recent.map(({ leg: l, round: r }) => roundRow(log, l, r)).join("")}</tbody></table>`
        : `<p class="muted" style="margin:0">Nothing revealed yet — press Play or Step forward. The full log, with its hash, is exportable on the Developer page.</p>`}
    </section>`;

  const restart = () => {
    stopArenaPlayback();
    side.aId = $("#arena-a").value; side.bId = $("#arena-b").value;
    side.seed = $("#arena-seed").value.trim() || "1";
    side.cursor = 0; freshDuel(side); renderArena();
  };
  $("#arena-new").onclick = restart;
  $("#arena-a").onchange = restart;
  $("#arena-b").onchange = restart;
  $("#arena-step").onclick = () => { side.cursor = Math.min(60, side.cursor + 1); renderArena(); };
  $("#arena-back").onclick = () => { stopArenaPlayback(); side.cursor = Math.max(0, side.cursor - 1); renderArena(); };
  $("#arena-play").onclick = () => side.playing ? (stopArenaPlayback(), renderArena()) : startArenaPlayback();
}

function startArenaPlayback() {
  const side = state.arena;
  if (side.cursor >= 60) side.cursor = 0;
  side.playing = true;
  side.timer = setInterval(() => {
    side.cursor = Math.min(60, side.cursor + 1);
    if (side.cursor >= 60) stopArenaPlayback();
    if (state.screen === "arena") renderArena();
  }, 850);
  renderArena();
}
function stopArenaPlayback() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

// --- screen 2: replay -----------------------------------------------------------

function renderReplay() {
  const side = state.replay;
  const log = side.log;
  const rounds = flatRounds(log);
  side.cursor = Math.max(1, Math.min(60, side.cursor));
  const { leg, round } = rounds[side.cursor - 1];
  const at = stateAtCursor(log, side.cursor);
  const seatA = seatOfBotA(leg);

  $("#screen").innerHTML = `
    <h2 class="screen-title">Replay a finished duel from its seed</h2>
    <p class="lede">The seed and the two bots rebuild the identical duel — all 60 orders, both legs.
      Step through it and read why every order was won or lost. ${side.imported
        ? "<strong>This log was imported from JSON and its hash verified.</strong>" : ""}</p>
    <div class="controls">
      <label>Bot A <select id="replay-a">${botOptions(side.aId, true)}</select></label>
      <label>Bot B <select id="replay-b">${botOptions(side.bId, true)}</select></label>
      <label>Seed <input id="replay-seed" class="seed" type="text" value="${esc(side.seed)}"></label>
      <button class="action" id="replay-open">Open replay from seed</button>
      <button class="ghost" id="replay-export">Export this log (JSON)</button>
    </div>
    ${seedHashBanner(log)}
    <section class="panel" style="margin-bottom:14px">
      <div class="transport" style="justify-content:flex-start;margin:0 0 8px">
        <button class="ghost" id="replay-back">⏮ Step back</button>
        <input type="range" id="replay-slider" min="1" max="60" value="${side.cursor}" aria-label="Replay order">
        <button class="ghost" id="replay-step">Step forward ⏭</button>
        <span class="progress">leg ${leg}, order ${round.order} / 30 · step ${side.cursor} / 60</span>
      </div>
      <div class="why" style="margin:0">
        <strong>Leg ${leg}, order ${round.order}:</strong> size ${round.size}, ceiling ${round.ceiling}, cost ${round.cost}.
        ${esc(round.bids[0].name)} (seat 1) bid ${round.bids[0].bid ?? "pass"}; ${esc(round.bids[1].name)} (seat 2) bid ${round.bids[1].bid ?? "pass"}.
        ${esc(round.why)}
        Running totals after this order: ${esc(log.botA.name)} ${at.scoreA} : ${at.scoreB} ${esc(log.botB.name)}
        · capacity left ${at.capacityA} / ${at.capacityB}.
        ${side.cursor === 60 ? `<strong>Final: ${esc(log.winnerName)}${log.winner === "draw" ? "" : " wins"} ${log.totals.botA} : ${log.totals.botB}.</strong>` : ""}
      </div>
    </section>
    <div class="grid-2">
      ${log.legs.map((legInfo) => `<section class="panel">
        <h3 style="margin:0 0 8px">Leg ${legInfo.leg} — seat 1: ${esc(legInfo.seat1.name)} · seat 2: ${esc(legInfo.seat2.name)}
          <span class="muted">(leg score ${legInfo.scores[0]} : ${legInfo.scores[1]})</span></h3>
        <table class="compact">${ROUND_TABLE_HEAD}<tbody>
          ${legInfo.rounds.map((r) => roundRow(log, legInfo.leg, r, legInfo.leg === leg && r.order === round.order)).join("")}
        </tbody></table></section>`).join("")}
    </div>`;

  $("#replay-open").onclick = () => {
    side.aId = $("#replay-a").value; side.bId = $("#replay-b").value;
    side.seed = $("#replay-seed").value.trim() || "1";
    side.imported = false; side.cursor = 1; freshDuel(side); renderReplay();
  };
  $("#replay-export").onclick = () => downloadDuelLog(log);
  $("#replay-step").onclick = () => { side.cursor = Math.min(60, side.cursor + 1); renderReplay(); };
  $("#replay-back").onclick = () => { side.cursor = Math.max(1, side.cursor - 1); renderReplay(); };
  $("#replay-slider").oninput = (event) => { side.cursor = Number(event.target.value); renderReplay(); };
}

// --- screen 3: leaderboard -------------------------------------------------------

function renderLeaderboard() {
  const side = state.leaderboard;
  if (!side.result) {
    const seeds = Array.from({ length: side.seedCount }, (_, i) => side.seedBase + i);
    side.result = runRoundRobinLeaderboard(BOT_ROSTER, seeds);
  }
  const { rows, matrix } = side.result;
  const cellFor = (a, b) => a.id === b.id ? '<td class="self">—</td>'
    : `<td>${matrix.get(`${a.id}|${b.id}`).wins}–${matrix.get(`${a.id}|${b.id}`).draws}–${matrix.get(`${a.id}|${b.id}`).losses}</td>`;

  $("#screen").innerHTML = `
    <h2 class="screen-title">Leaderboard — round-robin of all built-in bots</h2>
    <p class="lede">Every pair duels on the same ${side.seedCount} seeds (${side.seedBase}–${side.seedBase + side.seedCount - 1}).
      Each duel plays its 30 orders twice with the seats swapped, so both seat orders count for every pair.
      League points: <strong>3 per win, 1 per draw</strong>.</p>
    <div class="controls">
      <label>First seed <input id="lb-seed" class="seed" type="number" value="${side.seedBase}"></label>
      <label>Seeds per pair <input id="lb-count" type="number" min="1" max="60" value="${side.seedCount}" style="width:90px"></label>
      <button class="action" id="lb-run">Run round-robin</button>
      <span class="muted">${rows.length} bots · ${rows.length * (rows.length - 1) / 2} pairs · ${side.seedCount} duels per pair · ${rows[0].played} duels each</span>
    </div>
    <div class="grid-2" style="grid-template-columns:1.25fr 1fr">
      <section class="panel">
        <table>
          <thead><tr><th class="num">#</th><th>Bot</th><th class="num">Played</th><th class="num">Wins</th>
            <th class="num">Draws</th><th class="num">Losses</th><th class="num">League points</th><th class="num">Average score</th></tr></thead>
          <tbody>${rows.map((row, i) => `<tr>
            <td class="num">${i + 1}</td>
            <td style="white-space:nowrap"><strong>${esc(row.bot.name)}</strong></td>
            <td class="num">${row.played}</td><td class="num">${row.wins}</td><td class="num">${row.draws}</td>
            <td class="num">${row.losses}</td><td class="num"><strong>${row.points}</strong></td>
            <td class="num">${row.averageScore.toFixed(1)}</td></tr>`).join("")}</tbody>
        </table>
        <p class="muted" style="font-size:13.5px;margin:12px 0 0">${rows.map((row) =>
          `<strong>${esc(row.bot.family)}</strong> — ${esc(row.bot.description)}`).join("<br>")}</p>
      </section>
      <section class="panel">
        <h3 style="margin:0 0 8px">Head-to-head <span class="muted">(row bot's wins–draws–losses)</span></h3>
        <table class="matrix">
          <thead><tr><th></th>${rows.map((row) => `<th>${esc(row.bot.family)}</th>`).join("")}</tr></thead>
          <tbody>${rows.map((row) => `<tr><th>${esc(row.bot.family)}</th>${rows.map((other) => cellFor(row.bot, other.bot)).join("")}</tr>`).join("")}</tbody>
        </table>
        <p class="muted" style="font-size:13.5px">Sprint wins the most duels on volume; Rechner and Sparsam post the
          highest average scores by refusing thin orders. Zufall-fix is the seeded-random baseline every real
          strategy must beat. Re-run with another seed base — the table is recomputed by the engine, not stored.</p>
      </section>
    </div>`;

  $("#lb-run").onclick = () => {
    side.seedBase = Number($("#lb-seed").value) || 1000;
    side.seedCount = Math.max(1, Math.min(60, Number($("#lb-count").value) || 20));
    side.result = null; renderLeaderboard();
  };
}

// --- screen 4: version comparison -------------------------------------------------

function outcomeText(outcome, comparedName, opponentName) {
  if (outcome.who === "nobody") return "nobody (no valid bid)";
  if (outcome.who === "compared") return `${comparedName} +${outcome.profit}`;
  return `${opponentName} +${outcome.profit}`;
}

function renderVersions() {
  const side = state.versions;
  const [versionX, versionY] = botVersionsOf(side.family);
  if (!side.result) {
    const seeds = Array.from({ length: side.seedCount }, (_, i) => side.seedBase + i);
    side.result = compareBotVersions(versionX, versionY, side.opponentIds.map(botById), seeds);
  }
  const result = side.result;
  const maxBar = Math.max(...result.perOpponent.flatMap((row) => [row.scoreX, row.scoreY]), 1);
  const diffClass = result.diff > 0 ? "diff-up" : result.diff < 0 ? "diff-down" : "";

  $("#screen").innerHTML = `
    <h2 class="screen-title">Version comparison — did the new bot actually get better?</h2>
    <p class="lede"><strong>${esc(versionX.name)}</strong> and <strong>${esc(versionY.name)}</strong> face the
      <em>same three opponents</em> on the <em>same ${side.seedCount} seeds</em> (${side.seedBase}–${side.seedBase + side.seedCount - 1}),
      ${result.duelsEach} duels each, so every point of difference comes from the strategy change, not the draw.</p>
    <div class="controls">
      <label>Bot family <select id="ver-family">${BOT_FAMILIES.map((family) =>
        `<option ${family === side.family ? "selected" : ""}>${esc(family)}</option>`).join("")}</select></label>
      ${side.opponentIds.map((id, i) => `<label>Opponent ${i + 1} <select id="ver-opp-${i}">${botOptions(id)}</select></label>`).join("")}
      <label>First seed <input id="ver-seed" class="seed" type="number" value="${side.seedBase}"></label>
      <button class="action" id="ver-run">Compare versions</button>
    </div>
    <div class="grid-3" style="margin-bottom:14px">
      <section class="panel"><div class="muted">${esc(versionX.name)} — total score · ${result.winsX} wins, ${result.drawsX} draws</div>
        <div class="big-number">${result.totalX}</div><p class="muted" style="margin:6px 0 0">${esc(versionX.description)}</p></section>
      <section class="panel"><div class="muted">${esc(versionY.name)} — total score · ${result.winsY} wins, ${result.drawsY} draws</div>
        <div class="big-number">${result.totalY}</div><p class="muted" style="margin:6px 0 0">${esc(versionY.description)}</p></section>
      <section class="panel"><div class="muted">Difference (${esc(versionY.version)} − ${esc(versionX.version)})</div>
        <div class="big-number ${diffClass}">${result.diff > 0 ? "+" : ""}${result.diff}</div>
        <p class="muted" style="margin:6px 0 0">${result.changedOrders.length} of ${result.duelsEach * 60} orders changed outcome between the versions.</p></section>
    </div>
    <div class="grid-2" style="grid-template-columns:1fr 1.3fr">
      <section class="panel">
        <h3 style="margin:0 0 10px">Same opponents, same seeds</h3>
        ${result.perOpponent.map((row) => `
          <div class="bar-row"><span>${esc(versionX.name)} vs ${esc(row.opponent.family)}</span>
            <div class="bar-track"><div class="bar-fill x" style="width:${Math.round(row.scoreX / maxBar * 100)}%"></div></div>
            <strong class="num">${row.scoreX}</strong></div>
          <div class="bar-row"><span>${esc(versionY.name)} vs ${esc(row.opponent.family)}</span>
            <div class="bar-track"><div class="bar-fill y" style="width:${Math.round(row.scoreY / maxBar * 100)}%"></div></div>
            <strong class="num">${row.scoreY}</strong></div>
          <p class="muted" style="margin:2px 0 12px;font-size:13.5px">opponent scored ${row.opponentVsX} against ${esc(versionX.version)},
            ${row.opponentVsY} against ${esc(versionY.version)} · diff
            <strong class="${row.diff > 0 ? "diff-up" : row.diff < 0 ? "diff-down" : ""}">${row.diff > 0 ? "+" : ""}${row.diff}</strong></p>`).join("")}
      </section>
      <section class="panel">
        <h3 style="margin:0 0 8px">Orders where the result changed <span class="muted">(first 14 of ${result.changedOrders.length})</span></h3>
        <table>
          <thead><tr><th>Opponent</th><th class="num">Seed</th><th class="num">Leg.order</th><th class="num">Size / ceiling</th>
            <th class="num">Bid ${esc(versionX.version)} → ${esc(versionY.version)}</th><th>Outcome ${esc(versionX.version)} → ${esc(versionY.version)}</th></tr></thead>
          <tbody>${result.changedOrders.slice(0, 14).map((change) => `<tr>
            <td>${esc(change.opponent)}</td><td class="num">${esc(change.seed)}</td>
            <td class="num">${change.leg}.${change.order}</td><td class="num">${change.size} / ${change.ceiling}</td>
            <td class="num">${change.bidX ?? "pass"} → ${change.bidY ?? "pass"}</td>
            <td>${esc(outcomeText(change.before, versionX.name, change.opponent))} → <strong>${esc(outcomeText(change.after, versionY.name, change.opponent))}</strong></td>
          </tr>`).join("")}</tbody>
        </table>
      </section>
    </div>`;

  const rerun = () => {
    side.family = $("#ver-family").value;
    side.opponentIds = [0, 1, 2].map((i) => $("#ver-opp-" + i).value);
    side.seedBase = Number($("#ver-seed").value) || 2000;
    side.result = null; renderVersions();
  };
  $("#ver-run").onclick = rerun;
  $("#ver-family").onchange = rerun;
}

// --- screen 5: developer page -------------------------------------------------------

const BOT_INTERFACE_CODE = `// A bot is a plain object. create() runs once per leg and returns
// the bid function, so a bot may keep private per-leg state.
export const myBot = {
  id: "my-bot-v1", family: "MyBot", name: "MyBot v1", version: "v1",
  description: "Bids cost + 2 per unit when the ceiling allows it.",
  create(seed, seat, leg) {
    // seed: duel seed (string) · seat: 1 or 2 · leg: 1 or 2
    return function bid(visibleState) {
      const { size, ceiling, cost, capacityLeft, ordersLeft } = visibleState;
      if (capacityLeft < size) return null;        // pass: cannot carry it
      if (ceiling <= cost) return null;            // no valid bid exists
      const wanted = cost + 2 * size;
      return wanted <= ceiling ? wanted : null;    // integer bid, or pass
    };
  },
};
// To add it: define it in bots.js and add its maker to FAMILIES.
// It then appears in the arena, the leaderboard and comparisons.`;

function renderDeveloper() {
  const log = state.arena.log;
  $("#screen").innerHTML = `
    <h2 class="screen-title">Developer page — bot interface &amp; duel-log JSON</h2>
    <p class="lede">A bot is a JavaScript function that receives the visible state and returns an integer bid
      or <code>null</code> to pass. It sees the order and its <em>own</em> capacity — never the opponent's bid,
      capacity or score. Determinism is the contract: same seed, seat and leg must give the same bids.</p>
    <div class="grid-2" style="margin-bottom:14px">
      <section class="panel"><h3 style="margin:0 0 10px">The bot interface (<code>bots.js</code>)</h3>
        <pre class="code">${esc(BOT_INTERFACE_CODE)}</pre></section>
      <section class="panel"><h3 style="margin:0 0 10px">The visible state, field by field</h3>
        <table><tbody>
          ${[
            ["orderIndex / ordersTotal / ordersLeft", "which of the 30 orders this is, and how many follow"],
            ["size", "capacity units the order needs (1–5)"],
            ["ceiling", "highest allowed bid (8–28 points)"],
            ["cost / costPerUnit", "your cost if you win: size × 3 points"],
            ["capacityLeft", "your own units left this leg (starts at 24)"],
            ["myScore", "your points so far this leg"],
            ["seat / leg", "seat 1 wins equal bids; leg 2 swaps the seats"],
          ].map(([field, meaning]) => `<tr><td><code>${field}</code></td><td>${meaning}</td></tr>`).join("")}
        </tbody></table>
        <h3 style="margin:16px 0 8px">Built-in bots</h3>
        <table><tbody>${BOT_ROSTER.map((bot) =>
          `<tr><td><strong>${esc(bot.name)}</strong></td><td>${esc(bot.description)}</td></tr>`).join("")}</tbody></table>
      </section>
    </div>
    <div class="grid-2">
      <section class="panel">
        <h3 style="margin:0 0 8px">Export a full duel log (JSON)</h3>
        <p class="muted" style="margin:0 0 10px">The current arena duel — ${esc(log.botA.name)} vs ${esc(log.botB.name)},
          seed ${esc(log.seed)}, hash <code>${esc(log.hash)}</code>. The export holds the seed, both bots, all 30 orders,
          both legs with every bid and its reason, the totals and the hash.</p>
        <textarea class="log-box" id="dev-export" readonly>${esc(exportDuelLogJson(log))}</textarea>
        <div class="transport" style="justify-content:flex-start">
          <button class="action" id="dev-download">Download duel log</button>
          <button class="ghost" id="dev-copy">Copy JSON</button>
        </div>
      </section>
      <section class="panel">
        <h3 style="margin:0 0 8px">Import a duel log (JSON)</h3>
        <p class="muted" style="margin:0 0 10px">Paste an exported log or choose its file. The shape and the
          log hash are verified before anything is replayed, so a changed log is rejected, not shown.</p>
        <textarea class="log-box" id="dev-import" placeholder='{"format": "botarena-duel-log/1", "seed": "424242", …}'></textarea>
        <div class="transport" style="justify-content:flex-start">
          <button class="action" id="dev-import-btn">Verify &amp; open in Replay</button>
          <input type="file" id="dev-import-file" accept="application/json,.json">
        </div>
        <div class="status ${state.developer.statusKind}" id="dev-status">${esc(state.developer.status)}</div>
      </section>
    </div>`;

  $("#dev-download").onclick = () => downloadDuelLog(log);
  $("#dev-copy").onclick = async () => {
    try { await navigator.clipboard.writeText(exportDuelLogJson(log)); setDeveloperStatus("Duel log JSON copied.", "ok"); }
    catch { $("#dev-export").select(); setDeveloperStatus("Clipboard unavailable — the JSON is selected, copy it manually.", "err"); }
  };
  const doImport = (text) => {
    try {
      const imported = importDuelLogJson(text);
      state.replay.log = imported;
      state.replay.seed = imported.seed;
      state.replay.aId = imported.botA.id; state.replay.bId = imported.botB.id;
      state.replay.cursor = 1; state.replay.imported = true;
      setDeveloperStatus(`Log verified (hash ${imported.hash}) — opening it in Replay.`, "ok");
      switchScreen("replay");
    } catch (error) {
      setDeveloperStatus(error.message, "err");
    }
  };
  $("#dev-import-btn").onclick = () => doImport($("#dev-import").value);
  $("#dev-import-file").onchange = async (event) => {
    const file = event.target.files[0];
    if (file) doImport(await file.text());
  };
}

function setDeveloperStatus(text, kind) {
  state.developer.status = text;
  state.developer.statusKind = kind;
  const element = $("#dev-status");
  if (element) { element.textContent = text; element.className = `status ${kind}`; }
}

// --- router -------------------------------------------------------------------------

const RENDERERS = {
  arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard,
  versions: renderVersions, developer: renderDeveloper,
};

function switchScreen(name) {
  state.screen = name;
  if (name !== "arena") stopArenaPlayback();
  document.querySelectorAll(".tab").forEach((tab) =>
    tab.classList.toggle("is-active", tab.dataset.screen === name));
  RENDERERS[name]();
}

document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => switchScreen(tab.dataset.screen)));

// Screenshot / deep-link states: ?shot=arena|replay|leaderboard|versions|developer
if (shot === "arena") { state.arena.cursor = 13; switchScreen("arena"); }
else if (shot === "replay") { state.replay.cursor = 42; switchScreen("replay"); }
else if (shot && RENDERERS[shot]) switchScreen(shot);
else switchScreen("arena");
