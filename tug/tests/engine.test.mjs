import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';

const SEVENS = { kinds: ['mul'], tables: [7], size: 10 };
const SMALL = { kinds: ['add', 'sub'], tables: [2], size: 10 };
const duo = (over = {}) => ({ ...E.createGame({ solo: false, players: [{ setup: SEVENS }, { setup: SMALL }] }), ...over });
const solo = () => E.createGame({ solo: true, players: [{ setup: SEVENS }] });

test('every setup only asks sums it chose, with whole answers from 0 up', () => {
  for (const kind of E.KINDS.map((k) => k.id)) {
    for (const size of E.SIZES) {
      for (const tables of [[7], [3, 12]]) {
        const setup = { kinds: [kind], tables, size };
        let g = E.createGame({ solo: false, players: [{ setup }, { setup }] });
        for (let i = 0; i < 300; i++) {
          g = E.nextSum(g);
          const { sum } = g;
          assert.ok(E.fits(sum, setup), sum.text);
          assert.ok(Number.isInteger(sum.answer) && sum.answer >= 0, sum.text);
          const [x, op, y] = sum.text.split(' ');
          const real = { '+': +x + +y, '−': x - y, '×': x * y, '÷': x / y }[op];
          assert.equal(sum.answer, real, sum.text);
          const hard = E.hardness(sum, setup);
          assert.ok(hard >= 0 && hard <= 1, `${sum.text} ${hard}`);
          assert.equal(!!sum.pick, size === 10 && (kind === 'add' || kind === 'sub'));
          if (sum.pick) assert.ok(sum.choices.length === 3 && sum.choices.includes(sum.answer));
        }
      }
    }
  }
});

test('the same sum does not come straight back', () => {
  let g = duo();
  for (let i = 0; i < 500; i++) {
    const last = g.recent.slice(0, 2);
    g = E.nextSum({ ...g, who: 0 });
    assert.ok(!last.includes(g.sum.text), g.sum.text);
  }
});

test('right first time is a full pull, and the third in a row is a double', () => {
  let g = duo();
  const units = [];
  for (let i = 0; i < 4; i++) {
    g = E.nextSum({ ...g, who: 0, pos: 0 });
    const r = E.answer(g, g.sum.answer);
    assert.equal(r.result, 'right');
    assert.equal(r.game.pos, -r.units, 'player 0 pulls down');
    units.push(r.units);
    g = r.game;
  }
  assert.deepEqual(units, [2, 2, 4, 2]);
});

test('wrong once: another go, for half a pull. Wrong twice: nothing', () => {
  let g = E.nextSum(duo({ who: 1, runs: [0, 2] }));
  let r = E.answer(g, 99);
  assert.equal(r.result, 'again');
  assert.equal(r.game.runs[1], 0, 'the run is over');
  assert.equal(r.game.players[1].practise.text, g.sum.text);
  const right = E.answer(r.game, g.sum.answer);
  assert.deepEqual([right.result, right.units, right.game.pos], ['right', 1, 1]);
  r = E.answer(r.game, 98);
  assert.deepEqual([r.result, r.game.pos, r.game.players[1].turns, r.game.players[1].right], ['miss', 0, 1, 0]);
});

test('sums get harder after right answers and easier after wrong ones', () => {
  const g = E.nextSum(duo());
  assert.ok(E.answer(g, g.sum.answer).game.players[0].level > g.players[0].level);
  assert.ok(E.answer(g, 1).game.players[0].level < g.players[0].level);
  const mean = (level) => {
    const setup = { kinds: ['add'], tables: [2], size: 100 };
    let game = E.createGame({ solo: false, players: [{ setup, level }, { setup }] });
    let total = 0;
    for (let i = 0; i < 400; i++) { game = E.nextSum(game); total += E.hardness(game.sum, setup); }
    return total / 400;
  };
  assert.ok(mean(0.8) > mean(0.2) + 0.3);
});

