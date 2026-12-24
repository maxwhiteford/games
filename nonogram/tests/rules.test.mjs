// Line solver, puzzle library and game model. Run: npm test (Node 20+)
import test from 'node:test';
import assert from 'node:assert/strict';
import { solveLine, cluesOf, cluesFromPicture, solveByLines, UNKNOWN as U, FILLED as F, EMPTY as E } from '../js/solver.js';
import { PACKS } from '../js/puzzles.js';
import * as G from '../js/game.js';

test('clues from a line', () => {
  assert.deepEqual(cluesOf([F, F, E, F, U, F]), [2, 1, 1]);
  assert.deepEqual(cluesOf([E, E]), []);
});

test('line solver: overlaps, full lines, contradictions', () => {
  // 8 in 10: the middle 6 must be filled.
  assert.deepEqual(solveLine([8], new Array(10).fill(U)), [U, U, F, F, F, F, F, F, U, U]);
  // 3 1 1 in 7 is exactly one arrangement.
  assert.deepEqual(solveLine([3, 1, 1], new Array(7).fill(U)), [F, F, F, E, F, E, F]);
  // no clues: everything is empty.
  assert.deepEqual(solveLine([], [U, U, U]), [E, E, E]);
  // a filled square at the edge anchors a run.
  assert.deepEqual(solveLine([2], [F, U, U, U]), [F, F, E, E]);
  // impossible
  assert.equal(solveLine([4], [U, E, U, U]), null);
  assert.equal(solveLine([1], [F, U, F]), null);
});

test('every puzzle: square, named, coloured and solvable line by line', () => {
  const ids = new Set();
  let total = 0;
  for (const pack of PACKS) {
    assert.ok(pack.puzzles.length >= 4, `${pack.name} has puzzles`);
    for (const p of pack.puzzles) {
      total++;
      assert.ok(!ids.has(p.id), `unique id ${p.id}`);
      ids.add(p.id);
      assert.equal(p.rows.length, pack.size);
      for (const r of p.rows) assert.match(r, new RegExp(`^[#.]{${pack.size}}$`));
      assert.match(p.color, /^#[0-9a-f]{6}$/i);
      const clues = cluesFromPicture(p.rows);
      const res = solveByLines(clues);
      assert.ok(res.solved, `${p.id} is solvable line by line`);
      assert.equal(res.cells.map((v) => (v === F ? '#' : '.')).join(''), p.rows.join(''), `${p.id} solves to its picture`);
      assert.ok(p.rows.join('').includes('#'));
    }
  }
  assert.ok(total >= 30);
});

test('game: painting, undo, redo and finished lines', () => {
  const p = G.PUZZLES.get('heart');
  const game = G.newGame(p);
  assert.ok(G.paint(p, game, G.rowCells(p, 1), G.FILLED));
  assert.ok(G.lineDone(p, game, 'row', 1));
  assert.ok(!G.lineDone(p, game, 'row', 0));
  G.undo(p, game);
  assert.ok(game.cells.every((v) => v === G.UNKNOWN));
  G.redo(p, game);
  assert.equal(game.cells.filter((v) => v === G.FILLED).length, 5);
  assert.equal(G.paint(p, game, G.rowCells(p, 1), G.FILLED), false, 'no change, no move');
});

test('game: auto-cross finishes a line', () => {
  const p = G.PUZZLES.get('heart');
  const game = G.newGame(p);
  G.paint(p, game, [4 * 5 + 2], G.FILLED, { autoCross: true }); // row 4 is "..#.."
  assert.deepEqual(G.rowCells(p, 4).map((i) => game.cells[i]), [G.CROSSED, G.CROSSED, G.FILLED, G.CROSSED, G.CROSSED]);
  G.undo(p, game);
  assert.ok(game.cells.every((v) => v === G.UNKNOWN), 'one undo takes back the crosses too');
});

test('game: hints solve every puzzle, fixing mistakes first', () => {
  for (const p of G.PUZZLES.values()) {
    const game = G.newGame(p);
    const wrongAt = p.solution.findIndex((v) => v === E);
    G.paint(p, game, [wrongAt], G.FILLED);
    let hint = G.findHint(p, game);
    assert.equal(hint.kind, 'mistake');
    assert.deepEqual(hint.cells, [wrongAt]);
    G.applyHint(p, game, hint);
    let guard = 0;
    while (!game.finished && guard++ < 500) {
      hint = G.findHint(p, game);
      assert.equal(hint.kind, 'line');
      for (const [i, v] of hint.gains) assert.equal(v, p.solution[i], `${p.id}: hint is right`);
      G.applyHint(p, game, hint);
    }
    assert.ok(game.finished && G.isSolved(p, game), `${p.id} solved by hints`);
    assert.ok(game.cells.every((v) => v !== G.UNKNOWN), 'finished grid is fully marked');
  }
});

test('game: saving', () => {
  const p = G.PUZZLES.get('cat');
  const game = G.newGame(p);
  G.paint(p, game, [0, 1], G.CROSSED);
  const back = G.fromJSON(JSON.parse(JSON.stringify(game)));
  assert.deepEqual(back.cells, game.cells);
  assert.equal(G.fromJSON({ v: 1, id: 'nope', cells: [] }), null);
});
