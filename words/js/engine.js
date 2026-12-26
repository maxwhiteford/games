// Word Tiles rules. Pure functions with no DOM, shared by the page, the
// computer player (ai.js) and the server (server/room.js).
//
// The board is 13 × 13, stored as one array of 169 cells, row by row. A cell
// is null or { l, b }: the letter ('a'–'z') and whether it is a blank tile
// (a blank scores nothing). A rack is an array of letters, with '?' for a
// blank. A play is a list of placements { i, l, b }: the cell, the letter,
// and whether the tile is a blank.

export const SIZE = 13;
export const CELLS = SIZE * SIZE;
export const CENTRE = (SIZE * SIZE - 1) / 2;
export const RACK = 7;
export const ALL_TILES_BONUS = 40;

// How many of each tile, and what each scores. Common letters are worth
// least; there are 80 letters and 2 blanks.
export const TILES = {
  a: [7, 1], b: [2, 4], c: [2, 3], d: [3, 2], e: [9, 1], f: [1, 4], g: [2, 3], h: [2, 4], i: [7, 1],
  j: [1, 9], k: [1, 5], l: [4, 1], m: [2, 3], n: [5, 1], o: [6, 1], p: [2, 3], q: [1, 10], r: [5, 1],
  s: [4, 1], t: [5, 1], u: [3, 2], v: [1, 5], w: [1, 5], x: [1, 8], y: [2, 4], z: [1, 9], '?': [2, 0],
};
export const value = (l) => TILES[l]?.[1] ?? 0;

// Bonus squares: 2L/3L double or triple the letter on them, 2W/3W the whole
// word. Only tiles placed this turn earn them. The centre is 2W and the
// first word must cover it.
export const BONUS = (() => {
  const b = new Array(CELLS).fill(null);
  const mark = (type, list) => {
    for (const [r, c] of list) {
      for (const [y, x] of [[r, c], [c, r]]) {
        for (const [yy, xx] of [[y, x], [SIZE - 1 - y, x], [y, SIZE - 1 - x], [SIZE - 1 - y, SIZE - 1 - x]]) b[yy * SIZE + xx] = type;
      }
    }
  };
  mark('3W', [[0, 3]]);
  mark('2W', [[2, 2], [4, 4], [6, 6]]);
  mark('3L', [[1, 5], [5, 1]]);
  mark('2L', [[0, 6], [3, 3], [5, 5], [2, 6]]);
  return b;
})();

export const row = (i) => Math.floor(i / SIZE);
export const col = (i) => i % SIZE;

// A shuffled bag of every tile.
export function newBag(rand = cryptoRandom) {
  const bag = [];
  for (const [l, [n]] of Object.entries(TILES)) for (let k = 0; k < n; k++) bag.push(l);
  return shuffle(bag, rand);
}

export function shuffle(a, rand = cryptoRandom) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cryptoRandom() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
}

const isEmptyBoard = (board) => board.every((c) => !c);

// Reads the word through cell i in one direction (step 1 across, SIZE down),
// with `placed` (a Map of cell → tile) laid on the board.
function wordAt(board, placed, i, step) {
  const at = (k) => placed.get(k) || board[k];
  const inLine = (a, b) => (step === 1 ? row(a) === row(b) : true);
  let start = i;
  while (start - step >= 0 && inLine(start - step, i) && at(start - step)) start -= step;
  const cells = [];
  for (let k = start; k < CELLS && inLine(k, i) && at(k); k += step) cells.push(k);
  return cells;
}

function scoreWord(board, placed, cells) {
  let sum = 0, mult = 1;
  for (const k of cells) {
    const t = placed.get(k) || board[k];
    let v = t.b ? 0 : value(t.l);
    if (placed.has(k)) {
      const bonus = BONUS[k];
      if (bonus === '2L') v *= 2;
      else if (bonus === '3L') v *= 3;
      else if (bonus === '2W') mult *= 2;
      else if (bonus === '3W') mult *= 3;
    }
    sum += v;
  }
  return sum * mult;
}

