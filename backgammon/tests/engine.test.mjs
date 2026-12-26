import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startPosition, legalSteps, legalTurns, maxUsable, canStep, step, pips, contact, winKind,
  newGame, rollOpening, roll, playTurn, offerDouble, takeDouble, dropDouble, resign, diceList,
  BAR, OFF, WHITE, BLACK, posKey,
} from '../js/engine.js';

// Builds a position from { point: count } maps for each side.
function position(white, black) {
  const side = (m) => { const a = new Array(26).fill(0); for (const [k, v] of Object.entries(m)) a[Number(k)] = v; return a; };
  return [side(white), side(black)];
}

// A die sequence for rolls, so tests are repeatable.
const dice = (...values) => { let i = 0; return () => (values[i++ % values.length] - 1) / 6 + 0.01; };

test('the starting position has 15 checkers each and 167 pips', () => {
  const pos = startPosition();
  for (const side of pos) {
    assert.equal(side.reduce((a, b) => a + b, 0), 15);
    assert.equal(pips(side), 167);
  }
  assert.ok(contact(pos));
});

test('an opening 3-1 has the usual 16 ways to play it, including making the 5 point', () => {
  const turns = legalTurns(startPosition(), WHITE, [3, 1]);
  assert.equal(turns.length, 16);
  const made5 = turns.find((t) => t.pos[WHITE][5] === 2 && t.pos[WHITE][8] === 2 && t.pos[WHITE][6] === 4);
  assert.ok(made5, '8/5 6/5 is allowed');
});

test('you cannot land on a point the other side has made', () => {
  const pos = startPosition();
  // White's 24 point checkers with a 5 would land on 19, which is Black's 6 point (5 black checkers).
  assert.equal(canStep(pos, WHITE, 24, 5), false);
  assert.equal(canStep(pos, WHITE, 24, 1), true);
});

test('landing on a single checker hits it to the bar', () => {
  const pos = position({ 13: 1, 6: 14 }, { 18: 1, 6: 14 }); // a black blot on white's 7 point (black's 18)
  const r = step(pos, WHITE, 13, 6);
  assert.equal(r.move.hit, true);
  assert.equal(r.pos[BLACK][BAR], 1);
  assert.equal(r.pos[BLACK][18], 0);
});

test('checkers on the bar must come in before anything else moves', () => {
  const pos = position({ [BAR]: 1, 13: 14 }, { 6: 15 }); // black's 6 point is white's 19
  const steps = legalSteps(pos, WHITE, [6, 2]);
  assert.ok(steps.every((s) => s.from === BAR));
  // A 6 would land on white's 19 = black's 6 point, which is made.
  assert.deepEqual(steps.map((s) => s.die), [2]);
});

test('you must use both dice if you can', () => {
  // White checker on 13 only (plus home). With 6-5, moving 13/7 then 7/2 uses both.
  const pos = position({ 13: 1, 1: 14 }, { 1: 15 });
  assert.equal(maxUsable(pos, WHITE, [6, 5]), 2);
});

test('if only one die can be used, it must be the larger one', () => {
  // Black holds white's 4 point (black's 21). White's last checker outside home is on 12.
  // 5-3: 12/7 then 7/4 is blocked; 12/9 then 9/4 is blocked. Either die alone is fine, so the 5 must be played.
  const pos = position({ 12: 1, 2: 14 }, { 21: 2, 1: 13 });
  assert.equal(maxUsable(pos, WHITE, [5, 3]), 1);
  assert.deepEqual(legalSteps(pos, WHITE, [5, 3]).map((s) => s.die), [5]);
  assert.deepEqual(legalTurns(pos, WHITE, [5, 3]).map((t) => t.steps.map((s) => s.die)), [[5]]);
  // Black also holds white's 7 point (black's 18): now only the 3 can be played, so it must be.
  const pos2 = position({ 12: 1, 2: 14 }, { 21: 2, 18: 2, 1: 11 });
  assert.deepEqual(legalSteps(pos2, WHITE, [5, 3]).map((s) => s.die), [3]);
});

test('with no legal move, nothing can be played', () => {
  // White's checker on 12 with 6-5: 6 and 7 are both blocked.
  const pos = position({ 12: 1, 1: 14 }, { 19: 2, 18: 2, 1: 11 });
  assert.equal(maxUsable(pos, WHITE, [6, 5]), 0);
  assert.deepEqual(legalSteps(pos, WHITE, [6, 5]), []);
  assert.deepEqual(legalTurns(pos, WHITE, [6, 5]), []);
});

test('bearing off needs every checker home, and a bigger die only takes the furthest checker', () => {
  const notHome = position({ 7: 1, 3: 14 }, { 1: 15 });
  assert.equal(canStep(notHome, WHITE, 3, 3), false);
  const home = position({ 5: 1, 3: 14 }, { 1: 15 });
  assert.equal(canStep(home, WHITE, 3, 3), true);
  assert.equal(canStep(home, WHITE, 3, 6), false, 'a checker on 5 is further back');
  assert.equal(canStep(home, WHITE, 5, 6), true);
});

test('doubles are played four times', () => {
  assert.deepEqual(diceList([4, 4]), [4, 4, 4, 4]);
  const turns = legalTurns(startPosition(), WHITE, [4, 4, 4, 4]);
  assert.ok(turns.every((t) => t.steps.length === 4));
});

