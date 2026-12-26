import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIZE, CELLS, newGame, play, exchange, pass, parseWords, evaluate } from '../js/engine.js';
import { buildTrie, hasWord, findPlays, choose, vocabulary } from '../js/ai.js';

const WORDS = parseWords(readFileSync(new URL('../words.txt', import.meta.url), 'utf8'));
const isWord = (w) => WORDS.has(w);
const ALL = buildTrie(vocabulary(WORDS, 3));
const EASY = buildTrie(vocabulary(WORDS, 1));

test('the letter tree holds exactly the word list', () => {
  for (const w of ['cat', 'colour', 'zygote', 'qi']) assert.ok(hasWord(ALL, w), w);
  for (const w of ['ca', 'catx', 'colou']) assert.ok(!hasWord(ALL, w), w);
  assert.ok(!hasWord(EASY, 'zygote') || WORDS.get('zygote') === 1);
});

test('first play: finds words through the star, and the best is legal', () => {
  const board = new Array(CELLS).fill(null);
  const plays = findPlays(board, ['c', 'a', 't', 's', 'e', 'r', 'n'], ALL);
  assert.ok(plays.length > 50);
  for (const p of plays.slice(0, 200)) {
    const r = evaluate(board, p.placements, isWord);
    assert.equal(r.error, undefined);
    assert.deepEqual(r.invalid, []);
    assert.equal(r.score, p.score);
  }
  assert.ok(plays.some((p) => p.placements.length === 7), 'finds a seven-letter word');
});

test('blanks can stand for any letter', () => {
  const board = new Array(CELLS).fill(null);
  const plays = findPlays(board, ['q', '?', 'i', 'z', 'x', 'x', 'x'], ALL);
  assert.ok(plays.some((p) => p.placements.some((t) => t.b)));
});

test('every level plays whole games without breaking a rule', () => {
  for (const level of [1, 2, 3]) {
    const trie = buildTrie(vocabulary(WORDS, level));
    const g = newGame(['A', 'B']);
    let turns = 0;
    while (g.phase === 'play' && turns < 120) {
      const m = choose(g.board, g.racks[g.turn], g.bag.length, trie, level);
      if (m.type === 'play') play(g, m.placements, isWord);
      else if (m.type === 'swap') exchange(g, m.letters);
      else pass(g);
      turns++;
    }
    assert.equal(g.phase, 'over', `level ${level} finished`);
    assert.ok(Math.max(...g.scores) > 100, `level ${level} scored ${g.scores}`);
  }
});

test('Hard beats Easy most of the time', () => {
  const tries = { 1: EASY, 3: ALL };
  let hardWins = 0;
  const games = 6;
  for (let i = 0; i < games; i++) {
    const g = newGame(['easy', 'hard']);
    const level = [1, 3];
    while (g.phase === 'play') {
      const lv = level[g.turn];
      const m = choose(g.board, g.racks[g.turn], g.bag.length, tries[lv], lv);
      if (m.type === 'play') play(g, m.placements, isWord); else if (m.type === 'swap') exchange(g, m.letters); else pass(g);
    }
    if (g.scores[1] > g.scores[0]) hardWins++;
  }
  assert.ok(hardWins >= 5, `hard won ${hardWins} of ${games}`);
});
