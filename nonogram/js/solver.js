// Nonogram logic. Pure functions, no screen code.
//
// A line is an array of squares: 0 = not decided, 1 = filled, 2 = empty.
// Clues are the run lengths, e.g. [3, 1].

export const UNKNOWN = 0, FILLED = 1, EMPTY = 2;

// The clues for a line of filled (truthy) / empty squares.
export function cluesOf(line) {
  const out = [];
  let run = 0;
  for (const v of line) {
    if (v === FILLED || v === true) run++;
    else if (run) { out.push(run); run = 0; }
  }
  if (run) out.push(run);
  return out;
}

// Everything that can be worked out about one line from its clues and what is
// already decided. Returns a new line with every square that is the same in
// all possible arrangements filled in, or null if no arrangement fits.
export function solveLine(clues, line) {
  const n = line.length;
  const k = clues.length;
  // fits[i][j]: clues j… can be placed in squares i… (memoised)
  const fits = Array.from({ length: n + 2 }, () => new Array(k + 1));
  const canEmpty = (i) => line[i] !== FILLED;
  const blockFits = (i, len) => {
    if (i + len > n) return false;
    for (let p = i; p < i + len; p++) if (line[p] === EMPTY) return false;
    return i + len === n || line[i + len] !== FILLED;
  };
  const fit = (i, j) => {
    if (i >= n) return j === k;
    if (fits[i][j] !== undefined) return fits[i][j];
    let ok = false;
    if (canEmpty(i) && fit(i + 1, j)) ok = true;
    if (!ok && j < k && blockFits(i, clues[j]) && fit(i + clues[j] + 1, j + 1)) ok = true;
    fits[i][j] = ok;
    return ok;
  };
  if (!fit(0, 0)) return null;

  const couldFill = new Array(n).fill(false);
  const couldEmpty = new Array(n).fill(false);
  const seen = new Set();
  const stack = [[0, 0]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const key = i * 64 + j;
    if (seen.has(key)) continue;
    seen.add(key);
    if (i >= n) continue;
    if (canEmpty(i) && fit(i + 1, j)) {
      couldEmpty[i] = true;
      stack.push([i + 1, j]);
    }
    if (j < k && blockFits(i, clues[j]) && fit(i + clues[j] + 1, j + 1)) {
      const len = clues[j];
      for (let p = i; p < i + len; p++) couldFill[p] = true;
      if (i + len < n) couldEmpty[i + len] = true;
      stack.push([i + len + 1, j + 1]);
    }
  }
  return line.map((v, i) => (couldFill[i] && !couldEmpty[i] ? FILLED : couldEmpty[i] && !couldFill[i] ? EMPTY : v));
}

// A puzzle as clue lists, from its picture (rows of '#' and '.').
export function cluesFromPicture(rows) {
  const grid = rows.map((r) => [...r].map((ch) => (ch === '#' ? FILLED : EMPTY)));
  const h = grid.length, w = grid[0].length;
  return {
    width: w, height: h,
    rows: grid.map((r) => cluesOf(r)),
    cols: [...Array(w)].map((_, c) => cluesOf(grid.map((r) => r[c]))),
  };
}

const rowOf = (cells, w, r) => cells.slice(r * w, r * w + w);
const colOf = (cells, w, h, c) => [...Array(h)].map((_, r) => cells[r * w + c]);

// Solves as far as line-by-line logic goes. Returns the cells (row by row)
// and whether every square was decided. A puzzle that is fully decided this
// way has exactly one answer and never needs a guess.
export function solveByLines({ width: w, height: h, rows, cols }, start = null) {
  const cells = start ? start.slice() : new Array(w * h).fill(UNKNOWN);
  let dirtyRows = new Set([...Array(h).keys()]);
  let dirtyCols = new Set([...Array(w).keys()]);
  let steps = 0;
  while (dirtyRows.size || dirtyCols.size) {
    const nextRows = new Set(), nextCols = new Set();
    for (const r of dirtyRows) {
      const out = solveLine(rows[r], rowOf(cells, w, r));
      if (!out) return { cells, solved: false, contradiction: true, steps };
      out.forEach((v, c) => { if (v !== cells[r * w + c]) { cells[r * w + c] = v; nextCols.add(c); } });
      steps++;
    }
    for (const c of dirtyCols) {
      const out = solveLine(cols[c], colOf(cells, w, h, c));
      if (!out) return { cells, solved: false, contradiction: true, steps };
      out.forEach((v, r) => { if (v !== cells[r * w + c]) { cells[r * w + c] = v; nextRows.add(r); } });
      steps++;
    }
    dirtyRows = nextRows;
    dirtyCols = nextCols;
  }
  return { cells, solved: cells.every((v) => v !== UNKNOWN), contradiction: false, steps };
}

// The next line a person could make progress on, given the squares decided
// so far (wrong squares should be dealt with first). Rows before columns,
// top to bottom, and the line with the most to gain wins.
export function nextLine(puzzle, cells) {
  const { width: w, height: h, rows, cols } = puzzle;
  let best = null;
  const consider = (kind, index, clues, line, at) => {
    const out = solveLine(clues, line);
    if (!out) return;
    const gains = [];
    out.forEach((v, p) => { if (line[p] === UNKNOWN && v !== UNKNOWN) gains.push([at(p), v]); });
    if (gains.length && (!best || gains.length > best.gains.length)) best = { kind, index, gains };
  };
  for (let r = 0; r < h; r++) consider('row', r, rows[r], rowOf(cells, w, r), (c) => r * w + c);
  for (let c = 0; c < w; c++) consider('column', c, cols[c], colOf(cells, w, h, c), (r) => r * w + c);
  return best;
}