// Checks a play and works out its words and score. `isWord(word)` says
// whether a word is allowed. Returns { error } for a play that breaks the
// rules of placing tiles, otherwise { words, score, invalid }, where
// `invalid` lists any words that are not in the word list.
export function evaluate(board, placements, isWord) {
  if (!placements.length) return { error: 'Put some tiles on the board first.' };
  const placed = new Map();
  for (const p of placements) {
    if (p.i < 0 || p.i >= CELLS || board[p.i] || placed.has(p.i)) return { error: 'That square is already taken.' };
    if (!/^[a-z]$/.test(p.l)) return { error: 'Choose a letter for the blank tile.' };
    placed.set(p.i, { l: p.l, b: !!p.b });
  }
  const rows = new Set(placements.map((p) => row(p.i)));
  const cols = new Set(placements.map((p) => col(p.i)));
  if (rows.size > 1 && cols.size > 1) return { error: 'All your tiles must be in one row or one column.' };
  const first = isEmptyBoard(board);
  if (first && !placed.has(CENTRE)) return { error: 'The first word must cover the star in the middle.' };
  if (first && placements.length < 2) return { error: 'The first word needs at least two letters.' };

  // Direction of the main word: along the line of the tiles, or for a
  // single tile, whichever way makes a word.
  let step;
  if (placements.length > 1) step = rows.size === 1 ? 1 : SIZE;
  else step = wordAt(board, placed, placements[0].i, 1).length > 1 ? 1 : SIZE;
  const ordered = [...placed.keys()].sort((a, b) => a - b);
  const main = wordAt(board, placed, ordered[0], step);
  if (!ordered.every((k) => main.includes(k))) return { error: 'Your tiles must make one word, with no gaps.' };

  const words = [];
  if (main.length > 1) words.push(main);
  const cross = step === 1 ? SIZE : 1;
  for (const k of ordered) {
    const w = wordAt(board, placed, k, cross);
    if (w.length > 1) words.push(w);
  }
  if (!words.length) return { error: 'Words need at least two letters.' };
  if (!first && !words.some((w) => w.some((k) => board[k]))) return { error: 'Your word must join on to the words already on the board.' };

  const text = (cells) => cells.map((k) => (placed.get(k) || board[k]).l).join('');
  const out = words.map((cells) => ({ word: text(cells), cells, score: scoreWord(board, placed, cells) }));
  const bonus = placements.length === RACK ? ALL_TILES_BONUS : 0;
  return {
    words: out,
    score: out.reduce((a, w) => a + w.score, 0) + bonus,
    bonus,
    invalid: out.filter((w) => !isWord(w.word)).map((w) => w.word),
  };
}

// ---------- A whole game ----------
//
// { board, bag, racks, scores, names, turn, phase: 'play' | 'over',
//   scoreless (turns in a row with no score), log, winners }

export function newGame(names, rand = cryptoRandom) {
  if (names.length < 2 || names.length > 4) throw new Error('2 to 4 players');
  const bag = newBag(rand);
  return {
    board: new Array(CELLS).fill(null),
    bag,
    racks: names.map(() => bag.splice(0, RACK)),
    scores: names.map(() => 0),
    names: names.slice(),
    turn: 0,
    phase: 'play',
    scoreless: 0,
    log: [],
    winners: [],
  };
}

// Takes the tiles for a play out of a rack, or returns null if they are
// not all there.
function takeFromRack(rack, letters) {
  const left = rack.slice();
  for (const l of letters) {
    const k = left.indexOf(l);
    if (k < 0) return null;
    left.splice(k, 1);
  }
  return left;
}

const refill = (game, rack) => { while (rack.length < RACK && game.bag.length) rack.push(game.bag.shift()); };

