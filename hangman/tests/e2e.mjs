// End-to-end checks in a real browser (Playwright + Chromium).
// Run from the hangman folder:  node tests/e2e.mjs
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
const BASE = `http://127.0.0.1:${server.address().port}/hangman/`;

const browser = await chromium.launch();
const results = [];

async function scenario(name, fn, { serviceWorkers = 'block', viewport = { width: 390, height: 844 } } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(BASE);
    await fn(page, context);
    assert.deepEqual(errors, [], 'no errors in the page');
    results.push([name, 'ok']);
  } catch (e) {
    results.push([name, `FAILED: ${e.message.split('\n')[0]}`]);
    await page.screenshot({ path: `/tmp/hangman-e2e-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}

// Saved under the household's current player (see account/household.js).
const KEY = "`u.${JSON.parse(localStorage.getItem('site.v1.household')).current}.hangman.v1.`";
const current = (page) => page.evaluate(`JSON.parse(localStorage.getItem(${KEY} + 'current'))`);
const stored = (page, key) => page.evaluate(`JSON.parse(localStorage.getItem(${KEY} + ${JSON.stringify(key)}) || 'null')`);
const text = (page) => page.locator('#app').innerText();

/** Guess letters on the game screen; `solve` guesses the word itself. */
async function play(page, { solve = true, letters = '' } = {}) {
  const turn = (await current(page)).turn;
  const keys = solve ? [...new Set(turn.word)] : [...letters];
  for (const l of keys) {
    const key = page.locator(`[data-key="key-${l}"]:not([disabled])`);
    if (await key.count()) await key.click();
  }
  return turn.word;
}

async function addFriends(page, names) {
  await page.getByRole('button', { name: 'Play with friends' }).click();
  for (let i = 0; i < names.length; i++) {
    if (i >= 2) await page.getByRole('button', { name: 'Add a player' }).click();
    await page.fill(`[data-key="name-${i}"]`, names[i]);
  }
}

async function writeWord(page, word) {
  await page.locator('.pass-go button').click();
  await page.fill('[data-key="secret-word"]', word);
  await page.getByRole('button', { name: 'Lock it in' }).click();
}

// ---------------------------------------------------------------------------

await scenario('Word Circle, 3 players, full game', async (page) => {
  await addFriends(page, ['Max', 'Sam', 'Ava']);
  await page.getByRole('button', { name: 'Fewer rounds' }).click(); // 2 rounds
  await page.getByRole('button', { name: 'Start the game' }).click();
  for (let round = 1; round <= 2; round++) {
    for (const w of ['TIGER', 'APPLE', 'ROCKET']) await writeWord(page, w);
    for (let g = 0; g < 3; g++) {
      assert.match(await text(page), /Time to guess/);
      await page.locator('.pass-go button').click();
      if (g === 1) await play(page, { solve: false, letters: 'QXJZVWBMFH' }); // lose
      else await play(page);
      await page.getByRole('button', { name: 'See how you did' }).click();
      await page.locator('.btn.next').click();
    }
    assert.match(await text(page), round === 2 ? /Final scores/ : /Scores so far/);
    await page.locator('.scores .btn.primary').click();
  }
  assert.match(await text(page), /win/);
  const games = await stored(page, 'games');
  assert.equal(games.length, 1);
  const log = await stored(page, 'log');
  assert.equal(log.length, 6, 'six words guessed in two rounds');
  // Everyone writes for someone else, never themselves.
  assert.ok(log.every((e) => e.setter !== e.guesser));
  await page.getByRole('button', { name: 'Back to home' }).click();
  assert.equal(await current(page), null);
});

await scenario('Word Boss: boss scores nothing', async (page) => {
  await addFriends(page, ['Max', 'Sam', 'Ava']);
  await page.getByRole('button', { name: /Word Boss/ }).click();
  assert.equal(await page.locator('.stepper output').innerText(), '3');
  await page.getByRole('button', { name: 'Fewer rounds' }).click();
  await page.getByRole('button', { name: 'Fewer rounds' }).click();
  await page.getByRole('button', { name: 'Start the game' }).click();
  assert.match(await text(page), /Word Boss/);
  await writeWord(page, 'GIRAFFE');
  for (let g = 0; g < 2; g++) {
    await page.locator('.pass-go button').click();
    assert.equal((await current(page)).turn.word, 'GIRAFFE');
    await play(page);
    await page.getByRole('button', { name: 'See how you did' }).click();
    await page.locator('.btn.next').click();
  }
  await page.getByRole('button', { name: 'See who won' }).click();
  const game = (await stored(page, 'games'))[0];
  const players = await stored(page, 'players');
  const max = players.find((p) => p.name === 'Max');
  assert.equal(game.scores[max.id], 0, 'the boss gets no stars');
  assert.match(await text(page), /Sam and Ava win!|Ava and Sam win!/);
});

await scenario('Solo streak and stickers', async (page) => {
  await page.getByRole('button', { name: 'Play on my own' }).click();
  await page.fill('[data-key="solo-name"]', 'Leo');
  await page.getByRole('button', { name: 'Easy' }).click();
  await page.getByRole('button', { name: /Let’s go/ }).click();
  await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  assert.match(await text(page), /1 in a row!/);
  await page.getByRole('button', { name: 'Next word' }).click();
  const second = await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  assert.match(await text(page), /2 in a row!/);
  const log = await stored(page, 'log');
  assert.equal(log.length, 2);
  assert.notEqual(log[0].word, second, 'no repeat word straight away');
  await page.getByRole('button', { name: 'Back to home' }).click();
  // Leo is remembered for next time.
  await page.getByRole('button', { name: 'Play on my own' }).click();
  assert.match(await page.getByRole('button', { name: /Let’s go/ }).innerText(), /Leo/);
});

await scenario('Carry on a saved game after closing the app', async (page) => {
  await addFriends(page, ['Max', 'Sam']);
  await page.getByRole('button', { name: 'Start the game' }).click();
  await writeWord(page, 'PIZZA');
  await page.reload();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Carry on your game\?/);
  assert.match(await dialog.innerText(), /Next up: Sam, writing a word for Max/);
  await page.getByRole('button', { name: 'Carry on' }).click();
  assert.match(await text(page), /Pass the phone to\s+Sam/);
  // A solo game in the middle of a word comes back to the board.
  await page.evaluate(`localStorage.removeItem(${KEY} + 'current')`);
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Play on my own' }).click();
  await page.getByRole('button', { name: /Let’s go/ }).click();
  await play(page, { solve: false, letters: 'Q' });
  await page.reload();
  await page.getByRole('button', { name: 'Carry on' }).click();
  assert.equal(await page.locator('.key.wrong').count(), (await current(page)).turn.word.includes('Q') ? 0 : 1);
});

await scenario('Pause, back button and quitting', async (page) => {
  await addFriends(page, ['Max', 'Sam']);
  await page.getByRole('button', { name: 'Start the game' }).click();
  await writeWord(page, 'CAT');
  await writeWord(page, 'DOG');
  await page.locator('.pass-go button').click();
  await play(page);
  await page.goBack(); // the device back button pauses instead of leaving
  await page.getByRole('dialog').waitFor();
  assert.match(await page.getByRole('dialog').innerText(), /Paused/);
  assert.ok(await page.locator('#app.blurred').count(), 'board is blurred while paused');
  await page.getByRole('button', { name: 'Quit game' }).click();
  assert.match(await page.getByRole('alertdialog').innerText(), /Stars from this game won’t count/);
  await page.getByRole('button', { name: 'Yes, quit' }).click();
  assert.equal(await current(page), null);
  assert.equal((await stored(page, 'log')).length, 0, 'quitting removes that game’s stars');
  assert.match(await text(page), /Play with friends/);
});

await scenario('Grown-ups gate and classic picture', async (page) => {
  await page.getByRole('button', { name: 'Settings for grown-ups' }).click();
  const hold = page.getByRole('button', { name: /Hold to unlock/ });
  const box = await hold.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
  assert.match(await text(page), /Grown-ups only/, 'a short press does not unlock');
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();
  assert.match(await text(page), /Game picture/);
  await page.getByRole('button', { name: /Classic/ }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  assert.equal((await page.locator('h1').innerText()).replace(/\s/g, ''), 'Hangman');
  assert.equal(await page.title(), 'Hangman');
  await page.getByRole('button', { name: 'Play on my own' }).click();
  await page.fill('[data-key="solo-name"]', 'Mia');
  await page.getByRole('button', { name: /Let’s go/ }).click();
  const word = (await current(page)).turn.word;
  const wrong = 'QZXJKVWY'.split('').filter((l) => !word.includes(l)).slice(0, 2).join('');
  await play(page, { solve: false, letters: wrong });
  assert.match(await page.locator('.status').innerText(), new RegExp(`Uh-oh! No ${wrong[1]} in this word`));
  assert.equal(await page.locator('.lives span').innerText(), 'tries');
  assert.equal(await page.locator('.lives b').innerText(), '4');
});

await scenario('Classic with the gallows built too: 10 tries, 6 stars at most', async (page) => {
  await page.getByRole('button', { name: 'Settings for grown-ups' }).click();
  const hold = page.getByRole('button', { name: /Hold to unlock/ });
  const box = await hold.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();
  assert.equal(await page.getByRole('button', { name: /Build the gallows too/ }).count(), 0, 'only offered for Classic');
  await page.getByRole('button', { name: /Classic/ }).click();
  await page.getByRole('button', { name: /Build the gallows too/ }).click();
  assert.equal((await stored(page, 'settings')).buildGallows, true);
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Play on my own' }).click();
  await page.fill('[data-key="solo-name"]', 'Zoe');
  await page.getByRole('button', { name: /Let’s go/ }).click();
  const wrongFor = (word, n) => 'ZQXJKVWYBFGHMPUDCLNORSTEAI'.split('').filter((l) => !word.includes(l)).slice(0, n).join('');
  let word = (await current(page)).turn.word;
  assert.equal(await page.locator('.lives b').innerText(), '10');
  await play(page, { solve: false, letters: wrongFor(word, 4) });
  assert.equal(await page.locator('.lives b').innerText(), '6');
  assert.match(await page.locator('.fig svg').getAttribute('aria-label'), /0 of 6 parts drawn/);
  await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  assert.match(await text(page), /\+6\s*stars/);

  await page.getByRole('button', { name: 'Next word' }).click();
  word = (await current(page)).turn.word;
  await play(page, { solve: false, letters: wrongFor(word, 5) });
  assert.match(await page.locator('.fig svg').getAttribute('aria-label'), /1 of 6 parts drawn/);
  await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  assert.match(await text(page), /\+5\s*stars/);
  assert.deepEqual((await stored(page, 'log')).map((e) => e.stars), [6, 5]);
});

await scenario('Tablet landscape layouts', async (page) => {
  assert.equal(await page.locator('.home').evaluate((el) => getComputedStyle(el).display), 'grid');
  await addFriends(page, ['Max', 'Sam']);
  await page.getByRole('button', { name: 'Start the game' }).click();
  assert.match(await text(page), /Pass the tablet to/);
  await writeWord(page, 'MOON');
  await writeWord(page, 'STAR');
  await page.locator('.pass-go button').click();
  await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  await page.locator('.btn.next').click();
  await page.locator('.pass-go button').click();
  await play(page);
  await page.getByRole('button', { name: 'See how you did' }).click();
  await page.locator('.btn.next').click();
  await page.getByRole('button', { name: 'Finish the game now' }).click();
  await page.getByRole('button', { name: 'Back to home' }).click();
  await page.getByRole('button', { name: 'Leaderboard' }).click();
  assert.ok(await page.locator('.lb-panel').isVisible(), 'history shows beside the list');
}, { viewport: { width: 1180, height: 820 } });

await scenario('Works offline after the first visit', async (page, context) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'page is controlled');
  const cached = await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('site-hangman-')));
  assert.equal(cached.length, 1);
  // Opening the page again, now served by the offline copy, must work online too.
  await page.reload();
  assert.match(await text(page), /Play on my own/);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Play on my own' }).click();
  await page.fill('[data-key="solo-name"]', 'Offline');
  await page.getByRole('button', { name: /Let’s go/ }).click();
  await play(page);
  assert.match(await text(page), /You got it!/);
  await context.setOffline(false);
}, { serviceWorkers: 'allow' });

await browser.close();
server.close();

let failed = 0;
for (const [name, outcome] of results) {
  if (outcome !== 'ok') failed += 1;
  console.log(`${outcome === 'ok' ? '✔' : '✘'} ${name}${outcome === 'ok' ? '' : ` — ${outcome}`}`);
}
console.log(`\n${results.length - failed} of ${results.length} passed`);
process.exit(failed ? 1 : 0);
