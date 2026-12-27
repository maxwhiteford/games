// The rules of Tug of War. Pure functions only: no screen code, and every
// function that changes a game returns a new one. `rng` is Math.random, or a
// stand-in for tests.
//
// The rope: `pos` counts half pulls, below 0 towards player 0 and above 0
// towards player 1. Getting WIN half pulls ahead wins outright. Otherwise,
// whoever is ahead after ROUNDS turns each wins (and if it's level, the next
// player to finish a round ahead).

export const ROUNDS = 8;
export const WIN = 6;
export const KINDS = [
  { id: 'add', name: 'Adding' },
  { id: 'sub', name: 'Taking away' },
  { id: 'mul', name: 'Times tables' },
  { id: 'div', name: 'Sharing' },
];
export const TABLES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const SIZES = [10, 20, 100];
export const DEFAULT_SETUP = { kinds: ['add'], tables: [2, 5, 10], size: 10 };
export const START_LEVEL = 0.4;
export const START_FORM = 0.8;

const EASIEST = [2, 10, 5, 3, 11, 4, 9, 6, 8, 7, 12]; // times tables, easiest first
const between = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pickOne = (rng, list) => list[between(rng, 0, list.length - 1)];
const setAt = (list, i, x) => list.map((y, j) => (j === i ? x : y));

// ---------- What a player chose to practise ----------

/** A setup with anything missing or unknown put right. */
export function cleanSetup(s) {
  const only = (list, allowed, fallback) => {
    const kept = Array.isArray(list) ? allowed.filter((x) => list.includes(x)) : [];
    return kept.length ? kept : fallback;
  };
  return {
    kinds: only(s?.kinds, KINDS.map((k) => k.id), DEFAULT_SETUP.kinds),
    tables: only(s?.tables, TABLES, DEFAULT_SETUP.tables),
    size: SIZES.includes(s?.size) ? s.size : DEFAULT_SETUP.size,
  };
}

export const usesTables = (s) => s.kinds.includes('mul') || s.kinds.includes('div');
export const usesSize = (s) => s.kinds.includes('add') || s.kinds.includes('sub');

/** Names what is being practised, so a level is only reused for the same sums. */
export function setupKey(s) {
  return [s.kinds.join('+'), usesTables(s) ? s.tables.join(',') : '', usesSize(s) ? s.size : ''].join('|');
}

/** "7 times table, adding up to 10" */
export function setupText(s) {
  const has = (k) => s.kinds.includes(k);
  const many = s.tables.length > 3;
  const list = s.tables.length < 2 || many ? s.tables.join('') : `${s.tables.slice(0, -1).join(', ')} and ${s.tables.at(-1)}`;
  const parts = [];
  if (has('mul')) parts.push(many ? 'lots of times tables' : `${list} times table${s.tables.length > 1 ? 's' : ''}`);
  if (has('div')) parts.push(many ? 'sharing' : `sharing by ${list}`);
  if (usesSize(s)) parts.push(`${[has('add') && 'adding', has('sub') && 'taking away'].filter(Boolean).join(' and ')} up to ${s.size}`);
  const text = parts.join(', ');
  return text[0].toUpperCase() + text.slice(1);
}

// ---------- Sums ----------

/** The sum { kind, a, b } in full. For sharing, it is (a × b) ÷ a. */
export function sumOf({ kind, a, b }, size = 100) {
  const make = {
    add: () => ({ text: `${a} + ${b}`, answer: a + b }),
    sub: () => ({ text: `${a} − ${b}`, answer: a - b }),
    mul: () => ({ text: `${a} × ${b}`, answer: a * b }),
    div: () => ({ text: `${a * b} ÷ ${a}`, answer: b }),
  }[kind]();
  // The smallest sums are answered by picking from three, with dots to count.
  return { kind, a, b, ...make, pick: (kind === 'add' || kind === 'sub') && size === 10 };
}

/** How hard a sum is among those the player chose: 0 (easiest) to 1. */
export function hardness({ kind, a, b }, setup) {
  if (kind === 'mul' || kind === 'div') {
    return (EASIEST.indexOf(b) / 10) * 0.75 + (setup.tables.length > 1 ? (EASIEST.indexOf(a) / 10) * 0.25 : 0);
  }
  const half = setup.size / 2;
  if (kind === 'add') {
    const carries = (a % 10) + (b % 10) > 10;
    return clamp((Math.min(a, b) / half) * 0.6 + (carries ? 0.4 : ((a + b) / setup.size) * 0.3), 0, 1);
  }
  const borrows = a > 10 && a % 10 < b % 10;
  return clamp((Math.min(b, a - b) / half) * 0.6 + (borrows ? 0.4 : (a / setup.size) * 0.3), 0, 1);
}

