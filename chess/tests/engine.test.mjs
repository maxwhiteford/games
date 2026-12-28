// The computer player (js/shared/engine.js). It uses chess.js's internals, so
// this also checks they still work the way it needs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../js/vendor/chess.js';
import { chooseMove } from '../js/shared/engine.js';

const START = new Chess().fen();
const BUSY = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';

test('it takes a free queen, and sees when one is guarded', () => {
  assert.equal(chooseMove(Chess, '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', 1), 'Rxd5');
  // The pawn is guarded: taking it loses the queen.
  for (let i = 0; i < 10; i++) assert.notEqual(chooseMove(Chess, '4k3/2p5/3p4/8/8/8/3Q4/4K3 w - - 0 1', 2), 'Qxd6');
});

test('it finds checkmate, as either side, and the quickest one', () => {
  assert.equal(chooseMove(Chess, '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 3), 'Ra8#');
  assert.equal(chooseMove(Chess, 'r3k3/8/8/8/8/8/5PPP/6K1 b - - 0 1', 4), 'Ra1#');
});

test('it gets out of check, promotes, and has no move when the game is over', () => {
  assert.equal(chooseMove(Chess, '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 2), 'a8=Q+');
  const g = new Chess('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1');
  g.move(chooseMove(Chess, g.fen(), 3));
  assert.equal(g.get('e2')?.type, 'k');
  assert.equal(chooseMove(Chess, '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 3), null); // stalemate
});

test('it only plays legal moves, whole games through', () => {
  for (let n = 0; n < 6; n++) {
    const g = new Chess();
    for (let i = 0; i < 80 && !g.isGameOver(); i++) g.move(chooseMove(Chess, g.fen(), 1 + (i % 2), 0.2));
    assert.ok(g.history().length > 5);
  }
});

test('looking ahead leaves chess.js’s board as it was', () => {
  const g = new Chess(BUSY);
  const [fen, hash, moves] = [g.fen(), g.hash(), g.moves()];
  for (const m of g._moves({ legal: false })) { g._makeMove(m); g._isKingAttacked('w'); g._undoMove(); }
  assert.deepEqual([g.fen(), g.hash(), g.moves()], [fen, hash, moves]);
  // And its own list of moves lines up with the names.
  assert.equal(g._moves().length, moves.length);
});

test('when time runs out it plays the best found so far', () => {
  let t = 0;
  const now = () => (t += 50); // each look at the clock is 50 ms later
  const move = chooseMove(Chess, BUSY, 30, 0, { timeLimit: 1000, now });
  assert.ok(new Chess(BUSY).moves().includes(move));
  assert.ok(t < 1200, `stopped at ${t}`);
});

test('the highest level answers quickly', () => {
  for (const fen of [START, BUSY]) {
    const from = performance.now();
    chooseMove(Chess, fen, 5);
    assert.ok(performance.now() - from < 4000);
  }
});
