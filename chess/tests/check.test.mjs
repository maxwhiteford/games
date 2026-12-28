// The server's check of finished games against the computer (server/check.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../js/vendor/chess.js';
import { checkGame } from '../server/check.js';

const FOOLS_MATE = '1. f3 e5 2. g4 Qh4# 0-1';

test('games played to any ending pass, with the result the board shows', () => {
  const seen = new Set();
  let n = 7;
  const rand = () => (n = (n * 16807) % 2147483647) / 2147483647; // the same games every time
  for (let i = 0; i < 25; i++) {
    let chess = new Chess();
    while (!chess.isGameOver()) {
      const moves = chess.moves();
      chess.move(moves[Math.floor(rand() * moves.length)]);
      // Now and then, as when a game is left and resumed.
      if (rand() < 0.02) { const pgn = chess.pgn(); chess = new Chess(); chess.loadPgn(pgn); }
    }
    const result = chess.isCheckmate() ? (chess.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
    seen.add(result);
    assert.deepEqual(checkGame({ pgn: chess.pgn(), side: 'w', result }), { result, ply: chess.history().length });
  }
  assert.ok(seen.has('1/2-1/2') && seen.size > 1, 'draws and wins');
});

test('the result comes from the moves, whatever was claimed', () => {
  assert.deepEqual(checkGame({ pgn: FOOLS_MATE, side: 'w', result: '1-0' }), { result: '0-1', ply: 4 });
});

test('an unfinished game can only be one the player resigned', () => {
  for (const pgn of [new Chess().pgn(), '', '1. e4 e5']) {
    assert.equal(checkGame({ pgn, side: 'w', result: '0-1' })?.result, '0-1');
    assert.equal(checkGame({ pgn, side: 'b', result: '1-0' })?.result, '1-0');
    for (const result of ['1-0', '1/2-1/2', undefined]) assert.equal(checkGame({ pgn, side: 'w', result }), null);
    assert.equal(checkGame({ pgn, side: 'b', result: '0-1' }), null);
  }
});

test('games that couldn’t have been played are refused', () => {
  const refused = (pgn, side = 'w') => assert.equal(checkGame({ pgn, side, result: '1-0' }), null, String(pgn).slice(0, 60));
  refused(undefined);
  refused('1. e5');
  refused('1. Qh7# 1-0');
  refused('not a game');
  refused('1. e4 -- 2. Bc4 -- 3. Qh5 -- 4. Qxf7#'); // the computer passing
  for (const tags of ['[SetUp "1"]\n[FEN', '[fen']) refused(`${tags} "7k/8/6KQ/8/8/8/8/8 w - - 0 1"]\n\n1. Qg7# 1-0`);
  refused(`{${'x'.repeat(50000)}} ${FOOLS_MATE}`);
  assert.equal(checkGame({ pgn: FOOLS_MATE, side: 'x', result: '0-1' }), null);
});