function randomSum(setup, rng) {
  const kind = pickOne(rng, setup.kinds);
  const m = setup.size;
  if (kind === 'mul' || kind === 'div') return { kind, a: pickOne(rng, setup.tables), b: between(rng, 2, 12) };
  if (kind === 'add') { const a = between(rng, 1, m - 1); return { kind, a, b: between(rng, 1, m - a) }; }
  const a = between(rng, 2, m);
  return { kind, a, b: between(rng, 1, a - 1) };
}

/** Could this setup ask this sum? (Saved mistakes may be from other sums.) */
export function fits({ kind, a, b }, setup) {
  if (!setup.kinds.includes(kind)) return false;
  if (kind === 'mul' || kind === 'div') return setup.tables.includes(a);
  return (kind === 'add' ? a + b : a) <= setup.size;
}

const sameSum = (x, y) => x.kind === y.kind && x.a === y.a && x.b === y.b;

// ---------- The game ----------

/**
 * players: one per child, { setup, level, form, misses }. `level` (0 to 1) is
 * how hard their sums are, `form` how often they've been right lately, and
 * `misses` sums they got wrong, to bring back. Against the computer, there is
 * one child and `solo` is true.
 */
export function createGame({ solo, players }) {
  return {
    solo,
    players: players.map((p) => ({
      setup: cleanSetup(p.setup),
      level: clamp(p.level ?? START_LEVEL, 0, 1),
      form: clamp(p.form ?? START_FORM, 0, 1),
      misses: (p.misses || []).map(({ kind, a, b }) => ({ kind, a, b })),
      right: 0, firstTime: 0, turns: 0, practise: null, // the last sum they needed help with: { text, answer }
    })),
    who: 0, pos: 0, taken: 0, runs: [0, 0],
    sum: null, tries: 0, wrong: [], recent: [], again: [null, null],
    winner: null,
  };
}

export const round = (g) => Math.floor(g.taken / 2) + 1;
export const isBuddy = (g) => g.solo && g.who === 1;

/** Gives the player whose turn it is a new sum, about as hard as suits them. */
export function nextSum(g, rng = Math.random) {
  const p = g.players[isBuddy(g) ? 0 : g.who];
  const isNew = (s) => !g.recent.includes(sumOf(s).text);
  let sum = null;
  let again = g.again;
  if (!isBuddy(g)) {
    const back = g.again[g.who];
    const saved = p.misses.filter((s) => fits(s, p.setup) && isNew(s));
    if (back && g.taken >= back.at) { sum = back.sum; again = setAt(g.again, g.who, null); }
    else if (saved.length && rng() < 0.25) sum = pickOne(rng, saved);
  }
  if (!sum) {
    // Ahead by more than one pull: a bit harder. Behind: a bit easier.
    const lead = (g.who === 0 ? -1 : 1) * Math.sign(g.pos) * Math.max(0, Math.abs(g.pos) - 2) / (WIN - 2);
    const aim = clamp(p.level + (rng() - 0.5) * 0.3 + lead * 0.2, 0, 1);
    let best = Infinity;
    for (let i = 0; i < 14; i++) {
      const s = randomSum(p.setup, rng);
      const gap = Math.abs(hardness(s, p.setup) - aim) + (isNew(s) ? 0 : 5);
      if (gap < best) { best = gap; sum = s; }
    }
  }
  const full = sumOf(sum, p.setup.size);
  if (full.pick) {
    const low = Math.max(0, full.answer - between(rng, 0, 2));
    full.choices = [low, low + 1, low + 2];
  }
  return { ...g, sum: full, tries: 0, wrong: [], again, recent: [full.text, ...g.recent].slice(0, 5) };
}

function pull(g, units) {
  return { ...g, pos: clamp(g.pos + (g.who === 0 ? -units : units), -WIN, WIN) };
}

/**
 * A child's answer. Returns { game, result, units }:
 *   'right'  the rope moves by `units` half pulls: 2, or 1 on the second go,
 *            or 4 for the third right first time in a row
 *   'again'  wrong: show a hint and let them have another go
 *   'miss'   wrong twice: show the answer, and the rope stays put
 */
