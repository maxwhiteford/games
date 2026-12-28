// End-to-end checks in a real browser (Playwright + Chromium).
// Run from the tug folder:  node tests/e2e.mjs
// It serves the repository root itself on a free port, so nothing else is needed.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.txt': 'text/plain',
};

// The headers every file has on the live site (the /* rule in _headers), such
// as the policy on what a page may load.
const rule = (await readFile(join(ROOT, '_headers'), 'utf8')).match(/^\/\*\n((?: {2}.*\n)+)/m)[1];
const HEADERS = Object.fromEntries(rule.trim().split('\n').map((l) => l.trim().split(/:\s(.*)/).slice(0, 2)));

const server = createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    // Like Cloudflare Pages: /dir/index.html redirects to /dir/.
    if (path.endsWith('/index.html')) {
      res.writeHead(308, { location: path.slice(0, -'index.html'.length) });
      res.end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    const file = join(ROOT, path);
    if (!file.startsWith(ROOT)) throw new Error('outside');
    if ((await stat(file)).isDirectory()) throw new Error('dir');
    res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/tug/`;

const browser = await chromium.launch();
const results = [];

const running = []; // they run side by side, each in its own browser context
const scenario = (...args) => { running.push(run(...args)); };
async function run(name, fn, { serviceWorkers = 'block', viewport = { width: 390, height: 844 }, players = null } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    if (players) {
      await page.goto(BASE + 'icons/favicon.svg');
      await page.evaluate((names) => localStorage.setItem('site.v1.household', JSON.stringify({
        username: null, signedIn: false, users: names.map((name) => ({ id: name.toLowerCase(), name })), current: names[0].toLowerCase(),
      })), players);
    }
    await page.goto(BASE);
    await fn(page, context);
    assert.deepEqual(errors, [], 'no errors in the page');
    results.push([name, 'ok']);
  } catch (e) {
    results.push([name, `FAILED: ${e.message.split('\n')[0]}`]);
    await page.screenshot({ path: `/tmp/tug-e2e-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const saved = (page, id, key) => page.evaluate(([i, k]) => JSON.parse(localStorage.getItem(`u.${i}.tug.v1.${k}`)), [id, key]);

// The sum on screen, and its answer.
async function readSum(page) {
  const [a, op, b] = (await page.locator('.sum > span').innerText()).split(' ');
  return { '+': +a + +b, '−': a - b, '×': a * b, '÷': a / b }[op];
}

async function answer(page, value) {
  await page.waitForTimeout(400); // the game ignores taps in the first moment
  if (await page.locator('.picks').count()) await page.locator('.pick', { hasText: new RegExp(`^${value}$`) }).click();
  else {
    for (const d of String(value)) await button(page, d).click();
    await button(page, 'Check my answer').click();
  }
}
const answerWrong = async (page) => {
  const right = await readSum(page);
  const picks = await page.locator('.pick:not(:disabled)').allInnerTexts();
  await answer(page, picks.length ? picks.find((n) => Number(n) !== right) : right + 1);
};
const ribbonX = (page) => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.rope')).transform).m41);

scenario('Two players: their own sums, a hint, a pull each way, and a winner', async (page) => {
  await button(page, 'Play a friend').click();
  await page.getByText('Player 1 of 2').waitFor();
  await button(page, 'Times tables').click();
  await button(page, 'Adding').click(); // off
  for (const t of ['2', '5', '10']) { if (t === '10') await button(page, '7').click(); await button(page, t).click(); }
  await button(page, '7').click(); // the last one can't be turned off
  assert.equal(await button(page, '7').getAttribute('aria-pressed'), 'true');
  await button(page, 'Next player').click();
  await page.getByText('Player 2 of 2').waitFor();
  assert.ok(await button(page, 'Maya').isDisabled(), 'one child can’t be both players');
  assert.equal(await button(page, 'Theo').getAttribute('aria-pressed'), 'true');
  await button(page, 'Start pulling!').click();

  await page.getByText('Maya, your turn!').waitFor();
  await page.getByText('7 times table').waitFor();
  await button(page, 'I’m ready').click();
  assert.match(await page.locator('.sum').innerText(), /^7 ×/);
  await answer(page, await readSum(page));
  await page.getByText('Heave!').waitFor();
  await page.getByText('Theo, your turn!').waitFor();
  assert.ok(await ribbonX(page) < -10, 'the rope moved Maya’s way');

  // Theo: wrong, then right, for half a pull.
  await button(page, 'I’m ready').click();
  assert.match(await page.locator('.sum').innerText(), /\+/);
  await answerWrong(page);
  await page.locator('.hint', { hasText: 'Nearly!' }).waitFor();
  await answer(page, await readSum(page));
  await page.getByText('Got it!').waitFor();

  // Maya keeps getting them right, Theo doesn't.
  while (!(await page.locator('.win-title').count())) {
    await page.locator('.your-turn, .win-title').first().waitFor();
    if (await page.locator('.win-title').count()) break;
    const maya = (await page.locator('.your-turn').innerText()).startsWith('Maya');
    await button(page, 'I’m ready').click();
    if (maya) await answer(page, await readSum(page));
    else {
      await answerWrong(page);
      await page.locator('.hint', { hasText: 'Nearly!' }).waitFor();
      await answerWrong(page);
      await page.getByText('So close!').waitFor();
      await page.waitForTimeout(400);
      await button(page, 'OK').click();
    }
    await page.locator('.your-turn, .win-title').first().waitFor();
  }
  await page.getByText('Maya wins!').waitFor();
  await page.getByText('One to practise').waitFor();

  // Both children's choices and progress are saved, each under their own name.
  assert.deepEqual((await saved(page, 'maya', 'setup')).tables, [7]);
  assert.ok((await saved(page, 'maya', 'levels'))['mul|7|'].level > 0.4);
  assert.ok((await saved(page, 'theo', 'levels'))['add||10'].level < 0.4);
  assert.ok((await saved(page, 'theo', 'misses')).length > 0);

  await button(page, 'Pull again!').click();
  await page.getByText('Maya, your turn!').waitFor();
  assert.equal(await ribbonX(page), 0);
}, { players: ['Maya', 'Theo'] });

scenario('Against the computer: it takes its turn, and pausing stops it', async (page) => {
  await button(page, 'Play the computer').click();
  await page.getByText('You against the computer').waitFor();
  await button(page, 'Start pulling!').click();
  await button(page, 'I’m ready').click();
  await answer(page, await readSum(page));
  await page.getByText('Buddy’s turn').waitFor();
  await button(page, 'Pause').click();
  await page.getByText('Having a rest').waitFor();
  await page.waitForTimeout(2200);
  await page.getByText('Buddy’s turn').waitFor(); // still thinking
  await button(page, 'Carry on').click();
  await page.locator('.sum').waitFor({ timeout: 8000 }); // straight back to the child
  await button(page, 'Pause').click();
  await button(page, 'Stop playing').click();
  await button(page, 'Play the computer').waitFor();
});

scenario('The keyboard works, and a double tap can’t answer for you', async (page) => {
  await button(page, 'Play the computer').click();
  await button(page, 'Up to 100').click();
  await button(page, 'Start pulling!').click();
  await button(page, 'I’m ready').click();
  await page.keyboard.press('1');
  assert.equal(await page.locator('.answer').innerText(), '', 'too soon');
  await page.waitForTimeout(400);
  await page.keyboard.type('999');
  await page.keyboard.press('9');
  assert.equal(await page.locator('.answer').innerText(), '999');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type(String(await readSum(page)));
  await page.keyboard.press('Enter');
  await page.getByText('Heave!').waitFor();
});

scenario('The back button pauses a game, and choices are remembered', async (page) => {
  await button(page, 'Play the computer').click();
  await button(page, 'Sharing').click();
  await button(page, 'Start pulling!').click();
  await page.goBack();
  await page.getByText('Having a rest').waitFor();
  await page.getByRole('switch', { name: 'Sounds' }).click();
  await page.reload();
  await button(page, 'Settings').click();
  assert.equal(await page.getByRole('switch', { name: 'Sounds' }).getAttribute('aria-checked'), 'false');
  await button(page, 'Done').click();
  await button(page, 'Play the computer').click();
  assert.equal(await button(page, 'Sharing').getAttribute('aria-pressed'), 'true');
  await page.goBack();
  await button(page, 'How to play').click();
  await button(page, 'Got it!').click();
});

scenario('One child at home can play a guest, who saves nothing', async (page) => {
  await button(page, 'Play a friend').click();
  await button(page, 'Next player').click();
  assert.equal(await button(page, 'Guest').getAttribute('aria-pressed'), 'true');
  await button(page, 'Start pulling!').click();
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('.tug.v1.setup')));
  assert.equal(keys.length, 1);
}, { players: ['Maya'] });

