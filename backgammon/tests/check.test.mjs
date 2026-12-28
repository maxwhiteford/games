// The server's check of finished games against the computer (server/check.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { chooseTurn, strengthFromRating, shouldDouble, shouldTake } from '../js/ai.js';
import { checkGame } from '../server/check.js';

let n = 11;
const rand = () => (n = (n * 16807) % 2147483647) / 2147483647; // the same games every time

function play(cube, rating = 800) {
  const s = strengthFromRating(rating);
  const g = E.newGame({ cube });
  E.rollOpening(g, rand);
  while (g.phase !== 'over') {
    if (g.phase === 'move') E.playTurn(g, chooseTurn(g.pos, g.turn, E.diceList(g.dice), s, rand).steps);
    else if (g.phase === 'doubled') { if (shouldTake(g.pos, g.turn, s, rand)) E.takeDouble(g); else E.dropDouble(g); }
    else if (E.canDouble(g) && shouldDouble(g.pos, g.turn, s, rand)) E.offerDouble(g);
    else E.roll(g, rand);
  }
  return g;
}
const sent = (g) => JSON.parse(JSON.stringify(g.log)); // as it arrives

test('games played to the end pass, with the same winner and points', () => {
  const kinds = new Set(), types = new Set();
  let blocked = 0;
  for (let i = 0; i < 60; i++) {
    const g = play(i % 2 === 1);
    const got = checkGame({ log: sent(g), cube: i % 2 === 1, side: 0 });
    assert.ok(got, `game ${i}`);
    assert.deepEqual([got.winner, got.kind, got.points, got.pos], [g.winner, g.kind, g.points, g.pos]);
    kinds.add(g.kind);
    for (const e of g.log) { types.add(e.type); if (e.type === 'move' && !e.steps.length) blocked++; }
  }
  assert.ok(kinds.has(1) && kinds.has(2) && types.has('take') && kinds.has('drop') && blocked, 'all sorts of games');
});

test('the player can resign at any time, but the computer never does', () => {
  const g = E.newGame();
  assert.equal(checkGame({ log: sent(E.resign(E.newGame(), 0)), side: 0 }).winner, 1);
  E.rollOpening(g, rand);
  assert.equal(checkGame({ log: sent(E.resign(structuredClone(g), 0)), side: 0 }).winner, 1);
  assert.equal(checkGame({ log: sent(E.resign(structuredClone(g), 1)), side: 0 }), null);
});

test('games that couldn’t have been played are refused', () => {
  const real = sent(play(false));
  const refused = (log, cube = false) => assert.equal(checkGame({ log, cube, side: 0 }), null);
  const change = (fn) => { const log = structuredClone(real); fn(log); return log; };
  assert.ok(checkGame({ log: real, cube: false, side: 0 }));
  for (const log of [undefined, null, 'x', {}, [], [null], [{ type: 'win' }], Array(6000).fill(real[0])]) refused(log);
  refused(real.slice(0, -1)); // not finished
  refused([...real, real.at(-1)]); // more after the end
  refused(change((l) => { l[0].black = l[0].white; }));
  refused(change((l) => { l[0].white = 9; }));
  refused(change((l) => { l.find((e) => e.type === 'roll').dice = [6.5, 1]; }));
  refused(change((l) => { l.find((e) => e.type === 'move').steps = []; }));
  refused(change((l) => { l.find((e) => e.type === 'move').steps = [{ from: 1, die: 1 }]; }));
  refused([real[0], real[1], { type: 'double' }, { type: 'drop' }]); // no cube in this game
});
