import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, newToken, hashToken, checkUsername, checkPassword, cleanName, ITERATIONS } from '../server/crypto.js';

test('a password hashes with a fresh salt and verifies', async () => {
  const a = await hashPassword('correct horse');
  const b = await hashPassword('correct horse');
  assert.notEqual(a, b, 'each hash has its own salt');
  assert.match(a, new RegExp(`^pbkdf2-sha256\\$${ITERATIONS}\\$`));
  assert.ok(await verifyPassword('correct horse', a));
  assert.ok(!(await verifyPassword('correct horsE', a)));
  assert.ok(!(await verifyPassword('', a)));
  assert.ok(!(await verifyPassword('x', 'garbage')));
});

test('session tokens are random, cookie-safe, and stored only as a hash', async () => {
  const t = newToken();
  assert.match(t, /^[A-Za-z0-9_-]{40,}$/);
  assert.notEqual(newToken(), t);
  assert.equal(await hashToken(t), await hashToken(t));
  assert.notEqual(await hashToken(t), t);
});

test('usernames, passwords and names are checked', () => {
  assert.deepEqual(checkUsername('  Whitefords '), { username: 'Whitefords', key: 'whitefords' });
  for (const bad of ['', 'ab', '-start', 'has space', 'x'.repeat(31), 'émile']) assert.ok(checkUsername(bad).error, bad);
  assert.ok(checkPassword('short').error);
  assert.equal(checkPassword('long enough').password, 'long enough');
  assert.equal(cleanName('  Ann \n  Smith  '), 'Ann Smith');
  assert.equal(cleanName('x'.repeat(40)).length, 24);
});