test('a missed sum comes back two turns later, and is remembered for next time', () => {
  // A fixed first sum: a random one could be the very sum that rng 0.9 gives
  // below, which would make "not the very next turn" fail by chance.
  let g = E.nextSum(duo(), () => 0.1);
  const { text } = g.sum;
  g = E.answer(g, 1).game;
  assert.equal(E.sumOf(g.players[0].misses[0]).text, text);
  g = E.endTurn(E.answer(g, 1).game); // Theo
  g = E.endTurn(g); // Maya
  g = E.nextSum(g, () => 0.9);
  assert.notEqual(g.sum.text, text, 'not the very next turn');
  g = E.endTurn(E.endTurn(g));
  g = E.nextSum(g);
  assert.equal(g.sum.text, text);
  // Right this time, but it stays on the list until a later game.
  assert.equal(E.answer(g, g.sum.answer).game.players[0].misses.length, 1);
  const later = E.createGame({ solo: false, players: [{ setup: SEVENS, misses: g.players[0].misses }, { setup: SMALL }] });
  const back = E.nextSum(later, () => 0.1);
  assert.equal(back.sum.text, text);
  assert.equal(E.answer(back, back.sum.answer).game.players[0].misses.length, 0);
});

test('a saved mistake is only used if it is one of the sums chosen', () => {
  let g = E.createGame({ solo: false, players: [{ setup: SEVENS, misses: [{ kind: 'mul', a: 8, b: 3 }, { kind: 'add', a: 2, b: 2 }] }, { setup: SMALL }] });
  for (let i = 0; i < 100; i++) { g = E.nextSum(g); assert.match(g.sum.text, /^7 ×/); }
});

test('winning: at the flag, or ahead after 8 turns each', () => {
  assert.equal(E.endTurn(duo({ pos: -6, taken: 4 })).winner, 0);
  assert.equal(E.endTurn(duo({ pos: 6, taken: 5, who: 1 })).winner, 1);
  assert.equal(E.endTurn(duo({ pos: 2, taken: 14 })).winner, null, 'player 1 still has a turn');
  assert.equal(E.endTurn(duo({ pos: 2, taken: 15, who: 1 })).winner, 1);
  const level = E.endTurn(duo({ pos: 0, taken: 15, who: 1 }));
  assert.deepEqual([level.winner, level.who, E.round(level)], [null, 0, 9], 'level: play on');
});

test('the computer takes turns, and is a bit less accurate than the child', () => {
  let g = E.endTurn(E.nextSum(solo()));
  assert.ok(E.isBuddy(g));
  g = E.nextSum(g);
  assert.match(g.sum.text, /^7 ×/, 'the same kind of sums');
  assert.deepEqual([E.buddyAnswer(g, () => 0).result, E.buddyAnswer(g, () => 0).game.pos], ['right', 2]);
  assert.deepEqual([E.buddyAnswer(g, () => 0.99).result, E.buddyAnswer(g, () => 0.99).game.pos], ['miss', 0]);
  for (const form of [0.4, 0.6, 0.8, 1]) assert.ok(E.buddyChance(form) < form);
});

test('hints add up', () => {
  assert.deepEqual(E.clue(E.sumOf({ kind: 'mul', a: 7, b: 6 })), ['Nearly! Try:', '5 × 6 = 30', '2 × 6 = 12', 'Add them up.']);
  assert.deepEqual(E.clue(E.sumOf({ kind: 'sub', a: 63, b: 27 })), ['Nearly! Do it in two steps:', '63 − 20 = 43', 'then 43 − 7']);
  const count = (s, c) => E.picture(s).flat().filter((x) => !c || x === c).length;
  assert.equal(count({ kind: 'mul', a: 7, b: 6 }), 42);
  assert.equal(count({ kind: 'add', a: 9, b: 8 }), 17);
  assert.equal(count({ kind: 'sub', a: 8, b: 3 }, 'a'), 5);
  assert.equal(E.picture({ kind: 'div', a: 7, b: 6 }).length, 6, 'one row for each 7');
  assert.deepEqual(E.picture({ kind: 'add', a: 40, b: 27 }), []);
});

test('setups: cleaned, named and described', () => {
  assert.deepEqual(E.cleanSetup(null), E.DEFAULT_SETUP);
  assert.deepEqual(E.cleanSetup({ kinds: ['mul', 'x'], tables: [12, 3, 99], size: 7 }), { kinds: ['mul'], tables: [3, 12], size: 10 });
  assert.equal(E.setupKey(SEVENS), 'mul|7|');
  assert.equal(E.setupText(SEVENS), '7 times table');
  assert.equal(E.setupText(SMALL), 'Adding and taking away up to 10');
  assert.equal(E.setupText({ kinds: ['mul', 'div'], tables: [3, 4, 8], size: 10 }), '3, 4 and 8 times tables, sharing by 3, 4 and 8');
  assert.equal(E.setupText({ kinds: ['mul'], tables: [2, 3, 4, 5], size: 10 }), 'Lots of times tables');
});