test('legalTurns and legalSteps agree on what can be played', () => {
  // Every first step of every turn is a legal step, and every legal step starts some turn.
  const positions = [startPosition(), position({ [BAR]: 1, 13: 4, 8: 3, 6: 5, 24: 2 }, { 24: 2, 13: 5, 8: 3, 6: 4, 1: 1 })];
  for (const pos of positions) {
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      const d = diceList([a, b]);
      const firsts = new Set(legalSteps(pos, WHITE, d).map((s) => s.from + ':' + s.die));
      const turns = legalTurns(pos, WHITE, d);
      for (const t of turns) {
        // Replaying the turn one checker at a time with legalSteps must work.
        let cur = pos; let rest = d.slice();
        for (const s of t.steps) {
          assert.ok(legalSteps(cur, WHITE, rest).some((m) => m.from === s.from && m.die === s.die), `${a}-${b}`);
          cur = step(cur, WHITE, s.from, s.die).pos;
          rest.splice(rest.indexOf(s.die), 1);
        }
        assert.equal(legalSteps(cur, WHITE, rest).length, 0);
        assert.equal(posKey(cur), posKey(t.pos));
      }
      // Every first move offered to a player leads to at least one complete turn.
      for (const f of firsts) {
        const [from, die] = f.split(':').map(Number);
        const after = step(pos, WHITE, from, die).pos;
        const rest = d.slice(); rest.splice(rest.indexOf(die), 1);
        const reach = new Set(legalTurns(after, WHITE, rest).map((t) => posKey(t.pos)));
        if (!reach.size) reach.add(posKey(after));
        assert.ok([...reach].some((k) => turns.some((t) => posKey(t.pos) === k)), `${a}-${b} ${f}`);
      }
    }
  }
});

test('single game, gammon and backgammon', () => {
  assert.equal(winKind(position({ 0: 15 }, { 0: 1, 1: 14 }), WHITE), 1);
  assert.equal(winKind(position({ 0: 15 }, { 6: 15 }), WHITE), 2);
  assert.equal(winKind(position({ 0: 15 }, { 6: 14, 20: 1 }), WHITE), 3);
  assert.equal(winKind(position({ 0: 15 }, { 6: 14, [BAR]: 1 }), WHITE), 3);
});

test('a whole game: opening roll, moves checked, turn passes', () => {
  const g = newGame();
  rollOpening(g, dice(3, 3, 5, 2)); // a tie first, then 5 for white and 2 for black
  assert.equal(g.turn, WHITE);
  assert.deepEqual(g.dice, [5, 2]);
  assert.equal(g.log[0].ties.length, 1);
  assert.throws(() => playTurn(g, [{ from: 13, die: 5 }]), /still move/);
  assert.throws(() => playTurn(g, [{ from: 24, die: 5 }, { from: 13, die: 2 }]), /not allowed/);
  playTurn(g, [{ from: 13, die: 5 }, { from: 13, die: 2 }]);
  assert.equal(g.turn, BLACK);
  assert.equal(g.phase, 'roll');
  assert.equal(g.pos[WHITE][8], 4);
  assert.equal(g.pos[WHITE][11], 1);
});

test('a roll with no legal move passes the turn', () => {
  const g = newGame();
  g.phase = 'roll'; g.turn = WHITE;
  // White on the bar against a closed board (black holds its 1-6 = white's 19-24).
  g.pos = position({ [BAR]: 1, 6: 14 }, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 5 });
  const r = roll(g, dice(4, 2));
  assert.equal(r.blocked, true);
  assert.equal(g.turn, BLACK);
  assert.equal(g.phase, 'roll');
});

test('the doubling cube: offer, take, and who may double next', () => {
  const g = newGame({ cube: true });
  g.phase = 'roll'; g.turn = WHITE;
  offerDouble(g);
  assert.equal(g.phase, 'doubled');
  takeDouble(g);
  assert.deepEqual([g.cube.value, g.cube.owner, g.phase, g.turn], [2, BLACK, 'roll', WHITE]);
  assert.throws(() => offerDouble(g), /cannot double/); // white no longer owns the cube
  g.turn = BLACK;
  offerDouble(g);
  dropDouble(g);
  assert.deepEqual([g.phase, g.winner, g.points, g.kind], ['over', BLACK, 2, 'drop']);
});

test('the cube cannot be used when it is turned off', () => {
  const g = newGame();
  g.phase = 'roll';
  assert.throws(() => offerDouble(g));
});

test('winning scores the cube times the kind of win', () => {
  const g = newGame({ cube: true });
  g.cube.value = 2;
  g.phase = 'move'; g.turn = WHITE; g.dice = [6, 5];
  g.pos = position({ 1: 2 }, { 6: 15 });
  g.pos[WHITE][OFF] = 13;
  playTurn(g, [{ from: 1, die: 6 }, { from: 1, die: 5 }]);
  assert.deepEqual([g.phase, g.winner, g.kind, g.points], ['over', WHITE, 2, 4]);
});

test('resigning gives the other side a single game at the cube value', () => {
  const g = newGame();
  rollOpening(g, dice(6, 1));
  resign(g, WHITE);
  assert.deepEqual([g.winner, g.points, g.kind], [BLACK, 1, 'resign']);
});

test('bearing off your last checker with one of two dice must use the larger die', () => {
  const pos = position({ 0: 14, 1: 1 }, { 6: 15 });
  assert.deepEqual(legalSteps(pos, WHITE, [2, 3]).map((s) => s.die), [3]);
  assert.deepEqual(legalTurns(pos, WHITE, [2, 3]).map((t) => t.steps.map((s) => s.die)), [[3]]);
});
