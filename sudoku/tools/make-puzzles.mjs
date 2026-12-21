// Builds js/puzzles.js: a bank of puzzles for each level, each with exactly one
// solution and graded by the hardest technique a person needs (see logic.js).
//
//   node tools/make-puzzles.mjs [count per level]
//
// Every puzzle is shuffled into a fresh-looking one when it is played (see
// transform.js), so a few hundred per level go a very long way.

import { writeFileSync } from 'node:fs';
import { randomSolution, countSolutions, stringify } from '../js/grid.js';
import { grade, LEVELS } from '../js/logic.js';
import { seeded } from '../js/transform.js';

const PER_LEVEL = Number(process.argv[2]) || 300;

// Fewest given numbers to leave, per level. Easy and medium puzzles keep more
// numbers so they feel gentle, not just technically simple.
const MIN_GIVENS = { easy: 36, medium: 30, hard: 24, expert: 22 };

const random = seeded(20261221);

// Remove numbers in pairs that mirror through the centre (like most printed
// puzzles), keeping only removals that leave exactly one solution.
function carve(solution, minGivens) {
  const puzzle = solution.slice();
  const order = [...Array(41).keys()];
  for (let k = order.length - 1; k > 0; k--) {
    const j = Math.floor(random() * (k + 1));
    [order[k], order[j]] = [order[j], order[k]];
  }
  let givens = 81;
  for (const i of order) {
    const pair = i === 40 ? [40] : [i, 80 - i];
    if (givens - pair.length < minGivens) continue;
    const saved = pair.map((p) => puzzle[p]);
    for (const p of pair) puzzle[p] = 0;
    if (countSolutions(puzzle, 2) === 1) givens -= pair.length;
    else pair.forEach((p, n) => { puzzle[p] = saved[n]; });
  }
  return puzzle;
}

const bank = Object.fromEntries(LEVELS.map((l) => [l, []]));
const seen = new Set();
const started = Date.now();
let tries = 0;
while (LEVELS.some((l) => bank[l].length < PER_LEVEL)) {
  for (const [n, level] of LEVELS.entries()) {
    if (bank[level].length >= PER_LEVEL) continue;
    tries++;
    const puzzle = carve(randomSolution(random), MIN_GIVENS[level]);
    const g = grade(puzzle);
    if (!g.solved) continue;
    const got = LEVELS[g.level - 1];
    const key = stringify(puzzle);
    if (seen.has(key)) continue;
    // A carve aimed at one level may land on another; keep it if that one
    // still needs puzzles and the puzzle suits that level's number of givens.
    const givens = puzzle.filter(Boolean).length;
    if (bank[got].length < PER_LEVEL && givens >= MIN_GIVENS[got] && (got === level || n > LEVELS.indexOf(got))) {
      bank[got].push(key);
      seen.add(key);
    }
  }
  if (tries % 500 === 0) {
    console.log(`${tries} tries, ${((Date.now() - started) / 1000).toFixed(0)}s:`, LEVELS.map((l) => `${l} ${bank[l].length}`).join(', '));
  }
}

const lines = LEVELS.map((l) => `  ${l}: [\n${bank[l].map((p) => `    '${p}',`).join('\n')}\n  ],`).join('\n');
writeFileSync(new URL('../js/puzzles.js', import.meta.url), `// Made by tools/make-puzzles.mjs. Do not edit by hand.
// ${PER_LEVEL} puzzles per level, each with exactly one solution. '.' is an empty square.

export const PUZZLES = {
${lines}
};
`);
console.log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s after ${tries} tries.`);
