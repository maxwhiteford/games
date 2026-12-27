import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseTurn, strengthFromRating, winChance, shouldTake, BEST, evaluate, journeys } from '../js/ai.js';
import { startPosition, newGame, rollOpening, roll, playTurn, diceList, legalTurns, WHITE, BLACK, BAR, posKey } from '../js/engine.js';

function position(white, black) {
  const side = (m) => { const a = new Array(26).fill(0); for (const [k, v] of Object.entries(m)) a[Number(k)] = v; return a; };
  return [side(white), side(black)];
}

test('the best level makes the 5 point with an opening 3-1', () => {
  const t = chooseTurn(startPosition(), WHITE, [3, 1], BEST);
  assert.equal(t.pos[WHITE][5], 2);
});

test('the best level makes the bar point with an opening 6-1', () => {
  const t = chooseTurn(startPosition(), WHITE, [6, 1], BEST);
  assert.equal(t.pos[WHITE][7], 2);
});

test('it hits a blot when that is clearly right', () => {
  // A black blot on white's 5 point; white can hit it with a 3 from 8 and cover with the 1 from 6.
  const pos = startPosition();
  pos[BLACK][24] = 1; pos[BLACK][20] = 1; // black has split to white's 5 point (black's 20)
  const t = chooseTurn(pos, WHITE, [3, 1], BEST);
  assert.equal(t.pos[BLACK][BAR], 1);
});

test('levels go up with rating', () => {
  const levels = [400, 800, 1000, 1300, 1600, 2000].map((r) => strengthFromRating(r).level);
  assert.deepEqual(levels, [1, 2, 3, 4, 5, 6]);
});

test('race chances: far ahead is a likely win, far behind should drop a double', () => {
  const ahead = position({ 1: 15 }, { 6: 15 });
  assert.ok(winChance(ahead, WHITE) > 0.9);
  assert.equal(shouldTake(ahead, WHITE, BEST), false);
  const even = position({ 6: 10, 5: 5 }, { 6: 10, 5: 5 });
  assert.ok(winChance(even, WHITE) > 0.5 && winChance(even, WHITE) < 0.75);
});

test('every level always plays a legal turn, through whole games', () => {
  for (const rating of [500, 1000, 1800]) {
    const g = newGame();
    rollOpening(g);
    const s = strengthFromRating(rating);
    // Two weak players can take a while: at 500, games of 800+ steps happen.
    for (let n = 0; n < 5000 && g.phase !== 'over'; n++) {
      if (g.phase === 'roll') { roll(g); continue; }
      const t = chooseTurn(g.pos, g.turn, diceList(g.dice), s);
      const legal = new Set(legalTurns(g.pos, g.turn, diceList(g.dice)).map((x) => posKey(x.pos)));
      assert.ok(legal.has(posKey(t.pos)));
      playTurn(g, t.steps);
    }
    assert.equal(g.phase, 'over', `game at rating ${rating} finished`);
  }
});

test('the best level beats a random player nearly every time', () => {
  let wins = 0;
  const games = 20;
  for (let i = 0; i < games; i++) {
    const g = newGame();
    rollOpening(g);
    while (g.phase !== 'over') {
      if (g.phase === 'roll') { roll(g); continue; }
      const turns = legalTurns(g.pos, g.turn, diceList(g.dice));
      const t = g.turn === WHITE ? chooseTurn(g.pos, WHITE, diceList(g.dice), { ...BEST, plies: 1 }) : turns[Math.floor(Math.random() * turns.length)];
      playTurn(g, t.steps);
    }
    if (g.winner === WHITE) wins++;
  }
  assert.ok(wins >= 17, `won ${wins} of ${games}`);
  void evaluate;
});

test('stronger levels play the usual opening moves; weaker ones may not', () => {
  for (const [dice, want] of [[[6, 5], '24/13'], [[4, 2], '6/4 8/4'], [[5, 2], '13/11 13/8']]) {
    const t = chooseTurn(startPosition(), WHITE, dice, strengthFromRating(1300));
    const got = journeys(t.steps);
    assert.equal(got, want, String(dice));
  }
});
