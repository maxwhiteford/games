// End-to-end checks for households: players on a device, signing in, and the
// server refusing to let anyone act for another household's players.
// Run like site.e2e.mjs (npm run dev, then npm run test:e2e).
//
// Two tests change the local database directly (with wrangler), so they only
// run against `npm run dev` on this machine.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE);
const ROOT = fileURLToPath(new URL('..', import.meta.url));

let browser;
before(async () => {
  browser = await chromium.launch();
  // Wrong passwords count against an address for an hour: start each run afresh.
  if (LOCAL) try { sql('DELETE FROM login_failures'); } catch { /* a new database has no table yet */ }
});
after(async () => { await browser?.close(); });

async function open(path, { width = 390, height = 844 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[13]/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return { context, page, errors };
}

let households = 0;
const newUsername = () => `t${Date.now().toString(36)}${++households}${Math.random().toString(36).slice(2, 6)}`;

// Creates a household on the account page (which must be open).
async function createHousehold(page, { name, password = 'password123' } = {}) {
  if (name) await rename(page, name);
  const username = newUsername();
  await page.getByRole('textbox', { name: 'Choose a household username' }).fill(username);
  await page.getByRole('textbox', { name: 'Choose a password' }).fill(password);
  await page.getByRole('textbox', { name: 'Password again' }).fill(password);
  await page.getByRole('button', { name: 'Create household' }).click();
  await page.getByRole('heading', { name: username }).waitFor();
  return username;
}

async function rename(page, name) {
  await page.getByRole('button', { name: /^Rename / }).first().click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.locator('.player-row', { hasText: name }).waitFor();
}

async function signIn(page, username, password = 'password123') {
  await page.getByRole('textbox', { name: 'Household username', exact: true }).fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const household = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('site.v1.household')));
const sql = (command) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'chess_db', '--local', '--json', '--command', command], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));

