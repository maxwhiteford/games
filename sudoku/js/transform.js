// Turns one puzzle into a different-looking one of exactly the same
// difficulty: relabel the numbers, shuffle rows inside their band, shuffle the
// bands, do the same for columns, and maybe flip along the diagonal. None of
// these change which techniques the puzzle needs.

// A small seeded random number generator (mulberry32), so a saved game can
// record just its seed.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(xs, random) {
  const a = xs.slice();
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(random() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}

// Shuffled order of 0–8 that keeps each group of three together.
function bandOrder(random) {
  return shuffled([0, 1, 2], random).flatMap((b) => shuffled([0, 1, 2], random).map((r) => b * 3 + r));
}

export function transform(grid, seed) {
  const random = seeded(seed);
  const digits = [0, ...shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], random)];
  const rows = bandOrder(random);
  const cols = bandOrder(random);
  const flip = random() < 0.5;
  const out = new Array(81);
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const [sr, sc] = flip ? [cols[c], rows[r]] : [rows[r], cols[c]];
      out[r * 9 + c] = digits[grid[sr * 9 + sc]];
    }
  }
  return out;
}
