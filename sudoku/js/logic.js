// Solving sudoku the way a person does, one technique at a time.
//
// Used twice: to grade puzzles (a puzzle's level is the hardest technique it
// needs) and to give hints that explain the next step in plain words.
// Pure functions, no screen code.

import { UNITS, PEERS, ALL, bit, digitsOf, popcount, candidatesAt, rowOf, colOf, boxOf, sees } from './grid.js';

export const LEVELS = ['easy', 'medium', 'hard', 'expert'];

// Level 1 = easy … 4 = expert.
const TECHNIQUES = [
  ['Full house', 1, fullHouse],
  ['Hidden single', 1, hiddenSingle],
  ['Naked single', 1, nakedSingle],
  ['Pointing', 2, pointing],
  ['Box/line', 2, boxLine],
  ['Naked pair', 2, (s) => nakedSubset(s, 2)],
  ['Hidden pair', 3, (s) => hiddenSubset(s, 2)],
  ['Naked triple', 3, (s) => nakedSubset(s, 3)],
  ['Hidden triple', 3, (s) => hiddenSubset(s, 3)],
  ['X-Wing', 4, (s) => fish(s, 2)],
  ['XY-Wing', 4, xyWing],
  ['Swordfish', 4, (s) => fish(s, 3)],
];

// ---------- State ----------

// grid: 81 numbers (0 = empty). removed: optional array of 81 masks of
// options already ruled out (by hints the player accepted).
export function makeState(grid, removed = null) {
  const g = grid.slice();
  const cand = g.map((_, i) => candidatesAt(g, i) & ~(removed ? removed[i] || 0 : 0));
  return { grid: g, cand };
}

export function applyStep(state, step) {
  if (step.place) {
    const [i, d] = step.place;
    state.grid[i] = d;
    state.cand[i] = 0;
    for (const j of PEERS[i]) state.cand[j] &= ~bit(d);
  }
  for (const [i, d] of step.eliminate) state.cand[i] &= ~bit(d);
}

// The simplest next step, or null when none of the techniques apply.
export function nextStep(state) {
  for (const [name, level, find] of TECHNIQUES) {
    const step = find(state);
    if (step) return { technique: name, level, eliminate: [], cells: [], units: [], ...step };
  }
  return null;
}

// Solve as far as the techniques go. Returns the level needed (1–4), whether
// it was solved, and how many steps of each technique were used.
export function grade(grid) {
  const state = makeState(grid);
  let level = 1;
  const used = {};
  for (;;) {
    if (state.grid.every((d) => d)) return { solved: true, level, used };
    const step = nextStep(state);
    if (!step) return { solved: false, level, used };
    level = Math.max(level, step.level);
    used[step.technique] = (used[step.technique] || 0) + 1;
    applyStep(state, step);
  }
}

// ---------- Words ----------

