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

// Creates a household on the account page (which must be open), with this
// device's player renamed first if `name` is given. Resolves to its username.
let households = 0;
async function createHousehold(page, { name, password = 'password123' } = {}) {
  if (name) {
    await page.getByRole('button', { name: /^Rename / }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
    await page.locator('.player-row', { hasText: name }).waitFor();
  }
  const username = `t${Date.now().toString(36)}${++households}${Math.random().toString(36).slice(2, 6)}`;
  await page.getByRole('textbox', { name: 'Choose a household username' }).fill(username);
  await page.getByRole('textbox', { name: 'Choose a password' }).fill(password);
  await page.getByRole('textbox', { name: 'Password again' }).fill(password);
  await page.getByRole('button', { name: 'Create household' }).click();
  await page.getByRole('heading', { name: username }).waitFor();
  return username;
}

test('the hub links to every game, and every game loads', async () => {
  const { context, page, errors } = await open('/');
  const links = await page.locator('a.tile').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert.deepEqual(links, ['./sudoku/', './nonogram/', './chess/', './backgammon/', './words/', './hangman/', './tug/', './drawing/']);
  for (const href of links) {
    const res = await page.goto(new URL(href, BASE + '/').href, { waitUntil: 'networkidle' });
    assert.equal(res.status(), 200, href);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('server files are not served as assets', async () => {
  const { context, page } = await open('/');
  for (const path of ['/worker.js', '/wrangler.toml', '/package.json', '/account/server/auth.js', '/account/tests/household.test.mjs', '/scripts/reset-password.mjs', '/chess/server/index.js', '/chess/migrations/0001_init.sql', '/backgammon/server/room.js', '/backgammon/package.json', '/words/server/room.js', '/words/tools/build-words.py', '/words/package.json', '/tests/site.e2e.mjs']) {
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

  const before = await page.locator('.board').boundingBox();
  await hintUntilDone(page);
  await page.getByRole('heading', { name: /^It’s a/ }).waitFor();
  // The finished picture keeps its shape behind the message.
  const after = await page.locator('.board').boundingBox();
  assert.deepEqual([after.width, after.height], [before.width, before.height]);
  await page.getByRole('button', { name: 'All puzzles' }).click();
  await page.locator('a.puzzle-card.is-solved').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

// The clock saves every 5 seconds: long enough for an idle tab to do it.
const CLOCK = 6500;
const savedKey = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.${k}`)), key);

test('Sudoku: two tabs show the same game, and neither loses the other’s records', async () => {
  const { context, page: a, errors } = await open('/sudoku/');
  const b = await context.newPage();
  b.on('pageerror', (e) => errors.push(e.message));
  await b.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  // Both ask for a level. Picking one in A answers B too.
  await a.getByRole('button', { name: /^Easy/ }).click();
  await b.waitForFunction(() => !document.querySelector('dialog[open]') && document.querySelectorAll('.board .cell.given').length > 20);
  const label = (page, i) => page.locator('.board .cell').nth(i).getAttribute('aria-label');
  const i = await a.evaluate(() => [...document.querySelectorAll('.board .cell')].findIndex((c) => /empty/i.test(c.getAttribute('aria-label'))));
  await a.locator('.board .cell').nth(i).click();
  await a.getByRole('button', { name: '7', exact: true }).click();
  await b.waitForFunction((n) => /\b7\b/.test(document.querySelectorAll('.board .cell')[n].getAttribute('aria-label')), i);
  // B's clock runs, and it is closed: neither puts back an older game. Nor
  // does the clock, in either tab, close a hint A is reading.
  await a.getByRole('button', { name: 'Hint' }).click();
  await b.waitForTimeout(CLOCK);
  assert.ok(await a.locator('.hint-actions').isVisible());
  await b.goto(BASE + '/', { waitUntil: 'networkidle' });
  await a.reload({ waitUntil: 'networkidle' });
  assert.match(await label(a, i), /\b7\b/);
  // A new game in each tab: both count.
  await b.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  for (const page of [a, b]) {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'New game' }).click();
    await page.locator('dialog', { hasText: 'Start a new game?' }).getByRole('button', { name: 'New game' }).click({ timeout: 2000 }).catch(() => {});
    await page.getByRole('button', { name: /^Easy/ }).click();
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  }
  assert.equal((await savedKey(a, 'sudoku.v1.stats')).easy.started, 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Nonogram: two tabs show the same puzzle, and both keep what they solve', async () => {
  const { context, page: a, errors } = await open('/nonogram/');
  const ids = await a.evaluate(() => [...document.querySelectorAll('a.puzzle-card')].slice(0, 2).map((c) => c.hash));
  const b = await context.newPage();
  b.on('pageerror', (e) => errors.push(e.message));
  for (const page of [a, b]) { await page.goto(BASE + '/nonogram/' + ids[0], { waitUntil: 'networkidle' }); await page.locator('.board .cell').first().waitFor(); }
  await a.locator('.board .cell').nth(7).click();
  await b.waitForFunction(() => /filled/.test(document.querySelectorAll('.board .cell')[7].getAttribute('aria-label')));
  await a.getByRole('button', { name: 'Hint' }).click();
  await b.waitForTimeout(CLOCK);
  await a.locator('.hint-actions .btn.primary').click({ timeout: 1000 });
  assert.match(await a.locator('.board .cell').nth(7).getAttribute('aria-label'), /filled/);
  // Each solves a different puzzle.
  await b.goto(BASE + '/nonogram/', { waitUntil: 'networkidle' });
  await b.goto(BASE + '/nonogram/' + ids[1], { waitUntil: 'networkidle' });
  await hintUntilDone(a);
  await hintUntilDone(b);
  await until(b, () => Object.keys(JSON.parse(localStorage.getItem(`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.nonogram.v1.solved`)) || {}).length === 2, { timeout: 5000 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('pages, files and servers all send the security headers, and scripts in a page don’t run', async () => {
  const { context, page } = await open('/');
  const get = async (path) => (await page.request.get(BASE + path)).headers();
  for (const path of ['/', '/sudoku/', '/account/', '/drawing/', '/chess/js/app.js', '/sw.js']) {
    const h = await get(path);
    assert.match(h['content-security-policy'] || '', /script-src 'self';.*frame-ancestors 'none'/, path);
    assert.equal(h['x-content-type-options'], 'nosniff', path);
    assert.equal(h['x-frame-options'], 'DENY', path);
  }
  assert.equal((await get('/sudoku/'))['cache-control'], 'no-store', 'the other rules still apply');
  for (const path of ['/account/api/me', '/chess/api/leaderboard', '/backgammon/api/leaderboard']) {
    const h = await get(path);
    assert.match(h['content-security-policy'] || '', /default-src 'none'/, path);
    assert.equal(h['x-content-type-options'], 'nosniff', path);
  }
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.ran = true';
    document.body.append(s);
    document.body.insertAdjacentHTML('beforeend', '<img src="/none.png" onerror="window.ran = true">');
  });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.ran), undefined);
  await context.close();
});

test('Chess: play the computer, and it answers', async () => {
  const { context, page, errors } = await open('/chess/');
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

test('Chess: the board can be played from the keyboard', async () => {
  const { context, page, errors } = await open('/chess/');
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: /Black/ }).click();
  await page.waitForFunction(() => document.querySelector('.moves .mv')?.textContent, null, { timeout: 15000 });
  const at = () => page.evaluate(() => document.activeElement.dataset.sq);
  // Tab reaches one square of the board, and leaves it again.
  for (let i = 0; i < 12 && !(await at()); i++) await page.keyboard.press('Tab');
  assert.equal(await at(), 'e7');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await at(), undefined);
  await page.keyboard.press('Tab');
  // Black is at the bottom, so up is towards rank 1 and left towards the h file.
  await page.keyboard.press('ArrowLeft');
  assert.equal(await at(), 'f7');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('[data-sq="e7"]').getAttribute('aria-label'), /black pawn, picked up/);
  await page.keyboard.press('Escape');
  assert.doesNotMatch(await page.locator('[data-sq="e7"]').getAttribute('aria-label'), /picked up/);
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  assert.match(await page.locator('[data-sq="e6"]').getAttribute('aria-label'), /can move here/);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.moves .mv')[2]?.textContent, null, { timeout: 15000 });
  assert.equal(await at(), 'e6', 'the place is kept after both moves');
  assert.deepEqual(errors, []);
  await context.close();
});

// A second tab in the same browser.
async function secondTab(context, errors, path) {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return page;
}
const steppedAside = (page) => page.getByText('This game is open in another tab').waitFor({ timeout: 5000 });

// Stands in for the browser's screen lock, and counts the ones held.
const fakeScreenLock = () => {
  window.held = 0;
  Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, value: { async request() {
    window.held++;
    const lock = new EventTarget();
    lock.released = false;
    lock.release = async () => { if (!lock.released) { lock.released = true; window.held--; lock.dispatchEvent(new Event('release')); } };
    return lock;
  } } });
};

test('the screen stays on during a game, and not otherwise', async () => {
  const start = (page) => page.getByRole('button', { name: 'Start' }).click();
  const resign = async (page) => {
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  };
  const computer = (page) => page.locator('button.mode', { hasText: /Play the computer/ }).click();
  // [game, start one, stop playing]
  await Promise.all([
    ['sudoku', (p) => p.locator('.level-opt').first().click(), (p) => p.locator('#timer').click()],
    ['nonogram', (p) => p.locator('a.puzzle-card').first().click(), (p) => p.locator('#timer').click()],
    ['chess', async (p) => { await computer(p); await p.getByRole('button', { name: /White/ }).click(); }, resign],
    ['backgammon', async (p) => { await computer(p); await start(p); }, resign],
    ['words', async (p) => { await computer(p); await start(p); }, (p) => p.goBack()],
    ['drawing', (p) => p.getByRole('button', { name: /new drawing/i }).first().click(), (p) => p.goBack()],
    ['hangman', async (p) => {
      await p.getByRole('button', { name: 'Play with friends' }).click();
      for (const i of [0, 1]) await p.fill(`[data-key="name-${i}"]`, ['Max', 'Sam'][i]);
      await p.getByRole('button', { name: 'Start the game' }).click();
    }, async (p) => {
      await p.goBack();
      await p.getByRole('button', { name: 'Quit game' }).click();
      await p.getByRole('button', { name: /^(Yes, )?quit/i }).last().click();
    }],
    ['tug', async (p) => {
      await p.getByRole('button', { name: 'Play the computer' }).click();
      await p.getByRole('button', { name: 'Start pulling!' }).click();
    }, async (p) => {
      await p.goBack();
      await p.getByRole('button', { name: 'Stop playing' }).click();
    }],
  ].map(async ([game, begin, stop]) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    await page.addInitScript(fakeScreenLock);
    await page.goto(`${BASE}/${game}/`, { waitUntil: 'networkidle' });
    const held = (n) => page.waitForFunction((x) => window.held === x, n, { timeout: 6000 }).catch(() => { throw new Error(`${game}: expected ${n} held`); });
    await held(0);
    await begin(page);
    await held(1);
    await page.waitForTimeout(2500);
    await held(1); // still just the one
    await stop(page);
    await held(0);
    await context.close();
  }));
});

test('Chess: a game is played in one tab at a time, and counts once', async () => {
  const { context, page: a, errors } = await open('/chess/');
  // As in a tab the browser has put to sleep, A isn't told what B does.
  await a.addInitScript(() => {
    for (const [on, type] of [[window, 'storage'], [document, 'visibilitychange']]) on.addEventListener(type, (e) => { if (window.asleep) e.stopImmediatePropagation(); }, true);
  });
  await a.reload({ waitUntil: 'networkidle' });
  await a.getByRole('button', { name: /Play the computer/ }).click();
  await a.getByRole('button', { name: /White/ }).click();
  await a.locator('[data-sq="e2"]').waitFor();
  await a.evaluate(() => { window.asleep = true; });
  const b = await secondTab(context, errors, '/chess/#computer');
  const answered = (page) => page.waitForFunction(() => document.querySelectorAll('.moves .mv')[1]?.textContent, null, { timeout: 15000 });
  await b.click('[data-sq="d2"]');
  await b.click('[data-sq="d4"]');
  await answered(b);
  const pgn = async () => (await savedKey(b, 'chess.v1.ai')).pgn;
  const before = await pgn();
  // A still shows the start. Its move isn't saved over B's game.
  await a.click('[data-sq="e2"]');
  await a.click('[data-sq="e4"]');
  await steppedAside(a);
  assert.equal(await pgn(), before);
  // Carrying on in A brings B's moves, and B steps aside.
  await a.evaluate(() => { window.asleep = false; });
  await a.getByRole('button', { name: 'Play here' }).click();
  await answered(a);
  await steppedAside(b);
  // It ends in A. B can't bring it back.
  await a.getByRole('button', { name: 'Resign' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await a.getByRole('heading', { name: 'You resigned' }).waitFor();
  await b.getByRole('button', { name: 'Play here' }).click();
  await b.getByRole('button', { name: /Play the computer/ }).waitFor();
  const { games_played: played, rating } = await savedKey(b, 'chess.v1.player');
  assert.equal(played, 1);
  assert.match(await b.locator('#identity').innerText(), new RegExp(String(Math.round(rating))), 'B knows the new rating');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Backgammon and Word Tiles: a game on this device is played in one tab at a time', async () => {
  for (const [path, mode, key] of [
    ['/backgammon/', /Play the computer/, 'computer'], ['/backgammon/', /Two players, this device/, 'local'],
    ['/words/', /Play the computer/, 'computer'], ['/words/', /this device/, 'local'],
  ]) {
    const { context, page: a, errors } = await open(path);
    await a.locator('button.mode', { hasText: mode }).click();
    await a.getByRole('button', { name: 'Start' }).click();
    await a.locator('.board, .wboard').first().waitFor();
    const b = await secondTab(context, errors, path + '#' + key);
    await steppedAside(a);
    const slot = `${path.slice(1, -1)}.v1.${key === 'local' ? 'local' : 'ai'}`;
    const { id } = await savedKey(b, slot);
    // Carrying on in A picks up the same game.
    await a.getByRole('button', { name: 'Play here' }).click();
    await a.locator('.board, .wboard').first().waitFor();
    await steppedAside(b);
    assert.equal((await savedKey(a, slot)).id, id, 'the same game');
    // Leaving, then a new game in B, takes over from A.
    await b.getByRole('button', { name: 'Home', exact: true }).click();
    await b.locator('button.mode', { hasText: mode }).click();
    await b.getByRole('button', { name: 'Start' }).click();
    await b.locator('.board, .wboard').first().waitFor();
    await steppedAside(a);
    assert.notEqual((await savedKey(b, slot)).id, id);
    assert.deepEqual(errors, [], path);
    await context.close();
  }
});

test('Chess: two friends play each other live', async () => {
  const a = await open('/chess/');
  await a.page.getByRole('button', { name: /Play a friend/ }).click();
  await a.page.waitForURL(/#play\//);
  const link = a.page.url();

  const b = await open('/chess/');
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

test('Hangman, Tug of War and Drawing link back to the hub', async () => {
  for (const game of ['hangman', 'tug', 'drawing']) {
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
  await until(page, async () => (await caches.keys()).filter((k) => k.startsWith('site-')).length === 11);

  await context.setOffline(true);
  const checks = {
    '/': 'a.tile',
    '/sudoku/': 'text=Pick a level',
    '/nonogram/': 'a.puzzle-card',
    '/chess/': 'text=Play the computer',
    '/backgammon/': 'text=Two players, this device',
    '/words/': 'text=Players on this device',
    '/hangman/': 'text=Play on my own',
    '/tug/': 'text=Play a friend',
    '/drawing/': 'text=New drawing',
  };
  for (const [path, selector] of Object.entries(checks)) {
    await page.goto(BASE + path);
    await page.locator(selector).first().waitFor({ timeout: 10000 });
  }
  // Word Tiles' word list is saved too: a game against the computer works offline.
  await page.goto(BASE + '/words/');
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.locator('.rack .rt').first().waitFor();
  await page.getByRole('button', { name: 'Show me a good move' }).click();
  // About 1 deal in 100 has no word in it, and the game says so.
  await page.locator('.wboard .tile.new').or(page.getByText('There’s no word to make')).first().waitFor({ timeout: 15000 });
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
  assert.equal(await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('site-')).length), 11);
  await context.close();
});

test('every page installs the same app, "Games"', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  for (const path of ['/', '/sudoku/', '/nonogram/', '/chess/', '/backgammon/', '/words/', '/hangman/', '/tug/', '/drawing/']) {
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
      assert.deepEqual(manifest.shortcuts.map((s) => s.url), ['./sudoku/', './nonogram/', './chess/', './backgammon/', './words/', './hangman/', './tug/', './drawing/']);
      for (const s of manifest.shortcuts) assert.equal((await page.request.get(new URL(s.icons[0].src, url).href)).status(), 200, s.name);
    }
    await page.close();
  }
  await context.close();
});

// ---------- Backgammon ----------

async function openBackgammon(path = '/backgammon/', { household } = {}) {
  const o = await open(household ? '/account/' : path);
  if (household) { await createHousehold(o.page, household); await o.page.goto(BASE + path, { waitUntil: 'networkidle' }); }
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
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.backgammon.v1.ai`)));
  assert.ok(saved.game.log.length >= 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Backgammon: resigning while the computer is about to move ends the game', async () => {
  const { context, page, errors } = await openBackgammon();
  const saved = () => page.evaluate(() => localStorage.getItem(`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.backgammon.v1.ai`));
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Resign' }).waitFor();
  // The computer's turn, with a longer wait before it rolls.
  await page.evaluate(() => {
    const key = `u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.backgammon.v1.ai`;
    const g = JSON.parse(localStorage.getItem(key));
    Object.assign(g.game, { phase: 'roll', turn: 1 });
    localStorage.setItem(key, JSON.stringify(g));
  });
  await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (fn, ms, ...rest) => later(fn, ms === 600 ? 2500 : ms, ...rest); });
  await page.reload();
  await page.getByText('It is about to roll').waitFor();
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet', { hasText: 'You resigned' }).waitFor({ timeout: 1500 });
  await page.waitForTimeout(2500); // the computer's wait ends
  assert.equal(await saved(), null, 'the game isn’t still in progress');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Backgammon: two players on one device keep a running score', async () => {
  const { context, page, errors } = await openBackgammon();
  await page.getByRole('button', { name: /Two players, this device/ }).click();
  // A device with one player: White is them, Black is someone else by name.
  await page.getByRole('combobox', { name: 'White' }).selectOption({ label: 'Someone else…' });
  await page.getByRole('textbox', { name: 'White: name' }).fill('Ann');
  await page.getByRole('textbox', { name: 'Black: name' }).fill('Ben');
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

test('Backgammon: two signed-in friends play live, and both ratings change', async () => {
  const a = await openBackgammon('/backgammon/', { household: { name: 'Ann' } });
  await a.page.getByRole('button', { name: /Play a friend online/ }).click();
  await a.page.getByRole('button', { name: 'Get a link' }).click();
  await a.page.waitForURL(/#play\//);
  const link = a.page.url();
  const b = await openBackgammon('/backgammon/', { household: { name: 'Ben' } });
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

// ---------- Word Tiles ----------

const wordsDir = new URL('../words/', import.meta.url);
let wordTools = null;
async function words() {
  if (!wordTools) {
    const { readFileSync } = await import('node:fs');
    const E = await import(new URL('js/engine.js', wordsDir));
    const AI = await import(new URL('js/ai.js', wordsDir));
    const list = E.parseWords(readFileSync(new URL('words.txt', wordsDir), 'utf8'));
    wordTools = { E, AI, trie: AI.buildTrie(AI.vocabulary(list, 3)) };
  }
  return wordTools;
}

// The letters on the rack shown, read from the page ('?' for a blank).
const rackLetters = (page) => page.locator('.rack .rt:not(.gone)').evaluateAll((els) => els.map((b) => {
  const l = b.querySelector('.tl')?.textContent || '';
  return l ? l.toLowerCase() : '?';
}));

// Finds a play without blanks for this rack on an empty board.
async function firstPlay(rack) {
  const { E, AI, trie } = await words();
  const plays = AI.findPlays(new Array(E.CELLS).fill(null), rack, trie).filter((p) => p.placements.every((t) => !t.b));
  plays.sort((a, b) => a.placements.length - b.placements.length);
  return plays[0];
}

// Puts tiles on the board by tapping a rack tile, then a square.
async function placeTiles(page, placements) {
  for (const t of placements) {
    await page.locator('.rack .rt:not(.gone)', { has: page.locator(`.tl:text-is("${t.l.toUpperCase()}")`) }).first().click();
    await page.locator(`.wboard .sq[data-i="${t.i}"]`).click();
  }
}

async function setRack(page, name, seat, letters) {
  await page.evaluate(([name, seat, letters]) => {
    // Games save under the current player's name (see account/household.js).
    const key = `u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.${name}`;
    const s = JSON.parse(localStorage.getItem(key));
    s.game.racks[seat] = letters;
    localStorage.setItem(key, JSON.stringify(s));
  }, [name, seat, letters]);
  await page.reload();
  await page.locator('.rack .rt').first().waitFor();
}

test('Word Tiles: play the computer by tapping and dragging, and it answers', async () => {
  const { context, page, errors } = await open('/words/');
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.getByRole('radio', { name: 'Easy' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.locator('.rack .rt').first().waitFor();
  // You always start against the computer. Give yourself known tiles.
  await setRack(page, 'words.v1.ai', 0, ['c', 'a', 't', 's', 'x', 'q', 'z']);
  const play = page.getByRole('button', { name: 'Play', exact: true });

  // Off the star is not allowed.
  await placeTiles(page, [{ l: 'c', i: 0 }, { l: 'a', i: 1 }]);
  await page.locator('.wstatus', { hasText: 'star' }).waitFor();
  assert.ok(await play.isDisabled());
  await page.getByRole('button', { name: 'Take back your tiles' }).click();

  // CAT through the star, then drag the S on the end.
  await placeTiles(page, [{ l: 'c', i: 83 }, { l: 'a', i: 84 }, { l: 't', i: 85 }]);
  await page.locator('.wstatus', { hasText: 'CAT · 10 points' }).waitFor();
  const from = await page.locator('.rack .rt:not(.gone)', { has: page.locator('.tl:text-is("S")') }).boundingBox();
  const to = await page.locator('.wboard .sq[data-i="86"]').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.locator('.wstatus', { hasText: 'CATS · 12 points' }).waitFor();
  await play.click();

  await page.locator('.wstatus', { hasText: /The computer (played|swapped|passed)/ }).waitFor({ timeout: 20000 });
  assert.equal(await page.locator('.pscore').first().locator('b').innerText(), '12');
  assert.equal(await page.locator('.moves .mv').count(), 2);
  // It is saved: a reload picks the game up again.
  await page.reload();
  await page.locator('.moves .mv').nth(1).waitFor();
  assert.equal(await page.locator('.rack .rt').count(), 7);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Word Tiles: people on this device only see their own tiles', async () => {
  const { context, page, errors } = await open('/words/');
  await page.getByRole('button', { name: /Players on this device/ }).click();
  await page.getByRole('radio', { name: '2 players' }).click();
  await page.getByRole('combobox', { name: 'Player 1' }).selectOption({ label: 'Someone else…' });
  await page.getByRole('textbox', { name: 'Player 1: name' }).fill('Ann');
  await page.getByRole('textbox', { name: 'Player 2: name' }).fill('Ben');
  await page.getByRole('button', { name: 'Start' }).click();

  // Ann's tiles are hidden until she asks to see them.
  await page.getByRole('button', { name: 'Show Ann’s tiles' }).click();
  await setRack(page, 'words.v1.local', 0, ['d', 'o', 'g', 'e', 'e', 'e', 'e']);
  await placeTiles(page, [{ l: 'd', i: 84 }, { l: 'o', i: 85 }, { l: 'g', i: 86 }]);
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // Now the tiles are covered for Ben.
  await page.locator('.cover', { hasText: 'Ann played DOG for 12 points. Pass the device to Ben.' }).waitFor();
  assert.ok(await page.locator('.rack-wrap.covered').isVisible());
  assert.ok(await page.locator('.wboard .sq[data-i="84"]').evaluate((el) => !el.disabled));
  await page.getByRole('button', { name: 'Show Ben’s tiles' }).click();
  await page.locator('.wstatus', { hasText: 'Ben, your turn' }).waitFor();

  // Ben ends the game: Ann wins, and the result is kept on this device.
  await page.getByRole('button', { name: /More/ }).click();
  await page.getByRole('button', { name: 'End game' }).click();
  await page.locator('dialog.sheet .btn.danger', { hasText: 'End game' }).click();
  await page.locator('dialog.sheet', { hasText: 'Ann won.' }).waitFor();
  await page.getByRole('button', { name: 'Home' }).click();
  await page.locator('.row', { hasText: 'Ann 12 · Ben 0' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Word Tiles: two friends play live, and the server checks every move', async () => {
  const a = await open('/words/');
  await a.page.getByRole('button', { name: /Play a friend online/ }).click();
  await a.page.getByText('Send this link to a friend').waitFor();
  const link = await a.page.getByRole('textbox', { name: 'Link to the game' }).inputValue();

  const b = await open('/words/');
  await b.page.goto(link);
  for (const o of [a, b]) await o.page.locator('.rack .rt').first().waitFor({ timeout: 15000 });

  // Whoever's turn it is makes a word with their own tiles.
  // The server tosses for who starts: one page asks for a word, the other waits.
  const starting = (o) => o.page.locator('.wstatus', { hasText: 'Make a word' });
  for (let i = 0; i < 60 && !(await starting(a).count()) && !(await starting(b).count()); i++) await a.page.waitForTimeout(250);
  const mover = (await starting(a).count()) ? a : b;
  const other = mover === a ? b : a;
  await other.page.locator('.wstatus', { hasText: 'Waiting for' }).waitFor();
  const p = await firstPlay(await rackLetters(mover.page));
  if (p) {
    await placeTiles(mover.page, p.placements);
    await mover.page.getByRole('button', { name: 'Play', exact: true }).click();
    // The other player sees it, and it's their turn.
    await other.page.locator('.moves .mv', { hasText: p.words[0].toUpperCase() }).waitFor();
    assert.equal(await other.page.locator('.wboard .tile').count(), p.placements.length);
  } else {
    // A rack with no word at all (rare): swap two tiles instead.
    await mover.page.getByRole('button', { name: /More/ }).click();
    await mover.page.getByRole('button', { name: 'Swap tiles' }).click();
    await mover.page.locator('.swap-rack .rt').nth(0).click();
    await mover.page.locator('.swap-rack .rt').nth(1).click();
    await mover.page.getByRole('button', { name: 'Swap 2' }).click();
    await other.page.locator('.moves .mv', { hasText: 'swapped 2 tiles' }).waitFor();
  }
  await other.page.locator('.wstatus', { hasText: 'Your turn' }).waitFor();

  // The server refuses a move the page would never send: a word that isn't one.
  const refusal = await other.page.evaluate(async () => {
    const room = location.hash.split('/')[1];
    const ws = new WebSocket(`ws://${location.host}/words/ws/${room}?playerId=${JSON.parse(localStorage.getItem('site.v1.household')).current}&name=x`);
    const next = (type) => new Promise((resolve) => ws.addEventListener('message', function on(e) {
      const m = JSON.parse(e.data);
      if (m.type === type) { ws.removeEventListener('message', on); resolve(m); }
    }));
    const { game, seat } = await next('state');
    const filled = game.board.findIndex(Boolean);
    const free = [filled + 13, filled + 26].filter((i) => i < 169 && !game.board[i]);
    const letters = game.racks[seat].filter((l) => l !== '?').slice(0, free.length);
    ws.send(JSON.stringify({ type: 'play', placements: free.slice(0, letters.length).map((i, k) => ({ i, l: 'q', b: false })) }));
    const err = await next('error');
    ws.close();
    return err.message;
  });
  assert.match(refusal, /not in the word list|not on your rack|join|gaps/);
  assert.equal(await other.page.locator('.moves .mv').count(), 1, 'nothing changed');

  // The other player resigns; the first player wins.
  await other.page.getByRole('button', { name: /More/ }).click();
  await other.page.getByRole('button', { name: 'Resign', exact: true }).click();
  await other.page.locator('dialog.sheet .btn.danger', { hasText: 'Resign' }).click();
  await mover.page.locator('dialog.sheet', { hasText: 'You won!' }).waitFor();
  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.context.close();
  await b.context.close();
});

test('Word Tiles: the guide explains the game with diagrams', async () => {
  const { context, page, errors } = await open('/words/#guide');
  await page.getByRole('heading', { name: 'How to play' }).waitFor();
  assert.equal(await page.locator('.guide-section').count(), 10);
  assert.ok(await page.locator('.diagram').count() >= 4);
  assert.equal(await page.locator('.value-table .tile').count(), 26);
  const credit = await page.locator('.credit a').getAttribute('href');
  assert.equal((await page.request.get(new URL(credit, page.url()).href)).status(), 200);
  await page.getByRole('button', { name: 'Play the computer' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.locator('.rack .rt').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
