// Sudoku grid basics: units, peers, conflicts and a fast solution counter.
// Pure functions, no screen code. A grid is an array of 81 numbers, 0 = empty,
// read row by row. Squares are numbered 0–80.

export const rowOf = (i) => (i / 9) | 0;
export const colOf = (i) => i % 9;
export const boxOf = (i) => ((rowOf(i) / 3) | 0) * 3 + ((colOf(i) / 3) | 0);

// The 27 units: rows 0–8, columns 9–17, boxes 18–26.
export const UNITS = [];
for (let r = 0; r < 9; r++) UNITS.push([...Array(9)].map((_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push([...Array(9)].map((_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const r0 = ((b / 3) | 0) * 3;
  const c0 = (b % 3) * 3;
  UNITS.push([...Array(9)].map((_, k) => (r0 + ((k / 3) | 0)) * 9 + c0 + (k % 3)));
}

// The three units (row, column, box) each square belongs to.
export const UNITS_OF = [...Array(81)].map((_, i) => [rowOf(i), 9 + colOf(i), 18 + boxOf(i)]);

// The 20 other squares that share a row, column or box with each square.
export const PEERS = [...Array(81)].map((_, i) => {
  const set = new Set();
  for (const u of UNITS_OF[i]) for (const j of UNITS[u]) if (j !== i) set.add(j);
  return [...set];
});

export const sees = (a, b) => a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));

// Bit masks: digit d is bit (d - 1).
export const ALL = 0x1ff;
export const bit = (d) => 1 << (d - 1);
export function digitsOf(mask) {
  const out = [];
  for (let d = 1; d <= 9; d++) if (mask & bit(d)) out.push(d);
  return out;
}
export function popcount(mask) {
  let n = 0;
  while (mask) { mask &= mask - 1; n++; }
  return n;
}

export function parse(str) {
  if (typeof str !== 'string' || str.length !== 81) throw new Error('A grid needs 81 characters');
  return [...str].map((ch) => (ch >= '1' && ch <= '9' ? +ch : 0));
}
export const stringify = (grid) => grid.map((d) => d || '.').join('');

// Squares whose number clashes with the same number in a peer.
export function conflicts(grid) {
  const bad = new Set();
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const j of PEERS[i]) if (grid[j] === grid[i]) { bad.add(i); bad.add(j); }
  }
  return bad;
}

// The numbers that could still go in square i, as a mask.
export function candidatesAt(grid, i) {
  if (grid[i]) return 0;
  let used = 0;
  for (const j of PEERS[i]) if (grid[j]) used |= bit(grid[j]);
  return ALL & ~used;
}

export const isComplete = (grid) => grid.every((d) => d > 0) && conflicts(grid).size === 0;

// Counts solutions up to `limit` (2 is enough to tell "unique" apart).
// Bit-mask backtracking that always branches on the square with the fewest
// options, which solves any sudoku in well under a millisecond.
export function countSolutions(grid, limit = 2, out = null) {
  const g = grid.slice();
  const rows = new Array(9).fill(0);
  const cols = new Array(9).fill(0);
  const boxes = new Array(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const d = g[i];
    if (!d) continue;
    const m = bit(d);
    if ((rows[rowOf(i)] | cols[colOf(i)] | boxes[boxOf(i)]) & m) return 0; // clash in the givens
    rows[rowOf(i)] |= m; cols[colOf(i)] |= m; boxes[boxOf(i)] |= m;
  }
  let count = 0;
  const search = () => {
    let best = -1;
    let bestMask = 0;
    let bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const mask = ALL & ~(rows[rowOf(i)] | cols[colOf(i)] | boxes[boxOf(i)]);
      const n = popcount(mask);
      if (n < bestN) { best = i; bestMask = mask; bestN = n; if (n <= 1) break; }
    }
    if (best < 0) {
      count++;
      if (out && count === 1) out.push(...g);
      return count >= limit;
    }
    const r = rowOf(best), c = colOf(best), b = boxOf(best);
    let mask = bestMask;
    while (mask) {
      const m = mask & -mask;
      mask ^= m;
      g[best] = 31 - Math.clz32(m) + 1;
      rows[r] |= m; cols[c] |= m; boxes[b] |= m;
      if (search()) return true;
      rows[r] ^= m; cols[c] ^= m; boxes[b] ^= m;
    }
    g[best] = 0;
    return false;
  };
  search();
  return count;
}

// The solution of a puzzle, or null when it has none.
export function solve(grid) {
  const out = [];
  return countSolutions(grid, 1, out) ? out : null;
}

// A random complete grid. `random` returns [0, 1).
export function randomSolution(random = Math.random) {
  const g = new Array(81).fill(0);
  const fill = (i) => {
    if (i === 81) return true;
    const opts = digitsOf(candidatesAt(g, i));
    for (let k = opts.length - 1; k > 0; k--) {
      const j = Math.floor(random() * (k + 1));
      [opts[k], opts[j]] = [opts[j], opts[k]];
    }
    for (const d of opts) {
      g[i] = d;
      if (fill(i + 1)) return true;
    }
    g[i] = 0;
    return false;
  };
  fill(0);
  return g;
}
