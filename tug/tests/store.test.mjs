import { test } from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k) };
const S = await import('../js/store.js');

const SEVENS = { kinds: ['mul'], tables: [7], size: 10 };

test('each player keeps their own level for each set of sums', () => {
  const maya = S.playerStore('maya');
  S.savePlayer(maya, { setup: SEVENS, level: 0.7, form: 0.9, misses: [{ kind: 'mul', a: 7, b: 8 }] });
  assert.deepEqual(S.loadPlayer(maya, SEVENS), { setup: SEVENS, level: 0.7, form: 0.9, misses: [{ kind: 'mul', a: 7, b: 8 }] });
  assert.equal(S.loadPlayer(maya, { ...SEVENS, tables: [8] }).level, undefined, 'other sums start afresh');
  assert.equal(S.loadPlayer(S.playerStore('theo'), SEVENS).level, undefined);
});

test('a guest saves nothing, and spoilt data is ignored', () => {
  const before = saved.size;
  S.savePlayer(null, { setup: SEVENS, level: 1, form: 1, misses: [] });
  assert.equal(saved.size, before);
  assert.equal(S.loadSetup(null), null);
  const box = S.playerStore('x');
  box.set('misses', [{ kind: 'nope' }, null, { kind: 'add', a: 1, b: 2 }]);
  box.set('levels', { 'mul|7|': { level: 'high' } });
  assert.deepEqual(S.loadPlayer(box, SEVENS), { setup: SEVENS, level: undefined, form: undefined, misses: [{ kind: 'add', a: 1, b: 2 }] });
});

test('only the newest levels are kept', () => {
  const box = S.playerStore('many');
  for (let i = 0; i < 30; i++) S.savePlayer(box, { setup: { ...SEVENS, tables: [i] }, level: 0.5, form: 0.5, misses: [] }, i);
  const keys = Object.keys(box.get('levels'));
  assert.equal(keys.length, 20);
  assert.ok(keys.includes('mul|29|') && !keys.includes('mul|0|'));
});
