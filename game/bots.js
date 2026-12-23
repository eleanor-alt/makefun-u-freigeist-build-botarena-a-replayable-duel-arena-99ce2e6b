// Bot interface and the built-in reference bots.
//
// A bot is a plain object:
//   {
//     id: "sprint", name: "Sprint", version: "v2",
//     description: "what the strategy does",
//     create(seed, seat, leg) -> bid(visibleState) -> integer bid | null (pass)
//   }
// create() is called once per leg, so a bot may keep private per-leg state
// (a seeded random stream, a memory of its own past bids). bid() receives
// only the visible state: orderIndex, ordersLeft, size, ceiling, cost,
// capacityLeft (its own), myScore, seat and leg. It never sees the
// opponent's bid, capacity or score. Returning null passes; returning a
// bid that is not an integer above cost and at or below the ceiling, or
// bidding without enough capacity, is recorded as an invalid bid and loses
// to any valid bid. Every built-in bot is deterministic: the same seed,
// seat and leg always produce the same bids.

import { seededRandom } from "./engine.js";

const clampBid = (state, wanted) => {
  if (state.capacityLeft < state.size) return null;
  if (state.ceiling <= state.cost) return null; // no valid bid exists
  return Math.max(state.cost + 1, Math.min(state.ceiling, Math.round(wanted)));
};

// Sprint: bids just above cost to win volume and spend all 24 units.
function sprintBot(version) {
  const marginPerUnit = version === "v1" ? 2 : 3;
  return {
    id: `sprint-${version}`, family: "Sprint", name: `Sprint ${version}`, version,
    description: `Bids cost + ${marginPerUnit} per unit on every order it can carry, winning volume at thin profit.`,
    create: () => (state) => state.ceiling - state.cost < marginPerUnit * state.size
      ? null
      : clampBid(state, state.cost + marginPerUnit * state.size),
  };
}

// Marge: only bids when the margin is fat, and bids near the ceiling.
function margeBot(version) {
  const minProfit = version === "v1" ? 7 : 5;
  const share = version === "v1" ? 0.82 : 0.68;
  return {
    id: `marge-${version}`, family: "Marge", name: `Marge ${version}`, version,
    description: `Passes unless at least ${minProfit} profit is possible, then bids for margin near the ceiling.`,
    create: () => (state) => {
      const headroom = state.ceiling - state.cost;
      if (headroom < minProfit) return null;
      return clampBid(state, state.cost + Math.ceil(headroom * share));
    },
  };
}

// Taktik: adapts to remaining capacity versus orders left. Plenty of
// capacity per remaining order -> bid low; scarce capacity -> demand margin;
// in the last orders, spend whatever capacity would otherwise be wasted.
function taktikBot(version) {
  const scarceMargin = version === "v1" ? 6 : 4;
  return {
    id: `taktik-${version}`, family: "Taktik", name: `Taktik ${version}`, version,
    description: "Adapts its margin to capacity left versus orders left, and spends leftover capacity late.",
    create: () => (state) => {
      const headroom = state.ceiling - state.cost;
      if (headroom < 1) return null;
      const ordersIncludingThis = state.ordersLeft + 1;
      const capacityPerOrder = state.capacityLeft / ordersIncludingThis;
      if (state.ordersLeft <= 3 && state.capacityLeft >= state.size) {
        return clampBid(state, state.cost + 1); // use it or lose it
      }
      if (capacityPerOrder > 1.6) return clampBid(state, state.cost + 2);
      if (capacityPerOrder > 1.0) return clampBid(state, state.cost + Math.max(2, Math.ceil(headroom * 0.35)));
      if (headroom < scarceMargin) return null; // save scarce units for better orders
      return clampBid(state, state.cost + Math.ceil(headroom * 0.45));
    },
  };
}

// Zufall-fix: seeded pseudo-random bids. The stream is derived from the
// duel seed, bot, seat and leg, so a replay reproduces every bid exactly.
function zufallBot(version) {
  const passRate = version === "v1" ? 0.25 : 0.15;
  return {
    id: `zufall-fix-${version}`, family: "Zufall-fix", name: `Zufall-fix ${version}`, version,
    description: `Seeded pseudo-random bid in the valid range, passing about ${Math.round(passRate * 100)}% of orders. Same seed, same bids.`,
    create: (seed, seat, leg) => {
      const random = seededRandom(`zufall-fix-${version}:${seed}:seat${seat}:leg${leg}`);
      return (state) => {
        const roll = random();
        if (state.capacityLeft < state.size || state.ceiling <= state.cost) return null;
        if (roll < passRate) return null;
        const span = state.ceiling - state.cost;
        return state.cost + 1 + Math.floor(random() * span);
      };
    },
  };
}

// Sparsam: hoards capacity for small, profitable orders only.
function sparsamBot(version) {
  const maxSize = version === "v1" ? 2 : 3;
  return {
    id: `sparsam-${version}`, family: "Sparsam", name: `Sparsam ${version}`, version,
    description: `Only carries orders of size ${maxSize} or less, and only at a healthy margin.`,
    create: () => (state) => {
      if (state.size > maxSize) return null;
      const headroom = state.ceiling - state.cost;
      if (headroom < 4) return null;
      return clampBid(state, state.cost + Math.max(3, Math.ceil(headroom * 0.62)));
    },
  };
}

// Rechner: picks the bid with the best expected profit, modelling the
// opponent's bid as spread over the valid range and charging itself a
// shadow price per capacity unit that rises as capacity gets scarce.
function rechnerBot(version) {
  const baseShadow = version === "v1" ? 1.6 : 1.1;
  return {
    id: `rechner-${version}`, family: "Rechner", name: `Rechner ${version}`, version,
    description: "Maximises expected profit over every legal bid, with a shadow price on scarce capacity.",
    create: () => (state) => {
      if (state.capacityLeft < state.size || state.ceiling <= state.cost) return null;
      const scarcity = 1 - state.capacityLeft / 24;
      const shadow = baseShadow * (0.5 + scarcity) * state.size;
      let bestBid = null, bestValue = 0;
      for (let bid = state.cost + 1; bid <= state.ceiling; bid++) {
        const winChance = (state.ceiling - bid + 1) / (state.ceiling - state.cost + 1);
        const value = winChance * (bid - state.cost - shadow);
        if (value > bestValue) { bestValue = value; bestBid = bid; }
      }
      return bestBid;
    },
  };
}

const FAMILIES = [sprintBot, margeBot, taktikBot, zufallBot, sparsamBot, rechnerBot];

// The leaderboard roster: the current (v2) version of every family.
export const BOT_ROSTER = FAMILIES.map((make) => make("v2"));

// Every version of every family, for the version-comparison screen.
export const ALL_BOT_VERSIONS = FAMILIES.flatMap((make) => [make("v1"), make("v2")]);

export function botById(id) {
  return ALL_BOT_VERSIONS.find((bot) => bot.id === id) ?? BOT_ROSTER[0];
}

export function botVersionsOf(family) {
  return ALL_BOT_VERSIONS.filter((bot) => bot.family === family);
}

export const BOT_FAMILIES = [...new Set(ALL_BOT_VERSIONS.map((bot) => bot.family))];
