// Engine tests: run with `node --test tests/engine.test.mjs` (Node 22+, no dependencies).
import test from "node:test";
import assert from "node:assert/strict";
import { runDuel, ordersFromSeed, validateBid, verifyDuelLogHash } from "../game/engine.js";
import { BOT_ROSTER, botById } from "../game/bots.js";
import { runRoundRobinLeaderboard, compareBotVersions } from "../game/analysis.js";
import { exportDuelLogJson, importDuelLogJson } from "../game/log-io.js";

test("orders: exactly 30, size 1-5, ceiling 8-28, cost = size * 3", () => {
  for (const seed of ["1", "424242", "hello", "2026-12-23"]) {
    const orders = ordersFromSeed(seed);
    assert.equal(orders.length, 30);
    for (const order of orders) {
      assert.ok(order.size >= 1 && order.size <= 5);
      assert.ok(order.ceiling >= 8 && order.ceiling <= 28);
      assert.equal(order.cost, order.size * 3);
    }
  }
});

test("determinism: same seed and bots give the identical log and hash", () => {
  const a = runDuel(botById("zufall-fix-v2"), botById("taktik-v2"), "424242");
  const b = runDuel(botById("zufall-fix-v2"), botById("taktik-v2"), "424242");
  assert.equal(a.hash, b.hash);
  assert.equal(exportDuelLogJson(a), exportDuelLogJson(b));
  const other = runDuel(botById("zufall-fix-v2"), botById("taktik-v2"), "424243");
  assert.notEqual(a.hash, other.hash);
});

test("duel structure: two legs, seats swapped, capacity resets to 24", () => {
  const log = runDuel(botById("sprint-v2"), botById("marge-v2"), "7");
  assert.equal(log.legs.length, 2);
  assert.equal(log.legs[0].seat1.name, "Sprint v2");
  assert.equal(log.legs[1].seat1.name, "Marge v2");
  for (const leg of log.legs) {
    assert.equal(leg.rounds.length, 30);
    let spent = [0, 0];
    for (const round of leg.rounds) {
      if (round.winnerSeat !== 0) spent[round.winnerSeat - 1] += round.size;
      assert.ok(round.capacityAfter.every((c) => c >= 0 && c <= 24));
    }
    assert.deepEqual(leg.capacityLeft, [24 - spent[0], 24 - spent[1]]);
  }
  assert.equal(log.totals.botA, log.legs[0].scores[0] + log.legs[1].scores[1]);
  assert.equal(log.totals.botB, log.legs[0].scores[1] + log.legs[1].scores[0]);
});

test("bid rules: above cost, at or below ceiling, enough capacity, integer", () => {
  const order = { size: 3, ceiling: 20, cost: 9 };
  assert.equal(validateBid(10, order, 24).valid, true);
  assert.equal(validateBid(20, order, 24).valid, true);
  assert.equal(validateBid(9, order, 24).valid, false);   // not above cost
  assert.equal(validateBid(21, order, 24).valid, false);  // above ceiling
  assert.equal(validateBid(12, order, 2).valid, false);   // capacity 2 < size 3
  assert.equal(validateBid(12.5, order, 24).valid, false);
  assert.equal(validateBid(null, order, 24).valid, false); // pass
});

test("winner earns bid - cost; no valid bid means nobody wins", () => {
  const log = runDuel(botById("rechner-v2"), botById("sparsam-v2"), "99");
  for (const leg of log.legs) {
    for (const round of leg.rounds) {
      const valid = round.bids.filter((entry) => entry.valid);
      if (valid.length === 0) {
        assert.equal(round.winnerSeat, 0);
        assert.equal(round.profit, 0);
      } else {
        const winningBid = Math.min(...valid.map((entry) => entry.bid));
        assert.equal(round.bids[round.winnerSeat - 1].bid, winningBid);
        assert.equal(round.profit, winningBid - round.cost);
        if (valid.length === 2 && valid[0].bid === valid[1].bid) {
          assert.equal(round.winnerSeat, 1); // fixed seat-1 priority
        }
      }
    }
  }
});

test("export/import round-trips and tampering is rejected by the hash", () => {
  const log = runDuel(botById("taktik-v2"), botById("rechner-v2"), "424242");
  assert.ok(verifyDuelLogHash(log));
  const imported = importDuelLogJson(exportDuelLogJson(log));
  assert.equal(imported.hash, log.hash);
  const tampered = exportDuelLogJson(log).replace('"totals"', '"totalsX"');
  assert.throws(() => importDuelLogJson(tampered), /Hash mismatch/);
  assert.throws(() => importDuelLogJson("{}"), /not a BotArena duel log/);
});

test("leaderboard: every pair, both seat orders, 3/1/0 league points", () => {
  const seeds = Array.from({ length: 10 }, (_, i) => 1000 + i);
  const { rows } = runRoundRobinLeaderboard(BOT_ROSTER, seeds);
  assert.equal(rows.length, BOT_ROSTER.length);
  for (const row of rows) {
    assert.equal(row.played, (BOT_ROSTER.length - 1) * seeds.length);
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(row.averageScore > 0);
  }
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].points >= rows[i].points);
});

test("version comparison: same opponents and seeds, changed orders listed", () => {
  const opponents = [botById("marge-v2"), botById("taktik-v2"), botById("rechner-v2")];
  const seeds = Array.from({ length: 8 }, (_, i) => 2000 + i);
  const result = compareBotVersions(botById("sprint-v1"), botById("sprint-v2"), opponents, seeds);
  assert.equal(result.duelsEach, 24);
  assert.equal(result.diff, result.totalY - result.totalX);
  assert.equal(result.perOpponent.length, 3);
  assert.ok(result.changedOrders.length > 0);
  for (const change of result.changedOrders) {
    assert.ok(change.before.who !== change.after.who || change.before.profit !== change.after.profit);
  }
});