export function unitName(u) {
  if (u < 9) return `row ${u + 1}`;
  if (u < 18) return `column ${u - 8}`;
  return `box ${u - 17}`;
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const list = (xs) => (xs.length < 2 ? String(xs[0]) : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const orList = (xs) => (xs.length < 2 ? String(xs[0]) : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

// ---------- Singles ----------

function fullHouse({ grid }) {
  for (let u = 0; u < 27; u++) {
    const empty = UNITS[u].filter((i) => !grid[i]);
    if (empty.length !== 1) continue;
    let used = 0;
    for (const i of UNITS[u]) if (grid[i]) used |= bit(grid[i]);
    const d = digitsOf(ALL & ~used)[0];
    return {
      place: [empty[0], d], cells: [empty[0]], units: [u],
      text: `${cap(unitName(u))} has only one empty square left, and the only number it is missing is ${d}.`,
    };
  }
  return null;
}

function hiddenSingle({ grid, cand }) {
  // Boxes first: that is where people usually look.
  const order = [...Array(9)].map((_, k) => 18 + k).concat([...Array(18)].map((_, k) => k));
  for (const u of order) {
    for (let d = 1; d <= 9; d++) {
      if (UNITS[u].some((i) => grid[i] === d)) continue;
      const spots = UNITS[u].filter((i) => cand[i] & bit(d));
      if (spots.length !== 1) continue;
      return {
        place: [spots[0], d], cells: [spots[0]], units: [u], digit: d,
        text: `In ${unitName(u)}, there is only one square where ${d} can go.`,
      };
    }
  }
  return null;
}

function nakedSingle({ grid, cand }) {
  for (let i = 0; i < 81; i++) {
    if (grid[i] || popcount(cand[i]) !== 1) continue;
    const d = digitsOf(cand[i])[0];
    return {
      place: [i, d], cells: [i], units: [rowOf(i), 9 + colOf(i), 18 + boxOf(i)],
      text: `This square can only be ${d}. Every other number is already ruled out by its row, column and box.`,
    };
  }
  return null;
}

// ---------- Locked candidates ----------

function pointing({ cand }) {
  for (let b = 18; b < 27; b++) {
    for (let d = 1; d <= 9; d++) {
      const spots = UNITS[b].filter((i) => cand[i] & bit(d));
      if (spots.length < 2) continue;
      for (const [line, key] of [[rowOf, 0], [colOf, 9]]) {
        const l = line(spots[0]);
        if (!spots.every((i) => line(i) === l)) continue;
        const u = key + l;
        const eliminate = UNITS[u].filter((i) => boxOf(i) !== b - 18 && cand[i] & bit(d)).map((i) => [i, d]);
        if (!eliminate.length) continue;
        return {
          eliminate, cells: spots, units: [b, u], digit: d,
          text: `In ${unitName(b)}, ${d} can only go in ${unitName(u)}. So ${d} can't go anywhere else in ${unitName(u)}.`,
        };
      }
    }
  }
  return null;
}

function boxLine({ cand }) {
  for (let u = 0; u < 18; u++) {
    for (let d = 1; d <= 9; d++) {
      const spots = UNITS[u].filter((i) => cand[i] & bit(d));
      if (spots.length < 2) continue;
      const b = boxOf(spots[0]);
      if (!spots.every((i) => boxOf(i) === b)) continue;
      const box = 18 + b;
      const eliminate = UNITS[box].filter((i) => !UNITS[u].includes(i) && cand[i] & bit(d)).map((i) => [i, d]);
      if (!eliminate.length) continue;
      return {
        eliminate, cells: spots, units: [u, box], digit: d,
        text: `In ${unitName(u)}, ${d} can only go inside ${unitName(box)}. So ${d} can't go anywhere else in ${unitName(box)}.`,
      };
    }
  }
  return null;
}

// ---------- Subsets ----------

function* combos(items, k, start = 0, picked = []) {
  if (picked.length === k) { yield picked.slice(); return; }
  for (let n = start; n <= items.length - (k - picked.length); n++) {
    picked.push(items[n]);
    yield* combos(items, k, n + 1, picked);
    picked.pop();
  }
}

const PAIR_WORD = { 2: 'two', 3: 'three' };

function nakedSubset({ grid, cand }, n) {
  for (let u = 0; u < 27; u++) {
    const open = UNITS[u].filter((i) => !grid[i] && popcount(cand[i]) >= 2 && popcount(cand[i]) <= n);
    for (const set of combos(open, n)) {
      const mask = set.reduce((m, i) => m | cand[i], 0);
      if (popcount(mask) !== n) continue;
      const eliminate = [];
      for (const i of UNITS[u]) {
        if (set.includes(i) || grid[i]) continue;
        for (const d of digitsOf(cand[i] & mask)) eliminate.push([i, d]);
      }
      if (!eliminate.length) continue;
      const ds = digitsOf(mask);
      return {
        eliminate, cells: set, units: [u],
        text: `These ${PAIR_WORD[n]} squares in ${unitName(u)} can only be ${orList(ds)}, so between them they use up ${list(ds)}. Those numbers can't go anywhere else in ${unitName(u)}.`,
      };
    }
  }
  return null;
}

function hiddenSubset({ grid, cand }, n) {
  for (let u = 0; u < 27; u++) {
    const missing = [];
    for (let d = 1; d <= 9; d++) if (!UNITS[u].some((i) => grid[i] === d)) missing.push(d);
    for (const ds of combos(missing, n)) {
      const mask = ds.reduce((m, d) => m | bit(d), 0);
      const spots = UNITS[u].filter((i) => cand[i] & mask);
      if (spots.length !== n) continue;
      if (!ds.every((d) => spots.some((i) => cand[i] & bit(d)))) continue;
      const eliminate = [];
      for (const i of spots) for (const d of digitsOf(cand[i] & ~mask)) eliminate.push([i, d]);
      if (!eliminate.length) continue;
      return {
        eliminate, cells: spots, units: [u],
        text: `In ${unitName(u)}, ${list(ds)} can only go in these ${PAIR_WORD[n]} squares. So these squares must be ${list(ds)}, and nothing else.`,
      };
    }
  }
  return null;
}

// ---------- Fish (X-Wing, Swordfish) ----------

function fish({ cand }, size) {
  const name = size === 2 ? 'X-Wing' : 'Swordfish';
  for (let d = 1; d <= 9; d++) {
    for (const [base, cover, line, coverLine] of [[0, 9, colOf, rowOf], [9, 0, rowOf, colOf]]) {
      // base lines (rows or columns) where d has 2..size spots
      const lines = [];
      for (let k = 0; k < 9; k++) {
        const spots = UNITS[base + k].filter((i) => cand[i] & bit(d));
        if (spots.length >= 2 && spots.length <= size) lines.push({ k, spots });
      }
      for (const set of combos(lines, size)) {
        const coverSet = new Set();
        for (const { spots } of set) for (const i of spots) coverSet.add(line(i));
        if (coverSet.size !== size) continue;
        const baseKs = set.map((s) => s.k);
        const eliminate = [];
        for (const c of coverSet) {
          for (const i of UNITS[cover + c]) {
            if (baseKs.includes(coverLine(i))) continue;
            if (cand[i] & bit(d)) eliminate.push([i, d]);
          }
        }
        if (!eliminate.length) continue;
        const baseNames = baseKs.map((k) => unitName(base + k));
        const coverNames = [...coverSet].sort((a, b) => a - b).map((c) => unitName(cover + c));
        return {
          eliminate, cells: set.flatMap((s) => s.spots), units: [...baseKs.map((k) => base + k), ...[...coverSet].map((c) => cover + c)], digit: d,
          text: `${name}: in ${list(baseNames)}, ${d} can only go in ${list(coverNames)}. Each of those ${size === 2 ? 'two' : 'three'} lines needs its own ${d}, so they take up every ${d} in ${list(coverNames)}. ${d} can't go anywhere else in them.`,
        };
      }
    }
  }
  return null;
}

// ---------- XY-Wing ----------

function xyWing({ cand }) {
  const bivalue = [];
  for (let i = 0; i < 81; i++) if (popcount(cand[i]) === 2) bivalue.push(i);
  for (const pivot of bivalue) {
    const [a, b] = digitsOf(cand[pivot]);
    const wings = bivalue.filter((j) => sees(pivot, j));
    for (const w1 of wings) {
      if (!(cand[w1] & bit(a)) || cand[w1] & bit(b)) continue;
      const c = digitsOf(cand[w1] & ~bit(a))[0];
      for (const w2 of wings) {
        if (w2 === w1 || cand[w2] !== (bit(b) | bit(c))) continue;
        const eliminate = [];
        for (let i = 0; i < 81; i++) {
          if (i === pivot || i === w1 || i === w2) continue;
          if (cand[i] & bit(c) && sees(i, w1) && sees(i, w2)) eliminate.push([i, c]);
        }
        if (!eliminate.length) continue;
        return {
          eliminate, cells: [pivot, w1, w2], units: [], digit: c,
          text: `XY-Wing: the middle square can only be ${a} or ${b}. If it is ${a}, one linked square must be ${c}; if it is ${b}, the other one must be ${c}. Either way one of them is ${c}, so ${c} can't go in any square that shares a row, column or box with both.`,
        };
      }
    }
  }
  return null;
}