// Everything needed to answer is on screen at once, on small phones too.
for (const [width, height] of [[390, 844], [375, 667], [360, 640]]) {
  scenario(`The biggest hint fits on a ${width} by ${height} phone`, async (page) => {
    await page.evaluate(() => {
      const id = JSON.parse(localStorage.getItem('site.v1.household')).current;
      localStorage.setItem(`u.${id}.tug.v1.setup`, JSON.stringify({ kinds: ['mul'], tables: [12], size: 10 }));
      localStorage.setItem(`u.${id}.tug.v1.misses`, JSON.stringify([{ kind: 'mul', a: 12, b: 12 }]));
      Math.random = () => 0; // bring back the saved mistake
    });
    await button(page, 'Play the computer').click();
    await button(page, 'Start pulling!').click();
    await button(page, 'I’m ready').click();
    assert.match(await page.locator('.sum').innerText(), /12 × 12/);
    await answer(page, 1);
    await page.locator('.hint').waitFor();
    const size = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]);
    assert.ok(size[0] <= 0 && size[1] <= 0, `overflows by ${size}`);
  }, { viewport: { width, height } });
}

scenario('Works offline once loaded', async (page, context) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  await context.setOffline(true);
  await page.reload();
  await button(page, 'Play the computer').click();
  await button(page, 'Start pulling!').click();
  await page.getByText('your turn!').waitFor();
}, { serviceWorkers: 'allow' });

await Promise.all(running);
await browser.close();
server.close();

let failed = 0;
for (const [name, outcome] of results) {
  if (outcome !== 'ok') failed += 1;
  console.log(`${outcome === 'ok' ? '✔' : '✘'} ${name}${outcome === 'ok' ? '' : ` — ${outcome}`}`);
}
console.log(`\n${results.length - failed} of ${results.length} passed`);
process.exit(failed ? 1 : 0);