test('a device’s first player gets the games saved so far, and players keep their games apart', async () => {
  // Wide enough for Sudoku to show its player chip.
  const { context, page, errors } = await open('/', { width: 430 });
  // A device that played before households: a Chess player and a Sudoku record.
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('chess.v1.player', JSON.stringify({ id: 'e2e-old-player-1', display_name: 'Ada', rating: 900 }));
    localStorage.setItem('sudoku.v1.stats', JSON.stringify({ easy: { played: 4, won: 4 } }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#who-people .who-opt.on', { hasText: 'Ada' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('u.e2e-old-player-1.sudoku.v1.stats')), '{"easy":{"played":4,"won":4}}');

  // Add a second player and play as them: Sudoku starts afresh for them.
  await page.getByRole('link', { name: 'Add a player' }).click();
  await page.getByRole('textbox', { name: 'New player’s name' }).fill('Bo');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.player-row', { hasText: 'Bo' }).waitFor();
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.locator('#who-people .who-opt', { hasText: 'Bo' }).click();
  await page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  assert.match(await page.locator('#who').textContent(), /Bo/);
  const bo = (await household(page)).current;
  assert.notEqual(bo, 'e2e-old-player-1');

  // A new player first sees the level picker, which offers to switch player.
  await page.getByRole('button', { name: 'Switch player', exact: true }).click();
  await Promise.all([page.waitForEvent('load'), page.locator('dialog .who-opt', { hasText: 'Ada' }).click()]);
  assert.match(await page.locator('#who').textContent(), /Ada/);
  // And from the game's own player chip.
  if (await page.locator('dialog[open]').count()) await page.getByRole('button', { name: /^Easy/ }).click();
  await page.locator('#who').click();
  await Promise.all([page.waitForEvent('load'), page.locator('dialog .who-opt', { hasText: 'Bo' }).click()]);
  assert.match(await page.locator('#who').textContent(), /Bo/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a household made on one device signs in on another, which can bring its own players', async () => {
  const a = await open('/account/');
  await a.page.getByRole('textbox', { name: 'New player’s name' }).fill('Cy');
  await a.page.getByRole('button', { name: 'Add', exact: true }).click();
  await a.page.locator('.player-row', { hasText: 'Cy' }).waitFor();
  const username = await createHousehold(a.page, { name: 'Dee' });
  const listA = (await household(a.page)).users.map((u) => u.name).sort();
  assert.deepEqual(listA, ['Cy', 'Dee']);

  // The second device has a player of its own, with a game saved.
  const b = await open('/account/');
  await rename(b.page, 'Eve');
  await b.page.evaluate(() => {
    const h = JSON.parse(localStorage.getItem('site.v1.household'));
    localStorage.setItem(`u.${h.current}.sudoku.v1.settings`, '{"checkAsYouGo":true}');
  });
  await signIn(b.page, username);
  const merge = b.page.locator('dialog', { hasText: 'Players on this device' });
  await merge.waitFor();
  await merge.getByRole('combobox', { name: 'What to do with Eve' }).selectOption('add');
  await merge.getByRole('button', { name: 'Done' }).click();
  await b.page.getByRole('heading', { name: username }).waitFor();
  await b.page.locator('.player-row', { hasText: 'Eve' }).waitFor();
  const hb = await household(b.page);
  assert.deepEqual(hb.users.map((u) => u.name).sort(), ['Cy', 'Dee', 'Eve']);
  const eve = hb.users.find((u) => u.name === 'Eve');
  assert.equal(await b.page.evaluate((id) => localStorage.getItem(`u.${id}.sudoku.v1.settings`), eve.id), '{"checkAsYouGo":true}');

  // The first device picks up the new player when it next checks.
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await a.page.locator('#who-people .who-opt', { hasText: 'Eve' }).waitFor();

  // Signing out leaves a fresh player on that device.
  await b.page.goto(BASE + '/account/', { waitUntil: 'networkidle' });
  await b.page.getByRole('button', { name: /Sign out on this device/ }).click();
  await b.page.locator('dialog').getByRole('button', { name: 'Sign out' }).click();
  await b.page.getByRole('heading', { name: 'Players on this device' }).waitFor();
  assert.equal((await household(b.page)).signedIn, false);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('five wrong passwords lock the household for a while', async () => {
  const { context, page } = await open('/account/');
  const username = await createHousehold(page);
  const login = (password) => page.request.post(BASE + '/account/api/login', { data: { username, password } });
  for (let i = 0; i < 5; i++) assert.equal((await login('wrong-password')).status(), 401);
  const locked = await login('password123');
  assert.equal(locked.status(), 429);
  assert.match((await locked.json()).error, /Try again in 15 minutes/);
  // A form posted from another site is refused.
  const form = await page.request.post(BASE + '/account/api/logout', { form: { x: '1' } });
  assert.equal(form.status(), 415);
  await context.close();
});

test('nobody can play as, or see the games of, another household’s player', async () => {
  const a = await open('/account/');
  await createHousehold(a.page, { name: 'Fay' });
  const fay = (await household(a.page)).current;
  const b = await open('/account/');
  await createHousehold(b.page);

  const finish = (page, playerId) => page.request.post(BASE + '/chess/api/game/ai/finish', {
    data: { gameId: crypto.randomUUID(), playerId, playerColor: 'w', result: '1-0', aiLevel: 1, pgn: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0' },
  });
  // Fay's own household can.
  const mine = await finish(a.page, fay);
  assert.equal(mine.status(), 200);
  assert.ok((await mine.json()).player.rating > 800);
  // Another household can't, and nor can someone signed out.
  assert.equal((await finish(b.page, fay)).status(), 403);
  const nobody = await browser.newContext();
  assert.equal((await nobody.request.post(BASE + '/chess/api/game/ai/finish', { data: { gameId: crypto.randomUUID(), playerId: fay, playerColor: 'w', result: '1-0' } })).status(), 403);
  assert.equal((await b.page.request.get(BASE + '/chess/api/games/' + fay)).status(), 403);
  assert.equal((await b.page.request.post(BASE + '/backgammon/api/game/ai/finish', { data: { gameId: crypto.randomUUID(), playerId: fay, won: true } })).status(), 403);
  // A player nobody has claimed plays as a guest: nothing is rated.
  const guest = await nobody.request.post(BASE + '/chess/api/game/ai/finish', { data: { gameId: crypto.randomUUID(), playerId: crypto.randomUUID(), playerColor: 'w', result: '1-0' } });
  assert.deepEqual(await guest.json(), { player: null, guest: true });

  // Fay is on her household's leaderboard; the other household's is empty of her.
  const own = await (await a.page.request.get(BASE + '/chess/api/leaderboard?household=1')).json();
  assert.deepEqual(own.leaderboard.map((p) => p.display_name), ['Fay']);
  const other = await (await b.page.request.get(BASE + '/chess/api/leaderboard?household=1')).json();
  assert.ok(!other.leaderboard.some((p) => p.id === fay));
  await nobody.close();
  await a.context.close();
  await b.context.close();
});

// Asks to join an online game, and gives the status of the answer (101: let in).
const joinRoom = (path, cookie) => new Promise((resolve, reject) => {
  const url = new URL(path, BASE);
  const req = (url.protocol === 'https:' ? https : http).request(url, {
    headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
  req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
  req.on('error', reject);
  req.end();
});

test('nobody can take another household’s seat in an online game', async () => {
  const { context, page } = await open('/account/');
  await createHousehold(page, { name: 'Gil' });
  const gil = (await household(page)).current;
  const own = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  for (const game of ['chess', 'backgammon']) {
    const seat = `/${game}/ws/${crypto.randomUUID()}?playerId=${gil}`;
    assert.equal(await joinRoom(seat), 403, `${game}: signed out`);
    assert.equal(await joinRoom(seat, 'games_session=%'), 403, `${game}: a cookie that can’t be decoded`);
    assert.equal(await joinRoom(seat, own), 101, `${game}: Gil`);
  }
  await context.close();
});

test('wrong passwords sent all at once still lock the household', async () => {
  const { context, page } = await open('/account/');
  const username = await createHousehold(page);
  const login = (password) => page.request.post(BASE + '/account/api/login', { data: { username, password } });
  const tries = (await Promise.all(Array.from({ length: 12 }, () => login('wrong-password')))).map((r) => r.status());
  assert.equal(tries.filter((s) => s === 401).length, 5, `only five were checked: ${tries}`);
  assert.equal(tries.filter((s) => s === 429).length, 7);
  assert.equal((await login('password123')).status(), 429);
  await context.close();
});

test('the right password on the last try signs in, and clears the count', async () => {
  const { context, page } = await open('/account/');
  const username = await createHousehold(page);
  const login = (password) => page.request.post(BASE + '/account/api/login', { data: { username, password } });
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) assert.equal((await login('wrong-password')).status(), 401);
    assert.equal((await login('password123')).status(), 200);
  }
  await context.close();
});

test('Chess: someone watching an online game can’t end it', async () => {
  const a = await open('/chess/');
  await a.page.locator('.offline-note', { hasText: 'Playing as a guest' }).waitFor();
  await a.page.getByRole('button', { name: /Play a friend/ }).click();
  await a.page.waitForURL(/#play\//);
  const b = await open('/chess/');
  await b.page.goto(a.page.url());
  await a.page.locator('.seat .turn', { hasText: 'Your move' }).waitFor({ timeout: 10000 });
  const c = await open('/chess/');
  await c.page.goto(a.page.url());
  await c.page.locator('.seat .turn', { hasText: 'Their move' }).waitFor({ timeout: 10000 });
  assert.equal(await c.page.getByRole('button', { name: 'Resign' }).count(), 0);
  assert.equal(await c.page.locator('.seat-name', { hasText: '(you)' }).count(), 0);
  // The players still can, and the one watching is told who won.
  await b.page.getByRole('button', { name: 'Resign' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await b.page.locator('dialog.sheet', { hasText: 'You lost' }).waitFor({ timeout: 10000 });
  await c.page.locator('dialog.sheet', { hasText: 'White wins' }).waitFor({ timeout: 10000 });
  for (const p of [a, b, c]) { assert.deepEqual(p.errors, []); await p.context.close(); }
});

test('Chess: an online game between guests is unrated', async () => {
  const a = await open('/chess/');
  await a.page.locator('.offline-note', { hasText: 'Playing as a guest' }).waitFor();
  await a.page.getByRole('button', { name: /Play a friend/ }).click();
  await a.page.waitForURL(/#play\//);
  const b = await open('/chess/');
  await b.page.goto(a.page.url());
  await a.page.locator('.seat .turn', { hasText: 'Your move' }).waitFor({ timeout: 10000 });
  await a.page.click('[data-sq="e2"]');
  await a.page.click('[data-sq="e4"]');
  await b.page.locator('.moves .mv', { hasText: 'e4' }).waitFor({ timeout: 10000 });
  await b.page.getByRole('button', { name: 'Resign' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  const won = a.page.locator('dialog.sheet', { hasText: 'You won' });
  await won.waitFor({ timeout: 10000 });
  assert.doesNotMatch(await won.textContent(), /Rating/);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('a player from before households keeps their rating when their household claims them', { skip: !LOCAL && 'needs the local database' }, async () => {
  const id = `e2e-anon-${Date.now().toString(36)}`;
  const t = Date.now();
  sql(`INSERT INTO players (id, display_name, rating, games_played, wins, created_at, updated_at) VALUES ('${id}', 'Old Name', 1234, 7, 7, ${t}, ${t})`);
  // Never claimed: not on the leaderboard.
  const { context, page, errors } = await open('/');
  let board = await (await page.request.get(BASE + '/chess/api/leaderboard')).json();
  assert.ok(!board.leaderboard.some((p) => p.id === id));

  await page.evaluate((pid) => {
    localStorage.clear();
    localStorage.setItem('chess.v1.player', JSON.stringify({ id: pid, display_name: 'Gus', rating: 1234 }));
  }, id);
  await page.goto(BASE + '/account/', { waitUntil: 'networkidle' });
  await createHousehold(page);
  await page.goto(BASE + '/chess/', { waitUntil: 'networkidle' });
  await page.locator('#identity .uc-extra', { hasText: '1234' }).waitFor();
  board = await (await page.request.get(BASE + '/chess/api/leaderboard')).json();
  assert.equal(board.leaderboard.find((p) => p.id === id)?.display_name, 'Gus');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a password reset by hand signs every device out and asks for a new password', { skip: !LOCAL && 'needs the local database' }, async () => {
  const a = await open('/account/');
  const username = await createHousehold(a.page);
  const out = execFileSync('node', ['scripts/reset-password.mjs', username, '--local'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const temp = out.match(/password is now\s+(\S+)/)[1];

  // The old session no longer works.
  assert.equal((await a.page.request.get(BASE + '/account/api/me')).status(), 401);
  await a.page.reload({ waitUntil: 'networkidle' });
  await a.page.getByRole('heading', { name: 'Players on this device' }).waitFor();

  await signIn(a.page, username, temp);
  const sheet = a.page.locator('dialog', { hasText: 'Choose a new password' });
  await sheet.waitFor();
  await sheet.getByRole('textbox', { name: 'Current password' }).fill(temp);
  await sheet.getByRole('textbox', { name: 'New password', exact: true }).fill('brand-new-pass');
  await sheet.getByRole('textbox', { name: 'New password again' }).fill('brand-new-pass');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await a.page.getByText('Password changed.').waitFor();
  const me = await (await a.page.request.get(BASE + '/account/api/me')).json();
  assert.equal(me.household.mustChange, false);
  assert.deepEqual(a.errors, []);
  await a.context.close();
});

// ---------- Saved games kept in step between devices ----------

// Two browsers signed in to the same new household, as its one player.
async function twoDevices() {
  const a = await open('/account/', { width: 430 });
  const username = await createHousehold(a.page, { name: 'Hal' });
  const b = await open('/account/', { width: 430 });
  await signIn(b.page, username);
  await b.page.getByRole('heading', { name: username }).waitFor();
  return { a, b, username };
}

// Starts an Easy Sudoku, and waits for it: leaving the page before the sheet
// has closed would leave no game behind.
async function startEasy(page) {
  await page.getByRole('button', { name: /^Easy/ }).click();
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.endsWith('.sudoku.v1.current')));
}

// Waits until the server has a saved key for the household (sent a few
// seconds after a save, or when the page is left).
async function onServer(page, game, key, check = (v) => v != null) {
  const end = Date.now() + 20000;
  for (;;) {
    const { items } = await (await page.request.get(BASE + '/account/api/data?since=0')).json();
    const it = items.find((x) => x.game === game && (typeof key === 'function' ? key(x.key) : x.key === key) && check(JSON.parse(x.value)));
    if (it && check(JSON.parse(it.value))) return JSON.parse(it.value);
    if (Date.now() > end) throw new Error(`${game} ${key} never reached the server`);
    await page.waitForTimeout(500);
  }
}

// Squares are counted as they are on the page, which is box by box. A saved
// game keeps them row by row: this gives a square's place there.
const savedAt = (i) => {
  const box = Math.floor(i / 9), k = i % 9;
  return (Math.floor(box / 3) * 3 + Math.floor(k / 3)) * 9 + (box % 3) * 3 + (k % 3);
};
const sudokuCell = (page, i) => page.locator('.board .cell').nth(i);
const firstEmpty = (page) => page.locator('.board .cell').evaluateAll((cs) => cs.findIndex((c) => !/given/.test(c.getAttribute('aria-label')) && /empty/.test(c.getAttribute('aria-label'))));

test('a Sudoku started on one device carries on on another', async () => {
  const { a, b } = await twoDevices();
  await a.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  await startEasy(a.page);
  const i = await firstEmpty(a.page);
  await sudokuCell(a.page, i).click();
  await a.page.getByRole('button', { name: '7', exact: true }).click();
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' }); // leaving sends it
  await onServer(a.page, 'sudoku.v1', 'current', (g) => g.values?.[savedAt(i)] === 7);

  await b.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  assert.equal(await b.page.locator('dialog[open]').count(), 0, 'no level picker: the game carries on');
  assert.match(await sudokuCell(b.page, i).getAttribute('aria-label'), /7/);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('a game changed on two devices out of step asks which to keep', async () => {
  const { a, b } = await twoDevices();
  await a.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  await startEasy(a.page);
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'sudoku.v1', 'current');
  await b.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  await a.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });

  // Both play the same square while offline: A puts a 3, B a 5.
  const i = await firstEmpty(a.page);
  for (const [o, d] of [[a, '3'], [b, '5']]) {
    await o.context.setOffline(true);
    await sudokuCell(o.page, i).click();
    await o.page.getByRole('button', { name: d, exact: true }).click();
  }
  await a.context.setOffline(false);
  await a.page.reload({ waitUntil: 'networkidle' });
  await onServer(a.page, 'sudoku.v1', 'current', (g) => g.values?.[savedAt(i)] === 3);
  await b.context.setOffline(false);
  await b.page.reload();
  const ask = b.page.locator('dialog', { hasText: 'Which Sudoku game?' });
  await ask.waitFor();
  await ask.getByRole('button', { name: 'Keep the other device’s' }).click();
  await b.page.waitForFunction((n) => /\b3\b/.test(document.querySelectorAll('.board .cell')[n]?.getAttribute('aria-label')), i, { timeout: 15000 });
  assert.deepEqual(a.errors, []);
  await a.context.close();
  await b.context.close();
});

test('a Sudoku only left open on a second device takes the first one’s moves without asking', async () => {
  const { a, b } = await twoDevices();
  await a.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  await startEasy(a.page);
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'sudoku.v1', 'current');

  // B has it open with the clock running, then loses its connection.
  await b.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  await b.context.setOffline(true);
  await b.page.waitForFunction(() => {
    const k = Object.keys(localStorage).find((x) => /^u\..*\.sudoku\.v1\.current$/.test(x));
    return JSON.parse(localStorage.getItem(k)).elapsed >= 5;
  }, null, { timeout: 15000 });

  await a.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  const i = await firstEmpty(a.page);
  await sudokuCell(a.page, i).click();
  await a.page.getByRole('button', { name: '3', exact: true }).click();
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'sudoku.v1', 'current', (g) => g.values?.[savedAt(i)] === 3);

  await b.context.setOffline(false);
  await b.page.waitForFunction((n) => /\b3\b/.test(document.querySelectorAll('.board .cell')[n]?.getAttribute('aria-label')), i, { timeout: 15000 });
  assert.equal(await b.page.locator('dialog[open]').count(), 0, 'nothing to ask');
  await a.context.close();
  await b.context.close();
});

test('Chess against the computer resumes on another device, and settings follow the player', async () => {
  const { a, b } = await twoDevices();
  await a.page.goto(BASE + '/chess/', { waitUntil: 'networkidle' });
  await a.page.getByRole('button', { name: /Play the computer/ }).click();
  await a.page.getByRole('button', { name: /White/ }).click();
  await a.page.click('[data-sq="e2"]');
  await a.page.click('[data-sq="e4"]');
  await a.page.waitForFunction(() => document.querySelectorAll('.moves .mv')[1]?.textContent, null, { timeout: 15000 });
  await a.page.goto(BASE + '/nonogram/', { waitUntil: 'networkidle' });
  await a.page.getByRole('button', { name: 'Menu' }).click();
  await a.page.locator('dialog').getByRole('button', { name: /Settings/ }).click();
  const timer = a.page.locator('dialog').getByRole('checkbox').last();
  const wasOn = await timer.isChecked();
  await timer.click();
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'chess.v1', 'ai', (g) => /e4/.test(g.pgn));
  await onServer(a.page, 'nonogram.v1', 'settings');

  await b.page.goto(BASE + '/chess/', { waitUntil: 'networkidle' });
  await b.page.getByRole('button', { name: 'Resume' }).click();
  await b.page.locator('.moves .mv', { hasText: 'e4' }).waitFor();
  await b.page.goto(BASE + '/nonogram/', { waitUntil: 'networkidle' });
  await b.page.getByRole('button', { name: 'Menu' }).click();
  await b.page.locator('dialog').getByRole('button', { name: /Settings/ }).click();
  assert.equal(await b.page.locator('dialog').getByRole('checkbox').last().isChecked(), !wasOn);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

// ---------- Household players on one device ----------

test('Backgammon on one device between two household players counts towards both ratings', async () => {
  const { context, page, errors } = await open('/account/');
  await page.getByRole('textbox', { name: 'New player’s name' }).fill('Kit');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.player-row', { hasText: 'Kit' }).waitFor();
  await createHousehold(page, { name: 'Jo' });
  const { users, current } = await household(page);
  const jo = users.find((u) => u.name === 'Jo'), kit = users.find((u) => u.name === 'Kit');
  assert.equal(current, jo.id);

  await page.goto(BASE + '/backgammon/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Two players, this device/ }).click();
  // Jo is playing, so Jo is White, and the household's next player is Black.
  assert.equal(await page.getByRole('combobox', { name: 'White' }).inputValue(), jo.id);
  assert.equal(await page.getByRole('combobox', { name: 'Black' }).inputValue(), kit.id);
  await page.getByText('counts towards both their ratings').waitFor();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: 'Roll to start' }).click();
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
  const result = page.locator('dialog.sheet', { hasText: 'Ratings:' });
  await result.waitFor();
  assert.match(await result.textContent(), /Jo [+-]\d+, now \d+ · Kit [+-]\d+, now \d+/);
  await result.getByRole('button', { name: 'Home' }).click();

  // Both have played one rated game; the history shows it.
  const { leaderboard } = await (await page.request.get(BASE + '/backgammon/api/leaderboard?household=1')).json();
  assert.deepEqual(leaderboard.map((p) => [p.display_name, p.games_played]).sort(), [['Jo', 1], ['Kit', 1]]);
  await page.locator('.row', { hasText: 'v Kit' }).filter({ hasText: 'resigned' }).waitFor();

  // Someone from outside the household can't be rated against.
  const res = await page.request.post(BASE + '/backgammon/api/game/local/finish', {
    data: { gameId: 'e2e-local-forged-1', players: [jo.id, 'someone-elses-player'], winner: 0, points: 1 },
  });
  assert.equal(res.status(), 403);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Word Tiles on one device saves the result for each household player who played', async () => {
  const { context, page, errors } = await open('/account/');
  await page.getByRole('textbox', { name: 'New player’s name' }).fill('Lu');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.player-row', { hasText: 'Lu' }).waitFor();
  await rename(page, 'Mo');
  const { users } = await household(page);
  const lu = users.find((u) => u.name === 'Lu');
  await page.goto(BASE + '/words/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Players on this device/ }).click();
  await page.getByRole('radio', { name: '2 players' }).click();
  assert.equal(await page.getByRole('combobox', { name: 'Player 2' }).inputValue(), lu.id);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /^Show Mo/ }).click();
  await page.getByRole('button', { name: /^More/ }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'End game' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'End game' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Play again' }).waitFor();
  const results = await page.evaluate((id) => JSON.parse(localStorage.getItem(`u.${id}.words.v1.results`)), lu.id);
  assert.deepEqual(results?.[0]?.names, ['Mo', 'Lu']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Chess: coming back to an online game that has ended says so', async () => {
  const a = await open('/chess/');
  await a.page.locator('.offline-note', { hasText: 'Playing as a guest' }).waitFor();
  await a.page.getByRole('button', { name: /Play a friend/ }).click();
  await a.page.waitForURL(/#play\//);
  const link = a.page.url();
  const b = await open('/chess/');
  await b.page.goto(link);
  await a.page.locator('.seat .turn', { hasText: 'Your move' }).waitFor({ timeout: 10000 });
  await a.page.goto(BASE + '/chess/'); // A leaves, and B resigns
  await b.page.getByRole('button', { name: 'Resign' }).click();
  await b.page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
  await b.page.locator('dialog.sheet', { hasText: 'You lost' }).waitFor({ timeout: 10000 });
  await a.page.goto(link);
  await a.page.reload();
  await a.page.locator('dialog.sheet', { hasText: 'You won' }).waitFor({ timeout: 10000 });
  assert.equal(await a.page.locator('.seat .turn:visible').count(), 0, 'nobody’s move');
  for (const p of [a, b]) { assert.deepEqual(p.errors, []); await p.context.close(); }
});

test('a made-up win against the computer isn’t rated', async () => {
  const { context, page } = await open('/account/');
  await createHousehold(page);
  const playerId = (await household(page)).current;
  const finish = (game, data) => page.request.post(BASE + `/${game}/api/game/ai/finish`, { data: { gameId: crypto.randomUUID(), playerId, ...data } });
  for (const pgn of [undefined, '', '1. e4 e5', '1. Qh7# 1-0']) {
    assert.equal((await finish('chess', { playerColor: 'w', result: '1-0', pgn })).status(), 422, String(pgn));
  }
  const opening = { type: 'opening', white: 6, black: 1, ties: [], player: 0 };
  for (const log of [[], [opening], [opening, { type: 'resign', player: 1 }]]) {
    assert.equal((await finish('backgammon', { playerSide: 0, won: true, points: 3, log })).status(), 422);
  }
  // Claiming a win in a game that was resigned records what happened.
  const res = await finish('backgammon', { playerSide: 0, won: true, points: 192, log: [opening, { type: 'resign', player: 0 }] });
  const { player } = await res.json();
  assert.deepEqual([player.games_played, player.wins, player.losses, player.points_lost], [1, 0, 1, 1]);
  const { leaderboard } = await (await page.request.get(BASE + '/chess/api/leaderboard?household=1')).json();
  assert.equal(leaderboard[0].games_played, 0);
  // The player is told, and it isn't sent again and again.
  await page.route('**/api/game/ai/finish', (r) => r.fulfill({ status: 422, body: '{}' }));
  await page.goto(BASE + '/chess/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Play the computer/ }).click();
  await page.locator('dialog').getByRole('button', { name: 'White' }).click();
  await page.getByRole('button', { name: 'Resign' }).click();
  await page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
  await page.getByText('This game couldn’t be added to your rating.').waitFor();
  await context.close();
});

for (const game of ['chess', 'backgammon']) {
  test(`${game}: a result the server couldn’t take is sent again, and counts once`, async () => {
    const { context, page } = await open('/account/');
    await createHousehold(page);
    await page.route('**/api/game/ai/finish', (r) => r.fulfill({ status: 500, body: '{}' }));
    await page.goto(BASE + `/${game}/`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Play the computer/ }).click();
    if (game === 'chess') await page.locator('dialog').getByRole('button', { name: 'White' }).click();
    else if (await page.locator('dialog[open]').count()) await page.locator('dialog[open] button.primary').click();
    await page.getByRole('button', { name: 'Resign' }).click();
    await page.locator('dialog.sheet').getByRole('button', { name: 'Resign' }).click();
    const result = page.locator('dialog.sheet', { hasText: 'couldn’t be updated just now' });
    await result.waitFor();
    const saved = () => page.evaluate((g) => JSON.parse(localStorage.getItem(`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.${g}.v1.pending`)), game);
    const [body] = await saved();
    assert.ok(game === 'chess' ? body.pgn : body.log?.length, 'the server gets the moves to check');
    await page.goto(BASE + `/${game}/`, { waitUntil: 'networkidle' });
    assert.equal((await saved()).length, 1, 'still failing, still waiting');
    await page.unroute('**/api/game/ai/finish');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText('A finished game has been added to your rating.').waitFor();
    assert.deepEqual(await saved(), []);
    // Sent twice more at once, as from two tabs.
    await Promise.all([0, 1].map(() => page.request.post(BASE + `/${game}/api/game/ai/finish`, { data: body })));
    const { leaderboard } = await (await page.request.get(BASE + `/${game}/api/leaderboard?household=1`)).json();
    assert.deepEqual(leaderboard.map((p) => [p.games_played, p.losses]), [[1, 1]]);
    assert.ok(leaderboard[0].rating < 800);
    await context.close();
  });
}

// ---------- This device's own players, and new ones elsewhere ----------

// Puts a drawing in a player's own drawings, as Drawing saves it.
const addDrawing = (page, player, id) => page.evaluate(async ([p, d]) => {
  const { openStore } = await import('/drawing/js/store.js');
  const { drawingsDb } = await import('/account/household.js');
  const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
  const blob = await new Promise((r) => canvas.toBlob(r));
  await (await openStore(drawingsDb(p))).save({ id: d, createdAt: 1, updatedAt: 1, shape: 'square', width: 40, height: 40, colours: [], thumb: blob }, blob);
}, [player, id]);
const addPlayer = async (page, name) => {
  await page.getByRole('textbox', { name: 'New player’s name' }).fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.player-row', { hasText: name }).waitFor();
  return (await household(page)).users.find((u) => u.name === name).id;
};

test('signing in: “same person” brings their drawings, and players left out can still join, or come back', async () => {
  const a = await open('/account/');
  const username = await createHousehold(a.page, { name: 'Ida' });
  const ida = (await household(a.page)).current;

  const b = await open('/account/');
  await rename(b.page, 'Oz');
  const oz = (await household(b.page)).current;
  const [local, lee] = [await addPlayer(b.page, 'Ida'), await addPlayer(b.page, 'Lee')];
  await addDrawing(b.page, local, 'ida-drawing');
  for (const id of [oz, lee]) await b.page.evaluate((x) => localStorage.setItem(`u.${x}.sudoku.v1.settings`, '{"x":1}'), id);
  await signIn(b.page, username);
  const merge = b.page.locator('dialog', { hasText: 'Players on this device' });
  await merge.waitFor();
  assert.equal(await merge.getByRole('combobox', { name: 'What to do with Ida' }).inputValue(), ida, 'the same name is suggested');
  await merge.getByRole('combobox', { name: 'What to do with Oz' }).selectOption('leave');
  await merge.getByRole('combobox', { name: 'What to do with Lee' }).selectOption('leave');
  await merge.getByRole('button', { name: 'Done' }).click();
  await b.page.getByText('Oz, Lee: not in this household').waitFor();

  // Lee joins after all.
  await b.page.getByRole('button', { name: 'Add to the household' }).click();
  await merge.getByRole('combobox', { name: 'What to do with Oz' }).selectOption('leave');
  await merge.getByRole('button', { name: 'Done' }).click();
  await b.page.getByText('Oz: not in this household').waitFor();
  await b.page.locator('.player-row', { hasText: 'Lee' }).waitFor();

  await b.page.goto(BASE + '/drawing/', { waitUntil: 'networkidle' });
  assert.equal((await household(b.page)).current, ida);
  await b.page.locator('.card').first().waitFor();
  assert.equal(await b.page.locator('.card').count(), 1);

  await b.page.goto(BASE + '/account/', { waitUntil: 'networkidle' });
  await b.page.getByRole('button', { name: /Sign out on this device/ }).click();
  await b.page.locator('dialog').getByRole('button', { name: 'Sign out' }).click();
  await b.page.getByRole('heading', { name: 'Players on this device' }).waitFor();
  assert.deepEqual((await household(b.page)).users, [{ id: oz, name: 'Oz' }]);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('a player added on one device brings their games to another that opens a game first', async () => {
  const { a, b } = await twoDevices();
  const nia = await addPlayer(a.page, 'Nia');
  await a.page.evaluate((id) => localStorage.setItem(`u.${id}.nonogram.v1.settings`, '{"mark":1}'), nia);
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'nonogram.v1', 'settings');
  await b.page.goto(BASE + '/sudoku/', { waitUntil: 'networkidle' });
  assert.equal(await b.page.evaluate((id) => localStorage.getItem(`u.${id}.nonogram.v1.settings`), nia), '{"mark":1}');
  await a.context.close();
  await b.context.close();
});

test('saves made after a player is removed still reach other devices', async () => {
  const { context, page } = await open('/account/');
  await createHousehold(page, { name: 'Pat' });
  const pat = (await household(page)).current;
  const lou = await addPlayer(page, 'Lou');
  const put = async (player, key) => (await (await page.request.post(BASE + '/account/api/data', { data: { items: [{ player, game: 'sudoku.v1', key, value: '1', version: 0 }] } })).json()).results[0];
  const since = async (cursor) => (await page.request.get(BASE + `/account/api/data?since=${cursor}`)).json();
  assert.ok((await put(pat, 'settings')).ok);
  for (const key of ['settings', 'stats', 'played']) assert.ok((await put(lou, key)).ok);
  const { cursor } = await since(0); // another device has seen everything
  assert.equal((await page.request.delete(BASE + `/account/api/users/${lou}`, { data: {} })).status(), 200);
  assert.ok((await put(pat, 'stats')).ok);
  assert.deepEqual((await since(cursor)).items.map((x) => x.key), ['stats']);
  await context.close();
});

test('a Hangman clash is left alone in Hangman, and asked about on the home page', async () => {
  const { a, b } = await twoDevices();
  const id = (await household(a.page)).current;
  const key = `u.${id}.hangman.v1.current`;
  const game = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k))?.id, key);
  // Each device has its own game, as if played while apart (set from a page that doesn’t sync).
  for (const o of [a, b]) await o.page.goto(BASE + '/icons/favicon.svg', { waitUntil: 'load' });
  await a.page.evaluate((k) => localStorage.setItem(k, '{"id":"from-a"}'), key);
  await b.page.evaluate((k) => localStorage.setItem(k, '{"id":"from-b"}'), key);
  await a.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'hangman.v1', 'current');
  await b.page.goto(BASE + '/tug/', { waitUntil: 'networkidle' });
  assert.equal(await game(b.page), 'from-b');
  assert.equal((await onServer(b.page, 'hangman.v1', 'current')).id, 'from-a', 'the other device’s is safe too');
  await b.page.goto(BASE + '/');
  const ask = b.page.locator('dialog', { hasText: 'Which Hangman game?' });
  await ask.waitFor();
  await ask.getByRole('button', { name: 'Keep the other device’s' }).click();
  await b.page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).id === 'from-a', key);
  await a.context.close();
  await b.context.close();
});

test('a save that is too big is refused on its own', async () => {
  const { context, page } = await open('/account/');
  await createHousehold(page);
  const player = (await household(page)).current;
  const item = (key, value) => ({ player, game: 'sudoku.v1', key, value, version: 0 });
  const res = await page.request.post(BASE + '/account/api/data', { data: { items: [item('stats', JSON.stringify('é'.repeat(800000))), item('settings', '{}')] } });
  const { results } = await res.json();
  assert.ok(results[0].error);
  assert.equal(results[1].ok, true);
  const big = await page.request.post(BASE + '/account/api/data', { data: { items: [item('played', JSON.stringify('x'.repeat(900000)))] } });
  assert.equal((await big.json()).results[0].ok, true, 'as long as the longest Hangman history');
  await context.close();
});

// ---------- Hangman and Drawing on every device ----------

test('Hangman’s scores follow the player to another device', async () => {
  const { a, b } = await twoDevices();
  const id = (await household(a.page)).current;
  // A game finished on device A (as Hangman saves it).
  await a.page.evaluate((key) => localStorage.setItem(key, JSON.stringify([{ id: 'e2e-hm-1', t: 1, mode: 'circle', players: ['x'], rounds: 1, scores: [3], winners: [0] }])), `u.${id}.hangman.v1.games`);
  await a.page.goto(BASE + '/hangman/', { waitUntil: 'networkidle' });
  await onServer(a.page, 'hangman.v1', 'games');
  await b.page.goto(BASE + '/hangman/', { waitUntil: 'networkidle' });
  const games = await b.page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `u.${id}.hangman.v1.games`);
  assert.equal(games?.[0]?.id, 'e2e-hm-1');
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});

test('a drawing made on one device appears on another, and deleting it deletes it there too', async () => {
  const { a, b } = await twoDevices();
  await a.page.goto(BASE + '/drawing/', { waitUntil: 'networkidle' });
  await a.page.getByRole('button', { name: 'New drawing', exact: true }).click();
  await a.page.locator('.draw[data-ready="true"]').waitFor();
  const box = await a.page.locator('canvas.live').boundingBox();
  await a.page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
  await a.page.mouse.down();
  await a.page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 12 });
  await a.page.mouse.up();
  await a.page.locator('.status[data-kind="saved"]').waitFor({ timeout: 5000 });
  await a.page.getByRole('button', { name: 'Back to my drawings', exact: true }).click(); // closing it sends it
  const entry = await onServer(a.page, 'drawing.v1', (k) => k.startsWith('pic.'), (v) => v && !v.deleted);

  await b.page.goto(BASE + '/drawing/', { waitUntil: 'networkidle' });
  await b.page.locator('.card').first().waitFor({ timeout: 15000 });
  assert.equal(await b.page.locator('.card').count(), 1);
  assert.ok(await b.page.locator('.card img').first().getAttribute('src'), 'with its picture');

  // Delete it on A: it goes from B the next time B looks.
  await a.page.getByRole('button', { name: /^Options for drawing/ }).click();
  await a.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await a.page.getByRole('button', { name: 'Yes, delete it' }).click();
  await onServer(a.page, 'drawing.v1', `pic.${entry.id}`, (v) => v?.deleted);
  await b.page.reload({ waitUntil: 'networkidle' });
  await b.page.locator('.card').first().waitFor({ state: 'detached', timeout: 15000 });
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  await a.context.close();
  await b.context.close();
});
