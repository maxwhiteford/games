// Rules, solver, grading, puzzle bank and game model. Run: npm test (Node 20+)
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNITS, PEERS, parse, stringify, conflicts, countSolutions, solve, isComplete, randomSolution } from '../js/grid.js';
import { grade, makeState, nextStep, applyStep, LEVELS } from '../js/logic.js';
import { transform, seeded } from '../js/transform.js';
import { PUZZLES } from '../js/puzzles.js';
import * as G from '../js/game.js';

const SAMPLE = '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';

test('units and peers', () => {
  assert.equal(UNITS.length, 27);
  for (const u of UNITS) assert.equal(new Set(u).size, 9);
  for (const p of PEERS) assert.equal(p.length, 20);
});

test('solver finds the one solution and spots clashes', () => {
  const g = parse(SAMPLE);
  assert.equal(countSolutions(g), 1);
  const s = solve(g);
  assert.ok(isComplete(s));
  assert.equal(stringify(s), '534678912672195348198342567859761423426853791713924856961537284287419635345286179');
  const bad = g.slice(); bad[2] = 5;
  assert.deepEqual([...conflicts(bad)].sort((a, b) => a - b), [0, 2]);
  assert.equal(countSolutions(new Array(81).fill(0), 2), 2);
  assert.ok(isComplete(randomSolution(seeded(7))));
});

test('every technique step agrees with the real solution', () => {
  // Walk a sample of every level step by step: a placement must be the right
  // number and an elimination must never rule out the right number.
  const used = new Set();
  for (const level of LEVELS) {
    for (const p of PUZZLES[level].slice(0, 60)) {
      const grid = parse(p);
      const sol = solve(grid);
      const state = makeState(grid);
      for (;;) {
        if (state.grid.every(Boolean)) break;
        const step = nextStep(state);
        assert.ok(step, `${level} puzzle gets stuck: ${p}`);
        used.add(step.technique);
        if (step.place) assert.equal(step.place[1], sol[step.place[0]], `${step.technique} placed a wrong number`);
        for (const [i, d] of step.eliminate) assert.notEqual(sol[i], d, `${step.technique} ruled out the answer`);
        assert.ok(step.text.length > 20);
        applyStep(state, step);
      }
    }
  }
  for (const t of ['Full house', 'Hidden single', 'Naked single', 'Pointing', 'Box/line', 'Naked pair', 'Hidden pair', 'X-Wing']) {
    assert.ok(used.has(t), `${t} is exercised`);
  }
});

test('the bank: one solution each, graded to its level, no repeats', () => {
  const all = new Set();
  const MIN = { easy: 36, medium: 30, hard: 24, expert: 22 };
  for (const [n, level] of LEVELS.entries()) {
    assert.ok(PUZZLES[level].length >= 250, `${level} has enough puzzles`);
    for (const p of PUZZLES[level]) {
      const g = parse(p);
      assert.equal(countSolutions(g, 2), 1);
      const r = grade(g);
      assert.ok(r.solved);
      assert.equal(r.level, n + 1, `${level} puzzle graded ${r.level}: ${p}`);
      assert.ok(g.filter(Boolean).length >= MIN[level]);
      assert.ok(!all.has(p));
      all.add(p);
    }
  }
});

test('shuffling keeps the puzzle valid and just as hard', () => {
  for (const level of LEVELS) {
    for (const p of PUZZLES[level].slice(0, 15)) {
      const g = parse(p);
      for (const seed of [1, 99, 123456]) {
        const t = transform(g, seed);
        assert.equal(t.filter(Boolean).length, g.filter(Boolean).length);
        assert.equal(countSolutions(t, 2), 1);
        assert.equal(grade(t).level, grade(g).level);
      }
    }
  }
});

test('game: numbers, notes, undo and redo', () => {
  const game = G.newGame('easy', { index: 0, seed: 42 });
  const empty = game.values.findIndex((d) => !d);
  const peer = PEERS[empty].find((j) => !game.values[j]);
  const d = game.solution[empty];
  G.toggleNote(game, peer, d);
  assert.ok(game.notes[peer]);
  G.setDigit(game, empty, d);
  assert.equal(game.values[empty], d);
  assert.equal(game.notes[peer], 0, 'auto notes crossed the number off a peer');
  G.undo(game);
  assert.equal(game.values[empty], 0);
  assert.ok(game.notes[peer], 'undo puts the note back');
  G.redo(game);
  assert.equal(game.values[empty], d);
  G.setDigit(game, empty, d);
  assert.equal(game.values[empty], 0, 'writing the same number again clears it');
  const given = game.givens.findIndex(Boolean);
  assert.equal(G.setDigit(game, given, 1), false, 'givens are fixed');
});

test('game: hints solve a whole puzzle, and fix mistakes first', () => {
  for (const level of LEVELS) {
    const game = G.newGame(level, { index: 3, seed: 7 });
    const empty = game.values.findIndex((d) => !d);
    G.setDigit(game, empty, (game.solution[empty] % 9) + 1);
    let hint = G.findHint(game);
    assert.equal(hint.kind, 'mistake');
    G.applyHint(game, hint);
    let guard = 0;
    while (!game.finished && guard++ < 1000) {
      hint = G.findHint(game);
      assert.equal(hint.kind, 'step', `${level}: a technique always applies`);
      G.applyHint(game, hint);
    }
    assert.ok(game.finished && G.isSolved(game), `${level} solved by hints alone`);
  }
});

test('game: fill notes, restart and save', () => {
  const game = G.newGame('medium', { random: seeded(3) });
  G.fillNotes(game);
  for (let i = 0; i < 81; i++) {
    if (!game.values[i]) assert.ok(game.notes[i] & (1 << (game.solution[i] - 1)), 'notes always include the answer');
  }
  const copy = G.fromJSON(JSON.parse(JSON.stringify(G.toJSON(game))));
  assert.deepEqual(copy.notes, game.notes);
  G.restart(game);
  assert.deepEqual(game.values, game.givens);
  assert.equal(G.fromJSON({ v: 2 }), null);
});
