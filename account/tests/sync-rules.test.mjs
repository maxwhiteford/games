// How two devices' copies of a saved game are merged.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, ruleFor, lww, fields, game, timedGame, joinLists, byId, solved, pairRecords, best, either } from '../sync-rules.js';

test('settings: each device’s own change is kept, field by field', () => {
  const base = { a: 1, b: 1, c: 1 };
  assert.deepEqual(fields(base, { a: 2, b: 1, c: 1 }, { a: 1, b: 3, c: 1 }).value, { a: 2, b: 3, c: 1 });
  assert.deepEqual(lww(1, 1, 2).value, 2);
  assert.deepEqual(lww(1, 3, 2).value, 3);
});

test('a puzzle with a clock: only its moves count as playing', () => {
  const b = { id: 1, elapsed: 10, values: [0, 0] };
  const idle = { ...b, elapsed: 25 };
  const played = { ...b, elapsed: 40, values: [3, 0] };
  // Left open on one device and played on the other: the moves, without asking.
  assert.deepEqual(timedGame(b, idle, played).value, played);
  assert.deepEqual(timedGame(b, played, idle).value, played);
  // Opening a puzzle can save its fields in another order. That isn't playing.
  assert.deepEqual(timedGame(b, { values: [0, 0], elapsed: 25, id: 1 }, played).value, played);
  // Finished on one device while only open on the other: it stays finished.
  assert.equal(timedGame(b, idle, null).value, null);
  assert.equal(timedGame(b, null, idle).value, null);
  // Only the clocks differ: this device's copy stays, so its page needn't reload.
  assert.deepEqual(timedGame(b, idle, { ...b, elapsed: 90 }).value, idle);
  assert.deepEqual(timedGame(b, played, { ...played, elapsed: 90 }).value, played);
  // Really played on both, or two different puzzles: still ask.
  assert.equal(timedGame(b, played, { ...b, elapsed: 12, values: [0, 5] }).conflict, true);
  assert.equal(timedGame(null, played, { ...idle, id: 2 }).conflict, true);
  assert.deepEqual(timedGame(b, played, null).value, played);
  assert.equal(ruleFor('sudoku.v1', 'current'), timedGame);
  assert.equal(ruleFor('nonogram.v1', 'game.heart-7'), timedGame);
});

test('a game in progress: one side’s changes are taken; both changed means ask', () => {
  const b = { moves: 1 };
  assert.deepEqual(game(b, b, { moves: 2 }).value, { moves: 2 });
  assert.deepEqual(game(b, { moves: 3 }, b).value, { moves: 3 });
  assert.deepEqual(game(b, { moves: 3 }, { moves: 3 }).value, { moves: 3 });
  assert.equal(game(b, { moves: 3 }, { moves: 2 }).conflict, true);
  assert.equal(game(null, { moves: 3 }, { moves: 2 }).conflict, true);
  // Finished on one device, still being played on the other: keep playing.
  assert.deepEqual(game(b, null, { moves: 2 }).value, { moves: 2 });
  assert.deepEqual(game(b, { moves: 3 }, null).value, { moves: 3 });
});

test('Sudoku stats: games on both devices add up, the best time is the best of both', () => {
  const rule = ruleFor('sudoku.v1', 'stats');
  const base = { easy: { started: 2, solved: 1, best: 300, total: 300, clean: 1 } };
  const here = { easy: { started: 4, solved: 2, best: 250, total: 550, clean: 1 } };
  const there = { easy: { started: 3, solved: 2, best: 280, total: 580, clean: 2 }, hard: { started: 1, solved: 0, best: null, total: 0, clean: 0 } };
  assert.deepEqual(rule(base, here, there).value, {
    easy: { started: 5, solved: 3, best: 250, total: 830, clean: 2 },
    hard: { started: 1, solved: 0, best: null, total: 0, clean: 0 },
  });
  // Two devices that were never in step (no base): everything adds up.
  assert.equal(rule(null, here, there).value.easy.started, 7);
});

