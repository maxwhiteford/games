// The computer player. It scores positions with a hand-tuned evaluation
// (pip count, safe points, blots and the shots at them, primes, the bar) and
// picks the best way to play its roll. Its strength follows the player's
// rating, as in Chess: weaker levels add noise and sometimes play a random
// move, stronger ones also look at every reply the other side could roll.

import { legalTurns, pips, contact, other, startPosition, posKey, BAR, OFF } from './engine.js';

// The 21 different rolls, and how many of the 36 combinations give each.
export const ROLLS = [];
for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ROLLS.push({ dice: a === b ? [a, a, a, a] : [a, b], a, b, weight: a === b ? 1 : 2 });

// Map a rating to how the computer plays. Level is shown to the player.
export function strengthFromRating(rating) {
  if (rating < 650) return { level: 1, random: 0.30, noise: 7, plies: 1, cubeNoise: 0.15 };
  if (rating < 900) return { level: 2, random: 0.12, noise: 4, plies: 1, cubeNoise: 0.10 };
  if (rating < 1150) return { level: 3, random: 0.04, noise: 2, plies: 1, cubeNoise: 0.06 };
  if (rating < 1400) return { level: 4, random: 0, noise: 0.8, plies: 1, cubeNoise: 0.03 };
  if (rating < 1700) return { level: 5, random: 0, noise: 0.2, plies: 2, width: 4, cubeNoise: 0.01 };
  return { level: 6, random: 0, noise: 0, plies: 2, width: 8, cubeNoise: 0 };
}

export const BEST = { level: 6, random: 0, noise: 0, plies: 2, width: 8, cubeNoise: 0 };

// Tuning. Kept together so they can be tested against each other.
export const W = {
  blotBase: 2, blotPip: 0.4, blotHome: 1.2, // cost of a blot, times the chance it is hit
  stack: 0.4,      // each checker beyond 3 on one point
  builder: 0.5,    // each of points 4–11 with a checker on it (ready to make points)
  bar: 2, barHome: 1.2, // a checker on the bar, more against a strong home board
  prime: 1.6,
  back: 1,        // each checker still in the other side's home board
};

// How much each made point is worth, by point number (from the owner's side).
const POINT_VALUE = [0, 0.5, 1, 2, 3, 5, 5, 4.5, 2.5, 1, 0.6, 0.5, 0.3, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 1.5, 3, 3, 1.5, 1, 1];

// Chance (out of 1) that the other side rolls a number that hits my blot on
// point i. Their checkers move up my point numbers, from their bar at 0.
function shotChance(me, them, i) {
  const sources = [];
  if (them[BAR]) sources.push(0);
  else for (let j = 1; j <= 24; j++) if (them[j] && 25 - j < i) sources.push(25 - j);
  if (!sources.length) return 0;
  const blocked = (x) => x >= 1 && x <= 24 && me[x] >= 2;
  let hits = 0;
  for (const r of ROLLS) {
    let hit = false;
    for (const q of sources) {
      const d = i - q;
      if (r.a === r.b) {
        for (let k = 1; k <= 4 && !hit; k++) {
          if (r.a * k !== d) continue;
          let open = true;
          for (let m = 1; m < k; m++) if (blocked(q + r.a * m)) open = false;
          hit = open;
        }
      } else if (d === r.a || d === r.b) hit = true;
      else if (d === r.a + r.b && (!blocked(q + r.a) || !blocked(q + r.b))) hit = true;
      if (hit) break;
    }
    if (hit) hits += r.weight;
  }
  return hits / 36;
}

// Longest run of made points, and how many enemy checkers are stuck behind it.
function prime(me, them) {
  let best = 0, end = 0, run = 0;
  for (let i = 1; i <= 24; i++) {
    run = me[i] >= 2 ? run + 1 : 0;
    if (run > best) { best = run; end = i; }
  }
  if (best < 3) return 0;
  const start = end - best + 1;
  let trapped = them[BAR];
  for (let j = 1; j <= 24; j++) if (them[j] && 25 - j < start) trapped += them[j];
  return (best - 2) * (best - 2) * (trapped ? W.prime : 0.3);
}

const homePoints = (side) => { let n = 0; for (let i = 1; i <= 6; i++) if (side[i] >= 2) n++; return n; };

// Score for player p, just after p has moved (the other side rolls next).
// Bigger is better for p. Roughly in pips.
export function evaluate(pos, p) {
  const me = pos[p], them = pos[other(p)];
  if (me[OFF] === 15) return 1000;
  if (them[OFF] === 15) return -1000;
  const myPips = pips(me), theirPips = pips(them);

  if (!contact(pos)) {
    // A race: the pip count is nearly everything. Fewer checkers left and
    // no big stacks also help bearing off.
    let s = theirPips - myPips;
    s -= (15 - me[OFF]) * 1.5 - (15 - them[OFF]) * 1.5;
    for (let i = 1; i <= 6; i++) s -= Math.max(0, me[i] - 3) * 0.4;
    for (let i = 1; i <= 3; i++) if (!me[i] && me[OFF] < 15) s -= 0.3;
    return s;
  }

  let s = theirPips - myPips;
  const theirHome = homePoints(them);
  const myHome = homePoints(me);
  for (let i = 1; i <= 24; i++) {
    const n = me[i];
    if (n >= 2) s += POINT_VALUE[i];
    if (n > 3) s -= (n - 3) * W.stack;
    if (n && i >= 4 && i <= 11) s += W.builder;
    if (n === 1) {
      const shots = shotChance(me, them, i);
      if (shots) s -= shots * ((25 - i) * W.blotPip + W.blotBase + theirHome * W.blotHome);
    }
  }
  s += them[BAR] * (W.bar + myHome * W.barHome);
  s -= me[BAR] * (W.bar + theirHome * W.barHome);
  for (let i = 19; i <= 24; i++) s -= me[i] * W.back * (1 + theirHome * 0.25);
  s += prime(me, them);
  s -= prime(them, me);
  return s;
}