export function answer(g, value) {
  const w = g.who;
  const p = g.players[w];
  const { kind, a, b } = g.sum;
  const { text } = g.sum;
  const withPlayer = (game, change) => ({ ...game, players: setAt(game.players, w, { ...p, ...change }) });

  if (value === g.sum.answer) {
    const first = g.tries === 0;
    const run = first ? g.runs[w] + 1 : 0;
    const units = !first ? 1 : run === 3 ? 4 : 2;
    const change = { right: p.right + 1, turns: p.turns + 1 };
    if (first) {
      change.firstTime = p.firstTime + 1;
      change.level = clamp(p.level + 0.05, 0, 1);
      change.form = p.form * 0.8 + 0.2;
      // Right first time clears an old mistake, but not one made this game.
      if (p.practise?.text !== text) change.misses = p.misses.filter((s) => !sameSum(s, g.sum));
    }
    const game = withPlayer({ ...g, runs: setAt(g.runs, w, run === 3 ? 0 : run) }, change);
    return { game: pull(game, units), result: 'right', units };
  }

  if (g.tries === 0) {
    const sum = { kind, a, b };
    const game = withPlayer({
      ...g, tries: 1, wrong: [value], runs: setAt(g.runs, w, 0),
      again: setAt(g.again, w, { sum, at: g.taken + 4 }),
    }, {
      level: clamp(p.level - 0.2, 0, 1),
      form: p.form * 0.8 + 0.3 * 0.2,
      misses: [sum, ...p.misses.filter((s) => !sameSum(s, sum))].slice(0, 12),
      practise: { text, answer: g.sum.answer },
    });
    return { game, result: 'again', units: 0 };
  }
  return { game: withPlayer({ ...g, wrong: [...g.wrong, value] }, { turns: p.turns + 1 }), result: 'miss', units: 0 };
}

/**
 * How often the computer gets a sum right: a little less often than the child
 * has been lately, and less still for a child who is finding it hard. Tuned
 * (see tests/balance.test.mjs) so the child wins about three games in four.
 */
export function buddyChance(form) {
  return clamp(form - 0.02 - 0.5 * (1 - form), 0.2, 0.96);
}

/** The computer's go at its sum. Returns { game, result: 'right' | 'miss', units }. */
export function buddyAnswer(g, rng = Math.random) {
  if (rng() >= buddyChance(g.players[0].form)) return { game: { ...g, runs: setAt(g.runs, 1, 0) }, result: 'miss', units: 0 };
  const run = g.runs[1] + 1;
  const units = run === 3 ? 4 : 2;
  return { game: pull({ ...g, runs: setAt(g.runs, 1, run === 3 ? 0 : run) }, units), result: 'right', units };
}

/** On to the other player, or the end of the game. */
export function endTurn(g) {
  const taken = g.taken + 1;
  const over = Math.abs(g.pos) >= WIN || (taken % 2 === 0 && taken >= ROUNDS * 2 && g.pos !== 0);
  if (over) return { ...g, taken, sum: null, winner: g.pos < 0 ? 0 : 1 };
  return { ...g, taken, sum: null, who: 1 - g.who };
}

/** Did this child find it so easy that harder sums would be more fun? */
export function readyForHarder(p) {
  return p.turns >= 3 && p.level >= 0.75 && p.firstTime / p.turns >= 0.9;
}

// ---------- Hints ----------

/**
 * A picture of the sum: rows of cells, each 'a' or 'b' (two colours) or
 * 'gone' (taken away). Sums over 20 are too big to draw: [].
 */
export function picture({ kind, a, b }) {
  if (kind === 'mul' || kind === 'div') {
    const cut = splitAt(a);
    return Array.from({ length: b }, () => Array.from({ length: a }, (_, i) => (i < cut ? 'a' : 'b')));
  }
  const n = kind === 'add' ? a + b : a;
  if (n > 20) return [];
  const keep = kind === 'add' ? a : a - b;
  const cells = Array.from({ length: n }, (_, i) => (i < keep ? 'a' : kind === 'add' ? 'b' : 'gone'));
  return n > 10 ? [cells.slice(0, 10), cells.slice(10)] : [cells];
}

// 7s are drawn as 5 and 2, and 12s as 10 and 2.
const splitAt = (a) => (a > 10 ? 10 : a > 5 && a < 10 ? 5 : a);

/** What to say after a wrong answer, as short lines. */
export function clue({ kind, a, b, answer: ans }) {
  if (kind === 'div') return ['Nearly!', `How many ${a}s make ${a * b}?`, 'Count the rows.'];
  if (kind === 'mul') {
    const c = splitAt(a);
    if (c === a) return ['Nearly!', `Count in ${a}s:`, `${a}, ${a * 2}, ${a * 3}…`];
    return ['Nearly! Try:', `${c} × ${b} = ${c * b}`, `${a - c} × ${b} = ${(a - c) * b}`, 'Add them up.'];
  }
  if ((kind === 'add' ? ans : a) <= 20) return [kind === 'add' ? 'Nearly! Count the yellow and pink dots.' : 'Nearly! Count the yellow dots.'];
  const tens = b - (b % 10);
  const ones = b % 10;
  if (!tens || !ones) return ['Nearly! Have another go.'];
  const sign = kind === 'add' ? '+' : '−';
  const mid = kind === 'add' ? a + tens : a - tens;
  return ['Nearly! Do it in two steps:', `${a} ${sign} ${tens} = ${mid}`, `then ${mid} ${sign} ${ones}`];
}
