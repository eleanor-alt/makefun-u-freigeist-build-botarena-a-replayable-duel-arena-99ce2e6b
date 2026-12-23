// Duel-log export and import: a finished duel as one JSON document.
// The export carries the seed, both bots, all 30 orders, both legs with
// every bid and its reason, the totals and the log hash. Importing checks
// the shape and the hash, so a tampered or truncated log is rejected
// instead of replayed.

import { hashDuelLog, verifyDuelLogHash, ORDERS_PER_DUEL } from "./engine.js";

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `botarena-duel-seed-${log.seed}-${log.hash}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error("That is not valid JSON.");
  }
  if (!log || log.format !== "botarena-duel-log/1") {
    throw new Error('Missing format "botarena-duel-log/1" — not a BotArena duel log.');
  }
  if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_DUEL) {
    throw new Error(`A duel log holds exactly ${ORDERS_PER_DUEL} orders.`);
  }
  if (!Array.isArray(log.legs) || log.legs.length !== 2 ||
      log.legs.some((leg) => !Array.isArray(leg.rounds) || leg.rounds.length !== ORDERS_PER_DUEL)) {
    throw new Error("A duel log holds two legs of 30 rounds (seats swapped).");
  }
  if (!log.botA?.name || !log.botB?.name || typeof log.seed !== "string") {
    throw new Error("The log is missing its bots or its seed.");
  }
  if (!verifyDuelLogHash(log)) {
    throw new Error(`Hash mismatch: the log says ${log.hash ?? "(none)"} but its contents hash to ${hashDuelLog(log)}. It was changed after export.`);
  }
  return log;
}
