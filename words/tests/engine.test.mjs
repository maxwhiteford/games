import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SIZE, CENTRE, CELLS, TILES, BONUS, newGame, evaluate, play, exchange, pass, resign, viewFor, parseWords, value,
} from '../js/engine.js';

const WORDS = parseWords(readFileSync(new URL('../words.txt', import.meta.url), 'utf8'));
const isWord = (w) => WORDS.has(w);
const at = (r, c) => r * SIZE + c;
// Places a word across (or down) starting at r, c.
const lay = (word, r, c, down = false) => [...word].map((l, k) => ({ i: down ? at(r + k, c) : at(r, c + k), l, b: false }));
const empty = () => new Array(CELLS).fill(null);
const put = (board, placements) => { for (const p of placements) board[p.i] = { l: p.l, b: p.b }; return board; };

test('the word list has common words, British spellings, and leaves out abbreviations', () => {
  assert.ok(WORDS.size > 100000);
  for (const w of ['cat', 'colour', 'quiz', 'jazz', 'qi', 'za'.replace('za', 'xi')]) assert.ok(isWord(w), w);
  for (const w of ['kb', 'ls', 'mph', 'xyz']) assert.ok(!isWord(w), w);
  assert.equal(WORDS.get('cat'), 1);
});

test('80 letters and 2 blanks; the board is symmetric with the star in the middle', () => {
  assert.equal(Object.values(TILES).reduce((a, [n]) => a + n, 0), 82);
  assert.equal(TILES['?'][0], 2);
  assert.equal(BONUS[CENTRE], '2W');
  for (let i = 0; i < CELLS; i++) assert.equal(BONUS[i], BONUS[CELLS - 1 - i]);
});

test('the first word must cover the star and have two letters', () => {
  assert.match(evaluate(empty(), lay('cat', 0, 0), isWord).error, /star/);
  assert.match(evaluate(empty(), [{ i: CENTRE, l: 'a', b: false }], isWord).error, /two letters/);
  const r = evaluate(empty(), lay('cat', 6, 5), isWord);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.words.map((w) => w.word), ['cat']);
  assert.equal(r.score, (3 + 1 + 1) * 2); // c3 a1 t1, the star doubles the word
});

test('tiles must be in one line with no gaps, and join the words already there', () => {
  const board = put(empty(), lay('cat', 6, 5));
  assert.match(evaluate(board, [{ i: at(0, 0), l: 'a', b: false }, { i: at(1, 1), l: 'b', b: false }], isWord).error, /one row or one column/);
  assert.match(evaluate(board, [{ i: at(8, 6), l: 'a', b: false }, { i: at(10, 6), l: 't', b: false }], isWord).error, /no gaps/);
  assert.match(evaluate(board, lay('dog', 0, 0), isWord).error, /join/);
});

test('a play counts every word it makes, with bonus squares only under new tiles', () => {
  const board = put(empty(), lay('cat', 6, 5)); // c(6,5) a(6,6) t(6,7)
  // "at" down from a? No: play "art" down through the a: r at (7,6), t at (8,6).
  const r = evaluate(board, [{ i: at(7, 6), l: 'r', b: false }, { i: at(8, 6), l: 't', b: false }], isWord);
  assert.deepEqual(r.words.map((w) => w.word), ['art']);
  assert.equal(r.score, 1 + 1 + 1, 'the star under the a was used up by the first word');
  // Adding s after cat makes "cats" and, down, "s?" words only if they exist.
  const s = evaluate(board, [{ i: at(6, 8), l: 's', b: false }], isWord);
  assert.deepEqual(s.words.map((w) => w.word), ['cats']);
});

test('words that are not in the list are reported, and blanks score nothing', () => {
  const board = put(empty(), lay('cat', 6, 5));
  const r = evaluate(board, [{ i: at(7, 5), l: 'x', b: false }, { i: at(8, 5), l: 'q', b: false }], isWord);
  assert.deepEqual(r.invalid, ['cxq']);
  const blank = evaluate(empty(), [{ i: at(6, 6), l: 'z', b: true }, { i: at(6, 7), l: 'o', b: false }], isWord);
  assert.equal(blank.score, (0 + 1) * 2);
});

test('using all seven tiles earns 40 more', () => {
  const r = evaluate(empty(), lay('notices', 6, 3), isWord);
  assert.equal(r.bonus, 40);
  assert.ok(r.score > 40);
});

test('a whole turn: tiles leave the rack, the score is added, the rack refills', () => {
  const g = newGame(['Ann', 'Ben'], () => 0.5);
  g.racks[0] = ['c', 'a', 't', 'e', 'e', 'e', 'e'];
  const bag = g.bag.length;
  play(g, lay('cat', 6, 5), isWord);
  assert.equal(g.scores[0], 10);
  assert.equal(g.racks[0].length, 7);
  assert.equal(g.bag.length, bag - 3);
  assert.equal(g.turn, 1);
  assert.throws(() => play(g, lay('dog', 6, 8), isWord), /rack/);
});

test('a word not in the list is refused and nothing changes', () => {
  const g = newGame(['Ann', 'Ben']);
  g.racks[0] = ['x', 'q', 'z', 'a', 'a', 'a', 'a'];
  assert.throws(() => play(g, lay('xqz', 6, 5), isWord), /XQZ is not in the word list/);
  assert.equal(g.turn, 0);
  assert.ok(g.board.every((c) => !c));
});

test('swapping needs 7 tiles in the bag; passing ends the game after two rounds', () => {
  const g = newGame(['Ann', 'Ben']);
  const before = g.racks[0].slice();
  exchange(g, before.slice(0, 3));
  assert.equal(g.racks[0].length, 7);
  assert.equal(g.turn, 1);
  g.bag.length = 3;
  assert.throws(() => exchange(g, [g.racks[1][0]]), /at least 7/);
  pass(g); pass(g); pass(g);
  assert.equal(g.phase, 'over', 'four turns in a row with no score');
  assert.equal(g.final.length, 2);
});

test('going out: the player gains what the others have left', () => {
  const g = newGame(['Ann', 'Ben']);
  g.bag.length = 0;
  g.racks[0] = ['c', 'a', 't'];
  g.racks[1] = ['q', 'z'];
  play(g, lay('cat', 6, 5), isWord);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.final, [19, -19]);
  assert.deepEqual(g.winners, [0]);
});

test('resigning a two-player game gives it to the other player', () => {
  const g = newGame(['Ann', 'Ben']);
  resign(g, 0);
  assert.deepEqual(g.winners, [1]);
});

test('a player only sees their own rack', () => {
  const g = newGame(['Ann', 'Ben']);
  const v = viewFor(g, 1);
  assert.equal(v.racks[0], 7);
  assert.deepEqual(v.racks[1], g.racks[1]);
  assert.equal(v.bag, g.bag.length);
  assert.equal(value('q'), 10);
});
