# BotArena — a replayable duel arena for autonomous bots
[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/eleanor-alt/makefun-u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/eleanor-alt/makefun-u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete browser app in which autonomous bot strategies compete
in **sealed-bid delivery-order duels**. Watch a duel order by order, replay a
loss move by move from its seed, run a round-robin leaderboard of the built-in
bots, and compare two versions of your own bot on identical tasks.

Built for the make.fun competition *“Build BotArena: a replayable duel arena
for autonomous bots”* (referral code: `mfztwn6d`).

## How to open the app

The app is plain static files under `game/` — no build step, no network
requests, no external fonts or scripts.

```sh
node serve.ts          # then open http://localhost:8080
```

Any static HTTP server works the same way, e.g. `python3 -m http.server -d game`.
(Serve it over HTTP rather than double-clicking the file: Chrome does not load
ES modules from `file://` pages.)

## The duel rules (exactly as the engine plays them)

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**.
- Each bot starts a leg with **24 capacity units**. Cost is **3 points per unit**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity, then each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above the bot's cost**, **not above the
  ceiling**, and the bot has **enough capacity left**. An order with no valid
  bid goes to nobody.
- The **lowest valid bid wins**; on equal bids the fixed seat priority decides —
  **seat 1 wins ties** (shown on every screen).
- The winner spends the capacity and earns **its bid minus its cost**.
- The same 30 orders are played **twice with the seats swapped**, capacity
  reset to 24 for the second leg. The higher total score wins; equal totals
  are a draw.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with both bids, the winner, capacity
   left and running score visible.
2. **Replay** — open any finished duel from its seed (and bots) and step
   through every order, with the seed and the duel-log hash in large type and a
   plain-language reason why each order was won or lost.
3. **Leaderboard** — round-robin of all built-in bots: every pair on the same
   seeds, both seat orders (each duel swaps seats), with wins, draws, losses,
   league points (3 per win, 1 per draw), average score and a head-to-head matrix.
4. **Version comparison** — run version X and version Y of a bot family
   against the same three opponents on the same seeds; see the total
   difference, per-opponent bars, and the list of orders where the result changed.
5. **Developer page** — the bot interface, the visible-state fields, and JSON
   export/import of a full duel log (import verifies the log hash).

## Determinism

The same seed and the same two bots always produce exactly the same duel log.
Orders come from a seeded PRNG (xmur3 + mulberry32 in `game/engine.js`), every
built-in bot is deterministic (including **Zufall-fix**, whose pseudo-random
stream is derived from the duel seed, seat and leg), and the replay screen
shows the seed plus a short hash of the whole log so two runs can be compared
at a glance.

## Built-in bots

| Bot | Strategy |
| --- | --- |
| **Sprint** | Bids cost + 3 per unit on every order it can carry — wins volume at thin profit. |
| **Marge** | Passes unless the margin is fat, then bids near the ceiling. |
| **Taktik** | Adapts its margin to remaining capacity versus orders left; spends leftover capacity late. |
| **Zufall-fix** | Seeded pseudo-random bids — the baseline every real strategy must beat. |
| **Sparsam** | Hoards capacity for small, profitable orders only. |
| **Rechner** | Maximises expected profit over every legal bid, with a shadow price on scarce capacity. |

Each family ships a `v1` and a `v2`, which is what the version-comparison
screen pits against identical opponents and seeds.

## The bot interface

A bot is a plain JavaScript object. `create(seed, seat, leg)` runs once per
leg and returns the bid function, so a bot may keep private per-leg state:

```js
export const myBot = {
  id: "my-bot-v1", family: "MyBot", name: "MyBot v1", version: "v1",
  description: "Bids cost + 2 per unit when the ceiling allows it.",
  create(seed, seat, leg) {
    return function bid(visibleState) {
      const { size, ceiling, cost, capacityLeft, ordersLeft } = visibleState;
      if (capacityLeft < size) return null;   // pass: cannot carry it
      if (ceiling <= cost) return null;       // no valid bid exists
      const wanted = cost + 2 * size;
      return wanted <= ceiling ? wanted : null; // integer bid, or pass
    };
  },
};
```

`visibleState` holds `orderIndex`, `ordersTotal`, `ordersLeft`, `size`,
`ceiling`, `cost`, `costPerUnit`, `capacityLeft` (your own), `myScore`,
`seat` and `leg`. A bot never sees the opponent's bid, capacity or score.
Returning `null` passes; an invalid bid (non-integer, not above cost, above
the ceiling, or without enough capacity) is recorded with its reason and
loses to any valid bid.

### How to add a bot

1. Write a maker function like the ones in `game/bots.js` (one per family,
   parameterised by `version`).
2. Add it to the `FAMILIES` list in `game/bots.js`.
3. It immediately appears in the arena, the leaderboard and the version
   comparison — no other wiring.

Keep it deterministic: derive any randomness from the `seed` argument (see
`seededRandom` in `game/engine.js`), never from `Math.random()` or the clock,
or replays of your duels will not reproduce.

## Duel-log JSON

Export (Developer page or Replay screen) writes one JSON document:
`format: "botarena-duel-log/1"`, the seed, both bots, the seat priority, all
30 orders, both legs with every bid/validity/reason, capacity and score after
each order, the totals, the winner, and the log `hash`. Import parses it,
checks the shape, and recomputes the hash — a tampered or truncated log is
rejected with the reason instead of being replayed.

## Repository layout

```
game/index.html   the app shell (five screens, tab navigation)
game/style.css    all styling, system fonts only
game/engine.js    duel engine: seeded orders, bid validation, legs, log hash
game/bots.js      bot interface + the six built-in bot families (v1 and v2)
game/analysis.js  round-robin leaderboard + version comparison
game/log-io.js    duel-log JSON export / import with hash verification
game/app.js       the five screens, driven by the engine
tests/            node --test tests/engine.test.mjs
main.ts           make.fun entry program: copies game/ + screenshots/, writes dossier.json
serve.ts          tiny static server for local use
screenshots/      arena, replay, leaderboard, version comparison
vendor/           make.fun's dossier library (unchanged, as the kit requires)
```

## Tests

```sh
node --test tests/engine.test.mjs
```

Covers order generation bounds, same-seed determinism (identical log hash),
seat swapping and capacity reset, bid validation, winner/profit accounting
including seat-1 tie priority, export/import round-trip with tamper
rejection, leaderboard points, and version-comparison changed orders.

No real money, tokens, wallets, payments or sign-in anywhere in the app —
points only. MIT licensed; see `LICENSE`.
