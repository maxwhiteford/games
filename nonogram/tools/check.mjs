// Checks nonogram pictures: equal row lengths, line-solvable (so exactly one
// answer and no guessing), and suggests one-pixel fixes when not.
//   node tools/check.mjs drafts.txt      check the drafts and print fixes
import { readFileSync } from 'node:fs';
import { cluesFromPicture, solveByLines, UNKNOWN } from '../js/solver.js';

export function parseDrafts(text) {
  return text.split(/\n\s*\n/).map((block) => block.trim().split('\n').filter((l) => !l.startsWith('//')))
    .filter((lines) => lines.length > 1)
    .map(([head, ...rows]) => { const [id, name, color] = head.split('|'); return { id, name, color, rows }; });
}

function solvable(rows) {
  return solveByLines(cluesFromPicture(rows));
}

function flip(rows, r, c) {
  return rows.map((row, i) => (i !== r ? row : row.slice(0, c) + (row[c] === '#' ? '.' : '#') + row.slice(c + 1)));
}

if (process.argv[2]) {
  const drafts = parseDrafts(readFileSync(new URL(process.argv[2], import.meta.url), 'utf8'));
  for (const p of drafts) {
    const w = p.rows[0].length;
    if (p.rows.some((r) => r.length !== w)) { console.log(`✗ ${p.id}: rows differ in length: ${p.rows.map((r) => r.length).join(',')}`); continue; }
    const res = solvable(p.rows);
    if (res.solved) { console.log(`✓ ${p.id} ${w}×${p.rows.length}`); continue; }
    const left = res.cells.filter((v) => v === UNKNOWN).length;
    console.log(`✗ ${p.id} ${w}×${p.rows.length}: ${left} squares can't be worked out`);
    // Try one-pixel changes near the undecided squares; prefer ones that
    // touch the fewest filled-square edges (least visible).
    const fixes = [];
    for (let r = 0; r < p.rows.length; r++) for (let c = 0; c < w; c++) {
      const near = [[0,0],[0,1],[1,0],[0,-1],[-1,0]].some(([dr, dc]) => res.cells[(r + dr) * w + c + dc] === UNKNOWN && r + dr >= 0 && r + dr < p.rows.length && c + dc >= 0 && c + dc < w);
      if (!near) continue;
      const t = flip(p.rows, r, c);
      if (solvable(t).solved) fixes.push([r, c, p.rows[r][c] === '#' ? 'remove' : 'add']);
    }
    if (fixes.length) console.log(`   one-pixel fixes: ${fixes.slice(0, 12).map(([r, c, a]) => `${a} r${r}c${c}`).join(', ')}`);
    else {
      // show the undecided squares
      console.log(p.rows.map((row, r) => '   ' + [...row].map((ch, c) => (res.cells[r * w + c] === UNKNOWN ? '?' : ch)).join('')).join('\n'));
    }
  }
}
