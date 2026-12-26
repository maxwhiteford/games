// The worked examples in the guide must score what the guide says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIZE, CELLS, evaluate, parseWords } from '../js/engine.js';

// guide.js imports the shared UI kit, which needs a DOM, so read its
// examples from the source.
const src = readFileSync(new URL('../js/guide.js', import.meta.url), 'utf8');
const EXAMPLES = Function(`return ${src.match(/export const EXAMPLES = (\{[\s\S]*?\n\});/)[1]}`)();
const WORDS = parseWords(readFileSync(new URL('../words.txt', import.meta.url), 'utf8'));

for (const [name, ex] of Object.entries(EXAMPLES)) {
  test(`guide example "${name}" scores ${ex.score}`, () => {
    const board = new Array(CELLS).fill(null);
    for (const [r, c, l] of ex.board) board[r * SIZE + c] = { l, b: false };
    const r = evaluate(board, ex.play.map(([row, c, l]) => ({ i: row * SIZE + c, l, b: false })), (w) => WORDS.has(w));
    assert.equal(r.error, undefined);
    assert.deepEqual(r.invalid, []);
    assert.deepEqual(r.words.map((w) => w.word).sort(), ex.words.slice().sort());
    assert.equal(r.score, ex.score);
  });
}

test('the guide’s two-letter words are allowed', () => {
  for (const w of ['qi', 'xi', 'ox', 'jo', 'so']) assert.ok(WORDS.has(w), w);
});
