// The security headers (_headers) only allow scripts that are files, so a
// script written in a page would silently do nothing on the live site.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const pages = ['index.html', ...readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(ROOT, d.name, 'index.html')) && d.name !== 'node_modules')
  .map((d) => `${d.name}/index.html`)];

test('no page has a script or an event handler written in it', () => {
  assert.ok(pages.length >= 10);
  for (const page of pages) {
    const html = readFileSync(join(ROOT, page), 'utf8');
    for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) assert.match(tag, /\ssrc="\.{1,2}\//, page);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/, page);
  }
});

test('every file gets the policy, and it allows no scripts in a page', () => {
  const rule = readFileSync(join(ROOT, '_headers'), 'utf8').match(/^\/\*\n((?: {2}.*\n)+)/m)[1];
  const policy = rule.match(/Content-Security-Policy: (.*)/)[1];
  assert.match(policy, /script-src 'self';/);
  for (const h of ['X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Referrer-Policy:']) assert.ok(rule.includes(h), h);
});
