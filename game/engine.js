// BotArena duel engine: deterministic sealed-bid delivery-order duels.
// Rules: 30 orders (size 1-5, ceiling 8-28), each bot starts a leg with 24
// capacity, cost is 3 points per unit, a valid bid is an integer above cost
// and at or below the ceiling with enough capacity left. Lowest valid bid
// wins; seat 1 has fixed priority on equal bids. The winner spends the
// capacity and earns bid - cost. The same 30 orders are then played again
// with the seats swapped and capacity reset to 24; higher total wins.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = "seat-1";

// --- seeded randomness (xmur3 seed hash + mulberry32 stream) -------------

export function hashSeedString(text) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return (h1 ^ h2 ^ h3 ^ h4) >>> 0;
}

export function seededRandom(seedText) {
  let state = hashSeedString(String(seedText));
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- orders ----------------------------------------------------------------

export function ordersFromSeed(seed) {
  const random = seededRandom(`botarena-orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(random() * 5);        // 1..5 capacity units
    const ceiling = 8 + Math.floor(random() * 21);    // 8..28 points
    orders.push({ index: i + 1, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// --- bid validation ----------------------------------------------------------

export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, reason: "not an integer bid" };
  if (capacityLeft < order.size) return { valid: false, reason: "not enough capacity left" };
  if (bid <= order.cost) return { valid: false, reason: `bid not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `bid above ceiling ${order.ceiling}` };
  return { valid: true, reason: "valid bid" };
}

function explainRound(order, seat1, seat2) {
  const a = seat1, b = seat2;
  if (!a.valid && !b.valid) {
    const impossible = order.ceiling <= order.cost;
    return impossible
      ? `No valid bid: ceiling ${order.ceiling} is not above cost ${order.cost}, so no bid can be valid. Order goes to nobody.`
      : `No valid bid (${a.name}: ${a.reason}; ${b.name}: ${b.reason}). Order goes to nobody.`;
  }
  if (a.valid && !b.valid) return `${a.name} wins unopposed: ${b.name} made no valid bid (${b.reason}).`;
  if (!a.valid && b.valid) return `${b.name} wins unopposed: ${a.name} made no valid bid (${a.reason}).`;
  if (a.bid === b.bid) return `Equal bids at ${a.bid}: fixed seat priority gives the order to seat 1, ${a.name}.`;
  const winner = a.bid < b.bid ? a : b;
  const loser = winner === a ? b : a;
  return `${winner.name} wins with the lower bid ${winner.bid} against ${loser.bid}, earning ${winner.bid - order.cost} points (bid - cost ${order.cost}).`;
}

// --- one leg: 30 orders, fixed seats ----------------------------------------

function playLeg(orders, seat1Bot, seat2Bot, seed, legNumber) {
  const players = [
    { bot: seat1Bot, seat: 1, capacityLeft: START_CAPACITY, score: 0, bid: seat1Bot.create(seed, 1, legNumber) },
    { bot: seat2Bot, seat: 2, capacityLeft: START_CAPACITY, score: 0, bid: seat2Bot.create(seed, 2, legNumber) },
  ];
  const rounds = [];
  for (const order of orders) {
    const entries = players.map((player) => {
      // The visible state: the order, the ceiling and the bot's OWN capacity.
      // The opponent's bid, capacity and score are never shown to a bot.
      const visibleState = Object.freeze({
        orderIndex: order.index,
        ordersTotal: ORDERS_PER_DUEL,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        costPerUnit: COST_PER_UNIT,
        cost: order.cost,
        capacityLeft: player.capacityLeft,
        myScore: player.score,
        seat: player.seat,
        leg: legNumber,
      });
      let bid = null;
      try { bid = player.bid(visibleState); } catch { bid = null; }
      const check = validateBid(bid, order, player.capacityLeft);
      return {
        botId: player.bot.id, name: player.bot.name, seat: player.seat,
        bid: bid === undefined ? null : bid, valid: check.valid, reason: check.reason,
      };
    });
    const [first, second] = entries;
    let winnerSeat = 0;
    if (first.valid && second.valid) winnerSeat = first.bid <= second.bid ? 1 : 2; // seat-1 priority
    else if (first.valid) winnerSeat = 1;
    else if (second.valid) winnerSeat = 2;

    let profit = 0;
    if (winnerSeat !== 0) {
      const winner = players[winnerSeat - 1];
      profit = entries[winnerSeat - 1].bid - order.cost;
      winner.capacityLeft -= order.size;
      winner.score += profit;
    }
    rounds.push({
      order: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bids: entries, winnerSeat, profit,
      capacityAfter: players.map((p) => p.capacityLeft),
      scoreAfter: players.map((p) => p.score),
      why: explainRound(order, first, second),
    });
  }
  return {
    leg: legNumber,
    seat1: { botId: seat1Bot.id, name: seat1Bot.name },
    seat2: { botId: seat2Bot.id, name: seat2Bot.name },
    rounds,
    scores: players.map((p) => p.score),
    capacityLeft: players.map((p) => p.capacityLeft),
  };
}

// --- a full duel: same orders twice, seats swapped ---------------------------

export function runDuel(botA, botB, seed) {
  const seedText = String(seed);
  const orders = ordersFromSeed(seedText);
  const leg1 = playLeg(orders, botA, botB, seedText, 1);
  const leg2 = playLeg(orders, botB, botA, seedText, 2); // seats swapped, capacity reset
  const totalA = leg1.scores[0] + leg2.scores[1];
  const totalB = leg1.scores[1] + leg2.scores[0];
  const log = {
    format: "botarena-duel-log/1",
    seed: seedText,
    seatPriority: SEAT_PRIORITY,
    rules: { orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY, costPerUnit: COST_PER_UNIT },
    botA: { id: botA.id, name: botA.name, version: botA.version },
    botB: { id: botB.id, name: botB.name, version: botB.version },
    orders,
    legs: [leg1, leg2],
    totals: { botA: totalA, botB: totalB },
    winner: totalA === totalB ? "draw" : totalA > totalB ? "botA" : "botB",
    winnerName: totalA === totalB ? "Draw" : totalA > totalB ? botA.name : botB.name,
  };
  log.hash = hashDuelLog(log);
  return log;
}

// --- log hash: cyrb53 over the canonical JSON of the log without its hash ---

export function canonicalLogJson(log) {
  const { hash, ...rest } = log;
  return JSON.stringify(rest);
}

export function hashDuelLog(log) {
  const text = canonicalLogJson(log);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(16).padStart(14, "0").slice(0, 12);
}

export function verifyDuelLogHash(log) {
  return typeof log?.hash === "string" && hashDuelLog(log) === log.hash;
}
