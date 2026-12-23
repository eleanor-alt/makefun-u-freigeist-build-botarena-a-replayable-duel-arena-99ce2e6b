// Leaderboard and version comparison, both driven by the real duel engine.

import { runDuel } from "./engine.js";

// Round-robin: every pair of bots duels on every seed. Each duel already
// plays the order sequence twice with the seats swapped, so both seat
// orders are covered for every pair. League points: 3 per win, 1 per draw.
export function runRoundRobinLeaderboard(bots, seeds) {
  const table = new Map(bots.map((bot) => [bot.id, {
    bot, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0,
  }]));
  const matrix = new Map(); // "aId|bId" -> { wins, draws, losses } from a's view
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i], b = bots[j];
      const cell = { wins: 0, draws: 0, losses: 0 };
      for (const seed of seeds) {
        const log = runDuel(a, b, seed);
        const rowA = table.get(a.id), rowB = table.get(b.id);
        rowA.played++; rowB.played++;
        rowA.scoreFor += log.totals.botA;
        rowB.scoreFor += log.totals.botB;
        if (log.winner === "draw") {
          rowA.draws++; rowB.draws++; rowA.points += 1; rowB.points += 1; cell.draws++;
        } else if (log.winner === "botA") {
          rowA.wins++; rowB.losses++; rowA.points += 3; cell.wins++;
        } else {
          rowB.wins++; rowA.losses++; rowB.points += 3; cell.losses++;
        }
      }
      matrix.set(`${a.id}|${b.id}`, cell);
      matrix.set(`${b.id}|${a.id}`, { wins: cell.losses, draws: cell.draws, losses: cell.wins });
    }
  }
  const rows = [...table.values()]
    .map((row) => ({ ...row, averageScore: row.played ? row.scoreFor / row.played : 0 }))
    .sort((x, y) => y.points - x.points || y.averageScore - x.averageScore || x.bot.name.localeCompare(y.bot.name));
  return { rows, matrix, seeds, duelsPerPair: seeds.length };
}

// Version comparison: version X and version Y of one bot family face the
// same three opponents on the same seeds. Returns per-opponent totals for
// both versions plus every order whose outcome changed between the two
// runs (different winner, or same winner at a different profit).
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0, totalY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;

  for (const opponent of opponents) {
    let scoreX = 0, scoreY = 0, opponentVsX = 0, opponentVsY = 0;
    for (const seed of seeds) {
      const duelX = runDuel(versionX, opponent, seed);
      const duelY = runDuel(versionY, opponent, seed);
      scoreX += duelX.totals.botA; opponentVsX += duelX.totals.botB;
      scoreY += duelY.totals.botA; opponentVsY += duelY.totals.botB;
      if (duelX.winner === "botA") winsX++; else if (duelX.winner === "draw") drawsX++;
      if (duelY.winner === "botA") winsY++; else if (duelY.winner === "draw") drawsY++;

      for (let leg = 0; leg < 2; leg++) {
        for (let r = 0; r < duelX.legs[leg].rounds.length; r++) {
          const roundX = duelX.legs[leg].rounds[r];
          const roundY = duelY.legs[leg].rounds[r];
          // Normalise to "did the compared bot win, and for how much profit",
          // because the compared bot sits in seat 1 in leg 1 and seat 2 in leg 2.
          const seatOfCompared = leg === 0 ? 1 : 2;
          const outcome = (round) => round.winnerSeat === 0
            ? { who: "nobody", profit: 0 }
            : round.winnerSeat === seatOfCompared
              ? { who: "compared", profit: round.profit }
              : { who: "opponent", profit: round.profit };
          const before = outcome(roundX), after = outcome(roundY);
          if (before.who !== after.who || before.profit !== after.profit) {
            changedOrders.push({
              opponent: opponent.name, seed: String(seed), leg: leg + 1, order: roundX.order,
              size: roundX.size, ceiling: roundX.ceiling,
              bidX: roundX.bids[seatOfCompared - 1].bid,
              bidY: roundY.bids[seatOfCompared - 1].bid,
              before, after,
            });
          }
        }
      }
    }
    perOpponent.push({
      opponent, scoreX, scoreY, opponentVsX, opponentVsY,
      diff: scoreY - scoreX,
    });
    totalX += scoreX; totalY += scoreY;
  }
  return {
    versionX, versionY, opponents, seeds, perOpponent, changedOrders,
    totalX, totalY, diff: totalY - totalX, winsX, winsY, drawsX, drawsY,
    duelsEach: opponents.length * seeds.length,
  };
}
