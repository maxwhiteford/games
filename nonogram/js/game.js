// A nonogram in progress: the squares the player has filled or crossed out,
// undo/redo, hints and the clock. Pure data and functions, no screen code.

import { UNKNOWN, FILLED, EMPTY, cluesOf, cluesFromPicture, nextLine } from './solver.js';
import { PACKS } from './puzzles.js';

export { UNKNOWN, FILLED, EMPTY };
export const CROSSED = EMPTY; // the player marks a square empty with a cross

const MAX_HISTORY = 400;

// Every puzzle, with its clues and answer worked out once.
export const PUZZLES = new Map();
for (const pack of PACKS) {
  pack.puzzles.forEach((def, n) => {
    const clues = cluesFromPicture(def.rows);
    PUZZLES.set(def.id, {
      ...def, ...clues,
      pack: pack.id, packName: pack.name, number: n + 1,
      solution: def.rows.flatMap((r) => [...r].map((ch) => (ch === '#' ? FILLED : EMPTY))),
    });
  });
}

export function newGame(puzzle) {
  return {
    v: 1,
    id: puzzle.id,
    cells: new Array(puzzle.width * puzzle.height).fill(UNKNOWN),
    elapsed: 0,
    hints: 0,
    finished: false,
    history: [],
    future: [],
  };
}

export function fromJSON(data) {
  if (!data || data.v !== 1 || !PUZZLES.has(data.id)) return null;
  const p = PUZZLES.get(data.id);
  if (!Array.isArray(data.cells) || data.cells.length !== p.width * p.height) return null;
  return { history: [], future: [], ...data };
}

// ---------- Lines ----------

export const rowCells = (p, r) => [...Array(p.width)].map((_, c) => r * p.width + c);
export const colCells = (p, c) => [...Array(p.height)].map((_, r) => r * p.width + c);

// A line is finished when the filled squares match its clues exactly.
export function lineDone(p, game, kind, k) {
  const idx = kind === 'row' ? rowCells(p, k) : colCells(p, k);
  const clues = kind === 'row' ? p.rows[k] : p.cols[k];
  const got = cluesOf(idx.map((i) => game.cells[i]));
  return got.length === clues.length && got.every((n, j) => n === clues[j]);
}

export const isSolved = (p, game) => game.cells.every((v, i) => (v === FILLED) === (p.solution[i] === FILLED));

export function mistakes(p, game) {
  const out = [];
  game.cells.forEach((v, i) => {
    if (v !== UNKNOWN && v !== p.solution[i]) out.push(i);
  });
  return out;
}

// ---------- Changes and undo ----------

// Sets squares to `value` in one undoable move. With autoCross, any line
// that this finishes gets its remaining squares crossed out too.
export function paint(p, game, indexes, value, { autoCross = false } = {}) {
  if (game.finished) return false;
  const edits = new Map();
  for (const i of indexes) if (game.cells[i] !== value) edits.set(i, value);
  if (!edits.size) return false;
  const change = [...edits].map(([i, v]) => ({ i, before: game.cells[i], after: v }));
  for (const { i, after } of change) game.cells[i] = after;

  if (autoCross) {
    const rows = new Set(), cols = new Set();
    for (const { i } of change) { rows.add((i / p.width) | 0); cols.add(i % p.width); }
    const extra = [];
    for (const [kind, set] of [['row', rows], ['col', cols]]) {
      for (const k of set) {
        if (!lineDone(p, game, kind, k)) continue;
        for (const i of kind === 'row' ? rowCells(p, k) : colCells(p, k)) {
          if (game.cells[i] === UNKNOWN) { extra.push({ i, before: UNKNOWN, after: CROSSED }); game.cells[i] = CROSSED; }
        }
      }
    }
    change.push(...extra);
  }
  record(p, game, change);
  return true;
}

function record(p, game, change) {
  game.history.push(change);
  if (game.history.length > MAX_HISTORY) game.history.shift();
  game.future = [];
  if (isSolved(p, game)) finish(p, game);
}

function finish(p, game) {
  game.finished = true;
  // Cross out whatever is left, so the finished grid is clean.
  game.cells = game.cells.map((v) => (v === FILLED ? FILLED : CROSSED));
}

export function undo(p, game) {
  const change = game.history.pop();
  if (!change) return false;
  for (let k = change.length - 1; k >= 0; k--) game.cells[change[k].i] = change[k].before;
  game.future.push(change);
  return true;
}

export function redo(p, game) {
  const change = game.future.pop();
  if (!change) return false;
  for (const { i, after } of change) game.cells[i] = after;
  game.history.push(change);
  if (isSolved(p, game)) finish(p, game);
  return true;
}

export function restart(p, game) {
  return paint(p, game, game.cells.map((_, i) => i), UNKNOWN);
}

// ---------- Hints ----------

// One of:
//   { kind: 'mistake', cells }                 squares that are wrong
//   { kind: 'line', line: 'row'|'column', index, gains: [[i, value]] }
export function findHint(p, game) {
  const wrong = mistakes(p, game);
  if (wrong.length) return { kind: 'mistake', cells: wrong };
  const step = nextLine(p, game.cells);
  if (step) return { kind: 'line', line: step.kind, index: step.index, gains: step.gains, cells: step.gains.map(([i]) => i) };
  // Not reachable for line-solvable puzzles, but never leave the player stuck.
  const i = game.cells.findIndex((v, k) => v === UNKNOWN && p.solution[k] === FILLED);
  return { kind: 'line', line: 'row', index: (i / p.width) | 0, gains: [[i, FILLED]], cells: [i] };
}

export function applyHint(p, game, hint, opts) {
  game.hints++;
  if (hint.kind === 'mistake') return paint(p, game, hint.cells, UNKNOWN);
  // Gains can be a mix of filled and crossed squares: one move for both.
  const fills = hint.gains.filter(([, v]) => v === FILLED).map(([i]) => i);
  const crosses = hint.gains.filter(([, v]) => v === EMPTY).map(([i]) => i);
  const before = game.history.length;
  if (crosses.length) paint(p, game, crosses, CROSSED);
  if (fills.length && !game.finished) paint(p, game, fills, FILLED, opts);
  // Merge into one undo step.
  while (game.history.length > before + 1) {
    const last = game.history.pop();
    game.history[game.history.length - 1].push(...last);
  }
  return true;
}
