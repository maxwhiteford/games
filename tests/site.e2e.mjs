// End-to-end checks for the whole site, run in a real browser against
// `npm run dev` (or any deployed copy).
//
//   npm run dev                  # in one terminal
//   npm run test:e2e             # in another
//
// BASE_URL picks another server, e.g. BASE_URL=https://games.example.com.
// Needs Playwright with Chromium (npx playwright install chromium).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function open(path, { width = 390, height = 844, serviceWorkers = 'block' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return { context, page, errors };
}

// Take hints until the puzzle is finished (the Hint button turns off).
async function hintUntilDone(page) {
  const hint = page.getByRole('button', { name: 'Hint' });
  for (let i = 0; i < 300 && !(await hint.isDisabled()); i++) {
    await hint.click();
    await page.locator('.hint-actions .btn.primary').click();
  }
  assert.ok(await hint.isDisabled(), 'puzzle finished');
}

// Waits until a check run in the page is true. Use this, not
// page.waitForFunction, for anything async (caches, service workers):
// waitForFunction counts a returned promise as true and returns at once.
async function until(page, check, { timeout = 30000 } = {}) {
  const end = Date.now() + timeout;
  while (!(await page.evaluate(check).catch(() => false))) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${check}`);
    await page.waitForTimeout(250);
  }
}

test('the hub links to every game, and every game loads', async () => {
  const { context, page, errors } = await open('/');
  const links = await page.locator('a.tile').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert.deepEqual(links, ['./sudoku/', './nonogram/', './chess/', './backgammon/', './hangman/', './drawing/']);
  for (const href of links) {
    const res = await page.goto(new URL(href, BASE + '/').href, { waitUntil: 'networkidle' });
    assert.equal(res.status(), 200, href);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('server files are not served as assets', async () => {
  const { context, page } = await open('/');
  for (const path of ['/worker.js', '/wrangler.toml', '/package.json', '/chess/server/index.js', '/chess/migrations/0001_init.sql', '/backgammon/server/room.js', '/backgammon/package.json', '/tests/site.e2e.mjs']) {
    const res = await page.request.get(BASE + path);
    assert.equal(res.status(), 404, path);
  }
  await context.close();
});

test('Sudoku: pick a level and solve it with hints', async () => {
  const { context, page, errors } = await open('/sudoku/');
  await page.getByRole('button', { name: /^Easy/ }).click();
  await page.locator('.cell.given').first().waitFor();
  const before = await page.locator('.cell.given').count();
  assert.ok(before >= 36, `easy puzzles have at least 36 givens, got ${before}`);

  // A wrong number is the first thing a hint points out.
  const empty = page.locator('.cell:not(.given)').first();
  await empty.click();
  for (let d = 1; d <= 9; d++) {
    await page.getByRole('button', { name: String(d), exact: true }).click();
    await page.getByRole('button', { name: 'Hint' }).click();
    const head = await page.locator('.hint-panel b').first().textContent();
    if (head === 'Check these') { await page.locator('.hint-actions .btn.primary').click(); break; }
    await page.getByRole('button', { name: 'Close hint' }).click();
    await empty.click();
  }

  await hintUntilDone(page);
  await page.getByRole('heading', { name: 'Solved!' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Nonogram: paint a square, then finish a puzzle with hints', async () => {
  const { context, page, errors } = await open('/nonogram/');
  assert.ok(await page.locator('a.puzzle-card').count() >= 30);
  await page.locator('a.puzzle-card').first().click();

  const cell = page.locator('.board .cell').first();
  await cell.click();
  assert.match(await cell.getAttribute('aria-label'), /filled/);
  await page.getByRole('button', { name: 'Undo' }).click();
  assert.match(await cell.getAttribute('aria-label'), /empty/);

  await hintUntilDone(page);
  await page.getByRole('heading', { name: /^It’s a/ }).waitFor();
  await page.getByRole('button', { name: 'All puzzles' }).click();
  await page.locator('a.puzzle-card.is-solved').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Chess: play the computer, and it answers', async () => {
  const { context, page, errors } = await open('/chess/');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: /White/ }).click();
  await page.click('[data-sq="e2"]');
  await page.click('[data-sq="e4"]');
  const answered = () => page.waitForFunction(() => document.querySelectorAll('.moves .mv')[1]?.textContent, null, { timeout: 15000 });
  await answered();

  // Leaving and coming back resumes the same game.
  await page.goto(BASE + '/chess/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Resume' }).click();
  await answered();

  await page.getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await page.getByRole('heading', { name: /lost|resigned/i }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Chess: two friends play each other live', async () => {
  const a = await open('/chess/');
  await a.page.getByRole('button', { name: 'Save' }).click();
  await a.page.getByRole('button', { name: /Play a friend/ }).click();
  await a.page.waitForURL(/#play\//);
  const link = a.page.url();

  const b = await open('/chess/');
  await b.page.getByRole('button', { name: 'Save' }).click();
  await b.page.goto(link);

  // The game's creator plays White.
  await a.page.locator('.seat .turn', { hasText: 'Your move' }).waitFor({ timeout: 10000 });
  await a.page.click('[data-sq="d2"]');
  await a.page.click('[data-sq="d4"]');
  await b.page.locator('.moves .mv', { hasText: 'd4' }).waitFor({ timeout: 10000 });
  await b.page.click('[data-sq="d7"]');
  await b.page.click('[data-sq="d5"]');
  await a.page.locator('.moves .mv', { hasText: 'd5' }).waitFor({ timeout: 10000 });

  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('Hangman and Drawing link back to the hub', async () => {
  for (const game of ['hangman', 'drawing']) {
    const { context, page, errors } = await open(`/${game}/`);
    await page.getByRole('link', { name: 'Back to all games' }).click();
    await page.waitForURL(BASE + '/');
    assert.deepEqual(errors, [], game);
    await context.close();
  }
});

test('opening one game saves every game for offline play', async () => {
  const { context, page, errors } = await open('/sudoku/', { serviceWorkers: 'allow' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  // One cache per game, plus the hub and the shared files.
  await until(page, async () => (await caches.keys()).filter((k) => k.startsWith('site-')).length === 8);

  await context.setOffline(true);
  const checks = {
    '/': 'a.tile',
    '/sudoku/': 'text=Pick a level',
    '/nonogram/': 'a.puzzle-card',
    '/chess/': 'text=Play the computer',
    '/backgammon/': 'text=Two players, this device',
    '/hangman/': 'text=Play on my own',
    '/drawing/': 'text=New drawing',
  };
  for (const [path, selector] of Object.entries(checks)) {
    await page.goto(BASE + path);
    await page.locator(selector).first().waitFor({ timeout: 10000 });
  }
  // Without its slash, a game's address still opens it offline.
  await page.goto(BASE + '/nonogram');
  await page.locator('a.puzzle-card').first().waitFor();
  assert.ok(errors.every((e) => /Failed to load resource|ERR_INTERNET_DISCONNECTED|api\//.test(e)), errors.join('\n'));
  await context.close();
});

test('an old per-game worker removes itself and its saved files', async () => {
  const { context, page } = await open('/', { serviceWorkers: 'allow' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  // Pretend this browser still has a game's old worker and its saved files,
  // and check the old worker is really there before it goes.
  const scope = await page.evaluate(async () => {
    await (await caches.open('nonogram-2026-12-21-01')).put('/nonogram/x', new Response('old'));
    return (await navigator.serviceWorker.register('/nonogram/sw.js', { scope: '/nonogram/' })).scope;
  });
  assert.equal(scope, BASE + '/nonogram/');
  await until(page, async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    const keys = await caches.keys();
    return regs.length === 1 && regs[0].scope === location.origin + '/' && !keys.some((k) => k.startsWith('nonogram-'));
  }, { timeout: 15000 });
  // The site's own saved games are untouched.
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('site-')).length), 8);
  await context.close();
});

test('every page installs the same app, "Games"', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  for (const path of ['/', '/sudoku/', '/nonogram/', '/chess/', '/backgammon/', '/hangman/', '/drawing/']) {
    const page = await context.newPage();
    await page.goto(BASE + path, { waitUntil: 'networkidle' });
    const cdp = await context.newCDPSession(page);
    const { url, errors, parsed } = await cdp.send('Page.getAppManifest');
    assert.equal(url, BASE + '/manifest.webmanifest', `${path} links the site's manifest`);
    assert.deepEqual(errors, [], path);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors, [], `${path} is installable`);
    if (path === '/') {
      const manifest = JSON.parse((await page.request.get(url).then((r) => r.text())));
      assert.equal(manifest.name, 'Games');
      assert.deepEqual(manifest.shortcuts.map((s) => s.url), ['./sudoku/', './nonogram/', './chess/', './backgammon/', './hangman/', './drawing/']);
      for (const s of manifest.shortcuts) assert.equal((await page.request.get(new URL(s.icons[0].src, url).href)).status(), 200, s.name);
    }
    await page.close();
  }
  await context.close();
});