export function play(game, placements, isWord) {
  if (game.phase !== 'play') throw new Error('The game is over.');
  const p = game.turn;
  const left = takeFromRack(game.racks[p], placements.map((t) => (t.b ? '?' : t.l)));
  if (!left) throw new Error('Those tiles are not on your rack.');
  const r = evaluate(game.board, placements, isWord);
  if (r.error) throw new Error(r.error);
  if (r.invalid.length) throw new Error(`${r.invalid.map((w) => w.toUpperCase()).join(', ')} ${r.invalid.length > 1 ? 'are' : 'is'} not in the word list.`);
  for (const t of placements) game.board[t.i] = { l: t.l, b: !!t.b };
  game.racks[p] = left;
  refill(game, left);
  game.scores[p] += r.score;
  game.scoreless = 0;
  game.log.push({ type: 'play', player: p, words: r.words.map((w) => w.word), score: r.score, bonus: r.bonus, cells: placements.map((t) => t.i) });
  if (!left.length && !game.bag.length) return finish(game, p);
  return next(game);
}

// Swaps tiles with the bag. Only allowed while the bag has a full rack's
// worth of tiles.
export function exchange(game, letters, rand = cryptoRandom) {
  if (game.phase !== 'play') throw new Error('The game is over.');
  if (game.bag.length < RACK) throw new Error(`You can only swap tiles while at least ${RACK} are left in the bag.`);
  if (!letters.length) throw new Error('Choose some tiles to swap.');
  const p = game.turn;
  const left = takeFromRack(game.racks[p], letters);
  if (!left) throw new Error('Those tiles are not on your rack.');
  const drawn = game.bag.splice(0, letters.length);
  game.bag.push(...letters);
  shuffle(game.bag, rand);
  game.racks[p] = left.concat(drawn);
  game.scoreless++;
  game.log.push({ type: 'swap', player: p, count: letters.length });
  return next(game);
}

export function pass(game) {
  if (game.phase !== 'play') throw new Error('The game is over.');
  game.scoreless++;
  game.log.push({ type: 'pass', player: game.turn });
  return next(game);
}

// Two players: the other one wins. More: the game ends with scores as they are.
export function resign(game, p) {
  if (game.phase !== 'play') return game;
  game.log.push({ type: 'resign', player: p });
  game.phase = 'over';
  if (game.names.length === 2) game.winners = [1 - p];
  else game.winners = leaders(game.scores);
  return game;
}

// After every player has had two turns in a row without scoring, the game ends.
function next(game) {
  if (game.scoreless >= game.names.length * 2) return finish(game, null);
  game.turn = (game.turn + 1) % game.names.length;
  return game;
}

const rackValue = (rack) => rack.reduce((a, l) => a + value(l), 0);
const leaders = (scores) => { const top = Math.max(...scores); return scores.map((s, i) => (s === top ? i : -1)).filter((i) => i >= 0); };

// Tiles left on racks count against their owners. A player who used all
// their tiles gains what everyone else had left.
function finish(game, wentOut) {
  game.phase = 'over';
  const left = game.racks.map(rackValue);
  game.final = left.map((v, i) => (i === wentOut ? left.reduce((a, b, j) => a + (j === i ? 0 : b), 0) : -v));
  game.scores = game.scores.map((s, i) => s + game.final[i]);
  game.log.push({ type: 'end', wentOut, final: game.final });
  game.winners = leaders(game.scores);
  return game;
}

// What one player may see: everyone's racks but theirs are hidden, and so
// is the order of the bag. Used by the server.
export function viewFor(game, p) {
  return {
    ...game,
    bag: game.bag.length,
    racks: game.racks.map((r, i) => (i === p || game.phase === 'over' ? r : r.length)),
  };
}

// Reads the word list file: one word per line, '#1' to '#3' starting each
// tier. Returns a Map of word → tier.
export function parseWords(text) {
  const words = new Map();
  let tier = 1;
  for (const line of text.split('\n')) {
    if (!line) continue;
    if (line[0] === '#') { const t = Number(line.slice(1)); if (t) tier = t; continue; }
    words.set(line.trim(), tier);
  }
  return words;
}