const logistic = (x) => 1 / (1 + Math.exp(-x));

// Chance that player x wins, when it is x's turn to roll.
export function winChance(pos, x) {
  const o = other(x);
  if (pos[x][OFF] === 15) return 1;
  if (pos[o][OFF] === 15) return 0;
  if (!contact(pos)) {
    const mine = pips(pos[x]);
    const r = (pips(pos[o]) - mine) / Math.max(mine, 1);
    return logistic(7.5 * (r + 0.03));
  }
  return 1 - logistic(0.07 * evaluate(pos, o));
}

function gauss(rand) {
  const u = Math.max(rand(), 1e-9), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Average result for p after the other side's best reply to every roll.
function lookahead(pos, p) {
  const o = other(p);
  let total = 0;
  for (const r of ROLLS) {
    const replies = legalTurns(pos, o, r.dice);
    let best;
    if (!replies.length) best = -evaluate(pos, p);
    else {
      best = -Infinity;
      for (const t of replies) { const v = evaluate(t.pos, o); if (v > best) best = v; }
    }
    total += -best * r.weight;
  }
  return total / 36;
}

// The usual way to play each opening roll, which stronger levels follow.
// Written as where each checker starts and ends, e.g. 8/5 6/5.
const OPENINGS = {
  '2-1': '13/11 6/5', '3-1': '8/5 6/5', '4-1': '24/23 13/9', '5-1': '13/8 6/5', '6-1': '13/7 8/7',
  '3-2': '24/21 13/11', '4-2': '8/4 6/4', '5-2': '13/8 13/11', '6-2': '24/18 13/11',
  '4-3': '24/20 13/10', '5-3': '8/3 6/3', '6-3': '24/18 13/10', '5-4': '24/20 13/8', '6-4': '8/2 6/2', '6-5': '24/13',
};
const START = posKey(startPosition());

// A turn as the journeys of its checkers ("13/8 13/11"), whatever the order.
export function journeys(steps) {
  const moves = steps.map((s) => [s.from, s.to]);
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < moves.length && !joined; i++) {
      for (let j = 0; j < moves.length; j++) {
        if (i !== j && moves[i][1] === moves[j][0] && moves[j][0] !== OFF) { moves[i] = [moves[i][0], moves[j][1]]; moves.splice(j, 1); joined = true; break; }
      }
    }
  }
  return moves.map(([a, b]) => `${a}/${b}`).sort().join(' ');
}

function opening(turns, dice) {
  if (dice.length !== 2) return null;
  const want = OPENINGS[`${Math.max(...dice)}-${Math.min(...dice)}`];
  if (!want) return null;
  const key = journeys(want.split(' ').map((m) => { const [from, to] = m.split('/').map(Number); return { from, to }; }));
  return turns.find((t) => journeys(t.steps) === key) || null;
}

// Picks how player p plays `dice` (already expanded for doubles).
// Returns { steps, pos } or null when nothing can be played.
export function chooseTurn(pos, p, dice, strength = BEST, rand = Math.random) {
  const turns = legalTurns(pos, p, dice);
  if (!turns.length) return null;
  if (turns.length === 1) return turns[0];
  if (strength.level >= 4 && posKey(pos) === START) {
    const book = opening(turns, dice);
    if (book) return book;
  }
  if (strength.random && rand() < strength.random) return turns[Math.floor(rand() * turns.length)];
  const scored = turns.map((t) => ({ t, s: evaluate(t.pos, p) + (strength.noise ? gauss(rand) * strength.noise : 0) }));
  scored.sort((a, b) => b.s - a.s);
  if (strength.plies < 2 || !contact(pos)) return scored[0].t;
  const top = scored.slice(0, strength.width || 3);
  let best = top[0], bestV = -Infinity;
  for (const c of top) {
    const v = lookahead(c.t.pos, p);
    if (v > bestV) { bestV = v; best = c; }
  }
  return best.t;
}

// Should player x (on roll, allowed to double) double now?
export function shouldDouble(pos, x, strength = BEST, rand = Math.random) {
  const p = winChance(pos, x) + (strength.cubeNoise ? gauss(rand) * strength.cubeNoise : 0);
  return p >= 0.7;
}

// Should player y take a double offered by the player on roll?
export function shouldTake(pos, doubler, strength = BEST, rand = Math.random) {
  const mine = 1 - winChance(pos, doubler) + (strength.cubeNoise ? gauss(rand) * strength.cubeNoise : 0);
  return mine >= 0.25;
}