// ---------- Backgammon ----------

async function openBackgammon(path = '/backgammon/') {
  const o = await open(path);
  const welcome = o.page.locator('dialog.sheet', { hasText: 'Welcome to Backgammon' });
  if (await welcome.count()) await welcome.getByRole('button', { name: 'Skip' }).click();
  return o;
}

// Clicks the middle of an element on the board (the tap areas sit on top).
async function tapOn(page, locator) {
  const box = await locator.first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// Plays the whole roll by tapping: a checker that can move, then where it goes.
async function tapTurn(page) {
  const done = page.getByRole('button', { name: 'Done' });
  await done.waitFor({ timeout: 20000 });
  for (let i = 0; i < 8 && (await done.isDisabled()); i++) {
    if (!(await page.locator('.board .ghost, .board .tray-target').count())) await tapOn(page, page.locator('.board .ck.can'));
    await tapOn(page, page.locator('.board .ghost, .board .tray-target'));
  }
  assert.ok(!(await done.isDisabled()), 'the whole roll was played');
  await done.click();
}

const moveLines = (page) => page.locator('.moves .mv .who').count();

test('Backgammon: play the computer by tapping, undo, and it answers', async () => {
  const { context, page, errors } = await openBackgammon();
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Roll to start' }).click();
  // Whoever starts, wait for our turn to move.
  for (let i = 0; i < 60 && !(await page.getByRole('button', { name: 'Done' }).isVisible()); i++) {
    const roll = page.getByRole('button', { name: 'Roll', exact: true });
    if (await roll.isVisible()) await roll.click();
    await page.waitForTimeout(250);
  }
  // Move one checker, then take it back.
  await tapOn(page, page.locator('.board .ck.can'));
  assert.ok(await page.locator('.board .ghost, .board .tray-target').count(), 'shows where the checker can go');
  await tapOn(page, page.locator('.board .ghost, .board .tray-target'));
  const undo = page.getByRole('button', { name: 'Undo' });
  assert.ok(!(await undo.isDisabled()));
  await undo.click();
  assert.ok(await undo.isDisabled(), 'back to the start of the turn');
  const before = await moveLines(page);
  await tapTurn(page);
  await page.waitForFunction((n) => document.querySelectorAll('.moves .mv .who').length >= n + 2, before, { timeout: 20000 });
  // The game is saved on this device.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('backgammon.v1.ai')));
  assert.ok(saved.game.log.length >= 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Backgammon: two players on one device keep a running score', async () => {
  const { context, page, errors } = await openBackgammon();
  await page.getByRole('button', { name: /Two players, this device/ }).click();
  await page.getByLabel('White player’s name').fill('Ann');
  await page.getByLabel('Black player’s name').fill('Ben');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Roll to start' }).click();
  for (let turn = 0; turn < 3; turn++) {
    const roll = page.getByRole('button', { name: 'Roll', exact: true });
    if (turn) await roll.click();
    const hint = page.getByRole('button', { name: 'Play the best move for me' });
    if (await hint.isVisible() && !(await hint.isDisabled())) await hint.click();
    await page.getByRole('button', { name: 'Done' }).click();
  }
  assert.equal(await moveLines(page), 3);
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet', { hasText: 'Running score on this device' }).waitFor();
  await page.locator('dialog.sheet').getByRole('button', { name: 'Home' }).click();
  await page.locator('.row', { hasText: 'Ann v Ben' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Backgammon: two friends play live, and both ratings change', async () => {
  const a = await openBackgammon();
  await a.page.getByRole('button', { name: /Play a friend online/ }).click();
  await a.page.getByRole('button', { name: 'Get a link' }).click();
  await a.page.waitForURL(/#play\//);
  const link = a.page.url();
  const b = await openBackgammon();
  await b.page.goto(link);

  // The opening roll decides who goes first. Each plays a turn by tapping.
  const first = await Promise.race([
    a.page.getByRole('button', { name: 'Done' }).waitFor({ timeout: 15000 }).then(() => a),
    b.page.getByRole('button', { name: 'Done' }).waitFor({ timeout: 15000 }).then(() => b),
  ]);
  const second = first === a ? b : a;
  await tapTurn(first.page);
  await second.page.waitForFunction(() => document.querySelectorAll('.moves .mv .who').length === 1, null, { timeout: 15000 });
  await second.page.getByRole('button', { name: 'Roll', exact: true }).click();
  // Rarely, a roll has no legal move and the turn passes by itself.
  await second.page.waitForFunction(() => document.querySelectorAll('.moves .mv .who').length === 2 || document.querySelector('button.main:not([hidden])')?.textContent === 'Done', null, { timeout: 15000 });
  if (await second.page.getByRole('button', { name: 'Done' }).isVisible()) await tapTurn(second.page);
  await first.page.waitForFunction(() => document.querySelectorAll('.moves .mv .who').length === 2, null, { timeout: 15000 });

  // A resigns: both see the result, and B's rating goes up.
  await a.page.getByRole('button', { name: 'Resign' }).click();
  await a.page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
  await a.page.locator('dialog.sheet', { hasText: 'You lost' }).waitFor({ timeout: 10000 });
  const won = b.page.locator('dialog.sheet', { hasText: 'You won' });
  await won.waitFor({ timeout: 10000 });
  assert.match(await won.textContent(), /Rating \+\d+/);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('Backgammon: the guide explains the game with diagrams', async () => {
  const { context, page, errors } = await openBackgammon('/backgammon/#guide');
  await page.getByRole('heading', { name: 'How to play backgammon' }).waitFor();
  assert.ok(await page.locator('.guide-section').count() >= 10);
  assert.ok(await page.locator('.diagram svg').count() >= 7);
  await page.getByRole('link', { name: 'Bearing off' }).click();
  await page.getByRole('button', { name: 'Play the computer' }).click();
  await page.getByRole('button', { name: 'Start' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