test('lists and records from both devices are joined', () => {
  assert.deepEqual(joinLists(null, { easy: [1, 2] }, { easy: [2, 5], hard: [0] }).value, { easy: [2, 5, 1], hard: [0] });
  const r = byId('id', 3)(null, [{ id: 'a', at: 5 }, { id: 'b', at: 1 }], [{ id: 'a', at: 2 }, { id: 'c', at: 9 }, { id: 'd', at: 0 }]).value;
  assert.deepEqual(r.map((x) => x.id), ['c', 'a', 'b']);
  assert.equal(r[1].at, 5, 'the newer copy of a record');
  assert.deepEqual(solved(null, { p1: { best: 60 } }, { p1: { best: 50 }, p2: { best: 9 } }).value, { p1: { best: 50 }, p2: { best: 9 } });
  assert.deepEqual(best((w) => w.score)(null, { word: 'cat', score: 5 }, { word: 'quiz', score: 22 }).value, { word: 'quiz', score: 22 });
  assert.equal(either(null, null, true).value, true);
});

test('Backgammon running scores: points on both devices count, whichever order the names are in', () => {
  const base = [{ key: 'ann|ben', names: ['Ann', 'Ben'], wins: [2, 1], at: 1 }];
  const here = [{ key: 'ann|ben', names: ['Ann', 'Ben'], wins: [4, 1], at: 5 }];
  const there = [{ key: 'ann|ben', names: ['Ben', 'Ann'], wins: [3, 2], at: 6 }, { key: 'cy|di', names: ['Cy', 'Di'], wins: [1, 0], at: 2 }];
  const out = pairRecords(base, here, there).value;
  const ab = out.find((x) => x.key === 'ann|ben');
  // Ben 1 → 3 there; Ann 2 → 4 here and 2 there.
  assert.deepEqual({ names: ab.names, wins: ab.wins }, { names: ['Ben', 'Ann'], wins: [3, 4] });
  assert.equal(out.length, 2);
});

test('only listed keys are kept in step', () => {
  assert.ok(ruleFor('nonogram.v1', 'game.heart-7'));
  assert.equal(ruleFor('chess.v1', 'pending'), null, 'results waiting to upload stay on the device');
  assert.equal(ruleFor('chess.v1', 'player'), null);
  assert.equal(ruleFor('hangman.v1', 'probe'), null);
  assert.equal(ruleFor('mystery.v1', 'settings'), null);
  for (const g of Object.keys(GAMES)) assert.match(g, /^[a-z]+\.v\d+$/);
});

test('Hangman lists: added on either device kept, removed on either device stays removed', () => {
  const rule = ruleFor('hangman.v1', 'games');
  const g = (id, t) => ({ id, t });
  const base = [g('a', 1), g('b', 2)];
  // Here: b removed (a quit game), c added. There: d added.
  assert.deepEqual(rule(base, [g('a', 1), g('c', 3)], [g('a', 1), g('b', 2), g('d', 4)]).value.map((x) => x.id), ['a', 'c', 'd']);
  // Scores reset here (null) while the other device played one more game.
  assert.deepEqual(rule(base, null, [...base, g('e', 5)]).value.map((x) => x.id), ['e']);
  // Reset on both: stays empty.
  assert.equal(rule(base, null, null).value, null);
  // Never in step: everything from both.
  assert.deepEqual(rule(null, [g('x', 2)], [g('y', 1)]).value.map((x) => x.id), ['y', 'x']);
  // A player renamed here keeps the new name.
  const players = ruleFor('hangman.v1', 'players');
  assert.deepEqual(players([{ id: 'p', name: 'Al' }], [{ id: 'p', name: 'Alf' }], [{ id: 'p', name: 'Al' }]).value, [{ id: 'p', name: 'Alf' }]);
});

test('Tug of War: each kind of sums keeps the copy practised most recently', () => {
  const rule = ruleFor('tug.v1', 'levels');
  const base = { add: { level: 2, at: 1 } };
  const here = { add: { level: 4, at: 5 }, times: { level: 1, at: 2 } };
  const there = { add: { level: 3, at: 6 }, take: { level: 2, at: 3 } };
  assert.deepEqual(rule(base, here, there).value, { add: { level: 3, at: 6 }, take: { level: 2, at: 3 }, times: { level: 1, at: 2 } });
  assert.equal(ruleFor('tug.v1', 'misses') !== null, true);
});
