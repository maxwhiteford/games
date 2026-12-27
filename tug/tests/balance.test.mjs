// Plays thousands of games with made-up children, to check that the computer
// is beatable but not a pushover, and that friends who are equally good at
// their own sums are evenly matched. If a rule changes, these say what it did.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';

// The same "random" numbers every run, so a pass is always a pass.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// `skill`: a child is likelier to know sums that are easier than their skill.
function winRate({ solo, setups, skills, games = 1500 }) {
  const rng = seeded(7);
  let wins = 0;
  let turns = 0;
  for (let n = 0; n < games; n++) {
    let g = E.createGame({ solo, players: setups.map((setup) => ({ setup })) });
    while (g.winner === null) {
      g = E.nextSum(g, rng);
      if (E.isBuddy(g)) g = E.buddyAnswer(g, rng).game;
      else {
        const knows = 1 / (1 + Math.exp(-(1.4 + 5 * (skills[g.who] - E.hardness(g.sum, g.players[g.who].setup)))));
        let r = E.answer(g, rng() < knows ? g.sum.answer : -1);
        if (r.result === 'again') r = E.answer(r.game, rng() < 0.7 ? g.sum.answer : -2);
        g = r.game;
      }
      g = E.endTurn(g);
    }
    if (g.winner === 0) wins++;
    turns += g.taken;
  }
  return { rate: wins / games, turns: turns / games };
}

const SEVENS = { kinds: ['mul'], tables: [7], size: 10 };
const MIXED = { kinds: ['mul', 'div'], tables: [3, 4, 6, 7], size: 10 };
const BIG = { kinds: ['add', 'sub'], tables: [2], size: 100 };
const SMALL = { kinds: ['add'], tables: [2], size: 10 };

test('a child beats the computer most of the time, but not every time', () => {
  for (const setup of [SEVENS, MIXED, BIG, SMALL]) {
    for (const skill of [-0.1, 0.2, 0.5, 0.8]) { // finding it hard … finding it easy
      const { rate, turns } = winRate({ solo: true, setups: [setup], skills: [skill] });
      assert.ok(rate > 0.62 && rate < 0.9, `${E.setupText(setup)}, skill ${skill}: won ${rate.toFixed(2)}`);
      assert.ok(turns > 8 && turns < 18, `${turns.toFixed(1)} turns`);
    }
  }
  // Someone who knows them all still loses now and then.
  const { rate } = winRate({ solo: true, setups: [MIXED], skills: [1.2] });
  assert.ok(rate > 0.75 && rate < 0.97, `expert won ${rate.toFixed(2)}`);
});

test('friends equally good at different sums are evenly matched', () => {
  for (const skill of [0.2, 0.5]) {
    const { rate } = winRate({ solo: false, setups: [SEVENS, SMALL], skills: [skill, skill] });
    assert.ok(rate > 0.38 && rate < 0.62, `skill ${skill}: first player won ${rate.toFixed(2)}`);
  }
});
