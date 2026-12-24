// Builds js/puzzles.js from tools/pictures.txt, after checking that every
// picture can be solved line by line: that proves it has exactly one answer
// and never needs a guess. Run: npm run puzzles
import { readFileSync, writeFileSync } from 'node:fs';
import { parseDrafts } from './check.mjs';
import { cluesFromPicture, solveByLines } from '../js/solver.js';

const PACKS = [
  { size: 5, id: 'warmup', name: 'Warm-up' },
  { size: 10, id: 'small', name: 'Small' },
  { size: 15, id: 'medium', name: 'Medium' },
  { size: 20, id: 'large', name: 'Large' },
];

const pictures = parseDrafts(readFileSync(new URL('./pictures.txt', import.meta.url), 'utf8'));
const ids = new Set();
let bad = 0;
for (const p of pictures) {
  const w = p.rows[0].length;
  const problem =
    ids.has(p.id) ? 'duplicate id'
    : p.rows.some((r) => r.length !== w || /[^#.]/.test(r)) ? 'rows must be the same length, using only # and .'
    : p.rows.length !== w || !PACKS.some((k) => k.size === w) ? `size ${w}×${p.rows.length} is not one of the packs`
    : !/^#[0-9a-f]{6}$/i.test(p.color || '') ? 'needs a colour like #E5484D'
    : !solveByLines(cluesFromPicture(p.rows)).solved ? 'cannot be solved line by line (run tools/check.mjs pictures.txt for fixes)'
    : null;
  ids.add(p.id);
  if (problem) { console.error(`✗ ${p.id}: ${problem}`); bad++; }
}
if (bad) process.exit(1);

const packs = PACKS.map((k) => ({ ...k, puzzles: pictures.filter((p) => p.rows[0].length === k.size) }));
const q = JSON.stringify;
const body = packs.map((k) => `  {
    id: ${q(k.id)}, name: ${q(k.name)}, size: ${k.size},
    puzzles: [
${k.puzzles.map((p) => `      { id: ${q(p.id)}, name: ${q(p.name)}, color: ${q(p.color)}, rows: [
${p.rows.map((r) => `        ${q(r)},`).join('\n')}
      ] },`).join('\n')}
    ],
  },`).join('\n');
const out = `// Made by tools/build.mjs from tools/pictures.txt. Do not edit by hand.
// Every picture is checked to be solvable line by line: one answer, no guessing.

export const PACKS = [
${body}
];
`;
writeFileSync(new URL('../js/puzzles.js', import.meta.url), out);
console.log(`✓ ${pictures.length} puzzles in ${packs.length} packs: ${packs.map((k) => `${k.name} ${k.puzzles.length}`).join(', ')}`);
