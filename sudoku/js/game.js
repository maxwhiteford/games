// A game of sudoku in progress: the numbers and notes the player has written,
// undo/redo, hints and the clock. Pure data and functions, no screen code, so
// it can be saved as JSON and tested on its own.

import { PEERS, bit, candidatesAt, digitsOf, solve, parse } from './grid.js';
import { makeState, nextStep, LEVELS } from './logic.js';
import { transform } from './transform.js';
import { PUZZLES } from './puzzles.js';

const MAX_HISTORY = 300;

// Starts a game from the puzzle bank. `index` and `seed` pick and shuffle the
// puzzle; leave them out for a random one.
export function newGame(level, { index, seed, random = Math.random } = {}) {
  if (!LEVELS.includes(level)) throw new Error(`Unknown level ${level}`);
  const bank = PUZZLES[level];
  const i = index ?? Math.floor(random() * bank.length);
  const s = seed ?? Math.floor(random() * 2 ** 31);
  const givens = transform(parse(bank[i]), s);
  return {
    v: 1,
    level,
    index: i,
    seed: s,
    givens,
    solution: solve(givens),
    values: givens.slice(),
    notes: new Array(81).fill(0),   // pencil marks, as bit masks
    removed: new Array(81).fill(0), // options ruled out by accepted hints
    elapsed: 0,                     // seconds played
    hints: 0,
    finished: false,
    history: [],
    future: [],
  };
}

export const isGiven = (game, i) => game.givens[i] > 0;
export const isWrong = (game, i) => game.values[i] > 0 && game.values[i] !== game.solution[i];
export const isSolved = (game) => game.values.every((d, i) => d === game.solution[i]);
export const wrongSquares = (game) => game.values.map((_, i) => i).filter((i) => isWrong(game, i));

// How many of each number are on the board (index 1–9).
export function counts(game) {
  const n = new Array(10).fill(0);
  for (const d of game.values) if (d) n[d]++;
  return n;
}

// ---------- Changes and undo ----------
// Every move is recorded as the before/after of each square it touched.

function snap(game, i) {
  return { v: game.values[i], n: game.notes[i], r: game.removed[i] };
}

function commit(game, edits) {
  // edits: Map of square → after-state; records only real changes.
  const change = [];
  for (const [i, after] of edits) {
    const before = snap(game, i);
    const next = { ...before, ...after };
    if (next.v === before.v && next.n === before.n && next.r === before.r) continue;
    change.push({ i, before, after: next });
  }
  if (!change.length) return false;
  for (const { i, after } of change) put(game, i, after);
  game.history.push(change);
  if (game.history.length > MAX_HISTORY) game.history.shift();
  game.future = [];
  if (isSolved(game)) game.finished = true;
  return true;
}

function put(game, i, { v, n, r }) {
  game.values[i] = v;
  game.notes[i] = n;
  game.removed[i] = r;
}

export function undo(game) {
  const change = game.history.pop();
  if (!change) return false;
  for (const { i, before } of change) put(game, i, before);
  game.future.push(change);
  return true;
}

export function redo(game) {
  const change = game.future.pop();
  if (!change) return false;
  for (const { i, after } of change) put(game, i, after);
  game.history.push(change);
  if (isSolved(game)) game.finished = true;
  return true;
}

// ---------- Moves ----------

// Writes number d in square i (writing the same number again clears it).
// With autoNotes, d is also crossed off the notes of every square it sees.
export function setDigit(game, i, d, { autoNotes = true } = {}) {
  if (game.finished || isGiven(game, i)) return false;
  const edits = new Map();
  const clearing = game.values[i] === d;
  edits.set(i, { v: clearing ? 0 : d, n: 0 });
  if (!clearing && autoNotes) {
    for (const j of PEERS[i]) {
      if (game.notes[j] & bit(d)) edits.set(j, { n: game.notes[j] & ~bit(d) });
    }
  }
  return commit(game, edits);
}

export function toggleNote(game, i, d) {
  if (game.finished || game.values[i]) return false;
  return commit(game, new Map([[i, { n: game.notes[i] ^ bit(d) }]]));
}

export function erase(game, i) {
  if (game.finished || isGiven(game, i)) return false;
  return commit(game, new Map([[i, { v: 0, n: 0 }]]));
}

// Pencils in every number that could still go in each empty square.
export function fillNotes(game) {
  if (game.finished) return false;
  const edits = new Map();
  for (let i = 0; i < 81; i++) {
    if (game.values[i]) continue;
    edits.set(i, { n: candidatesAt(game.values, i) & ~game.removed[i] });
  }
  return commit(game, edits);
}

export function restart(game) {
  const edits = new Map();
  for (let i = 0; i < 81; i++) {
    if (!isGiven(game, i)) edits.set(i, { v: 0, n: 0, r: 0 });
  }
  return commit(game, edits);
}

// ---------- Hints ----------

// The next hint for where the game stands. One of:
//   { kind: 'mistake', cells, text }   wrong numbers to take out first
//   { kind: 'step', step, text }       the next logical step (see logic.js)
//   { kind: 'reveal', cells, place }   a number, when no technique applies
export function findHint(game) {
  const wrong = wrongSquares(game);
  if (wrong.length) {
    return {
      kind: 'mistake', cells: wrong,
      text: wrong.length === 1
        ? 'This number isn’t right. Take it out, then try again.'
        : `These ${wrong.length} numbers aren’t right. Take them out, then try again.`,
    };
  }
  const step = nextStep(makeState(game.values, game.removed));
  if (step) return { kind: 'step', step, cells: step.cells, text: step.text };
  // Nothing a person could spot: give away the square with the fewest options.
  let best = -1, fewest = 10;
  for (let i = 0; i < 81; i++) {
    if (game.values[i]) continue;
    const n = digitsOf(candidatesAt(game.values, i)).length;
    if (n < fewest) { fewest = n; best = i; }
  }
  return { kind: 'reveal', cells: [best], place: [best, game.solution[best]], text: `Here is a number to get you going: this square is ${game.solution[best]}.` };
}

export function applyHint(game, hint, { autoNotes = true } = {}) {
  game.hints++;
  if (hint.kind === 'mistake') {
    return commit(game, new Map(hint.cells.map((i) => [i, { v: 0, n: 0 }])));
  }
  const place = hint.kind === 'reveal' ? hint.place : hint.step.place;
  if (place) {
    const [i, d] = place;
    return setDigit(game, i, d, { autoNotes });
  }
  // Ruling out options: remember them, and cross them off the notes too.
  const edits = new Map();
  for (const [i, d] of hint.step.eliminate) {
    const cur = edits.get(i) || { n: game.notes[i], r: game.removed[i] };
    edits.set(i, { n: cur.n & ~bit(d), r: cur.r | bit(d) });
  }
  return commit(game, edits);
}

// Plain JSON for saving. The undo history is kept so it survives a reload.
export const toJSON = (game) => JSON.parse(JSON.stringify(game));

export function fromJSON(data) {
  if (!data || data.v !== 1 || !Array.isArray(data.values) || data.values.length !== 81) return null;
  return { history: [], future: [], ...data };
}
