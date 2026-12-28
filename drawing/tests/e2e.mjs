// End-to-end checks in a real browser (Playwright + Chromium).
// Run from the drawing folder:  node tests/e2e.mjs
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
const BASE = `http://127.0.0.1:${server.address().port}/drawing/`;

const browser = await chromium.launch();
const results = [];

async function scenario(name, fn, { serviceWorkers = 'block', viewport = { width: 390, height: 844 }, touch = false } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers, acceptDownloads: true, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(BASE);
    await page.locator('h1', { hasText: 'Drawing' }).waitFor();
    await fn(page, context);
    assert.deepEqual(errors, [], 'no errors in the page');
    results.push([name, 'ok']);
  } catch (e) {
    results.push([name, `FAILED: ${e.message.split('\n')[0]}`]);
    await page.screenshot({ path: `/tmp/drawing-e2e-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ----- Helpers -----

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function newDrawing(page) {
  await button(page, 'New drawing').click();
  await page.locator('.draw[data-ready="true"]').waitFor();
}

/** Draw through points given as fractions of the canvas (0–1). */
async function stroke(page, pts) {
  const box = await page.locator('canvas.live').boundingBox();
  const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
  await page.mouse.move(...at(pts[0]));
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps: 6 });
  await page.mouse.up();
}

const line = (y, x0 = 0.2, x1 = 0.8) => Array.from({ length: 8 }, (_, i) => [x0 + ((x1 - x0) * i) / 7, y]);

/** The colour of the main canvas at a point given as fractions. */
const pixel = (page, x, y) => page.evaluate(([fx, fy]) => {
  const c = document.querySelector('canvas.main');
  return [...c.getContext('2d').getImageData(Math.round(fx * c.width), Math.round(fy * c.height), 1, 1).data];
}, [x, y]);

const isWhite = ([r, g, b]) => r > 245 && g > 245 && b > 245;
const near = (a, b, tol = 12) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tol);

const canvasData = (page) => page.evaluate(() => document.querySelector('canvas.main').toDataURL());

async function waitSaved(page) {
  await page.locator('.status[data-kind="saved"]').waitFor({ timeout: 5000 });
}

async function backHome(page) {
  await button(page, 'Back to my drawings').click();
  await page.locator('.screen.home').waitFor();
  await page.locator('.gallery[aria-busy], .empty, .card').first().waitFor();
}

const cards = (page) => page.locator('.card');

/** Choose a tool (and maybe a size) from the tool picker, then close it. */
async function pickTool(page, name, size) {
  await page.locator('.tool-btn').click();
  const picker = page.getByRole('dialog', { name: 'Tools' });
  await picker.getByRole('button', { name, exact: true }).click();
  if (size) await picker.getByRole('button', { name: size, exact: true }).click();
  await picker.getByRole('button', { name: 'Close tools' }).click();
  await picker.waitFor({ state: 'hidden' });
}

/** Choose a colour from the colour picker, which closes it. */
async function pickColour(page, name) {
  await page.locator('.colour-btn').click();
  const picker = page.getByRole('dialog', { name: 'Colours' });
  await picker.getByRole('group', { name: 'All colours' }).getByRole('button', { name, exact: true }).click();
  await picker.waitFor({ state: 'hidden' });
}

const openPickers = (page) => page.locator('.picker:not([hidden])').count();
const controlsShowing = (page) => page.locator('.controls').evaluate((c) => getComputedStyle(c).visibility === 'visible');
const waitControls = (page) => page.waitForFunction(() => getComputedStyle(document.querySelector('.controls')).visibility === 'visible');

/** Send touches with the browser's own touch input, like a real finger. */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  return (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
}

/** The colour of the main canvas under a point on the screen. */
const pixelAtScreen = async (page, x, y) => {
  const box = await page.locator('canvas.live').boundingBox();
  return pixel(page, (x - box.x) / box.width, (y - box.y) / box.height);
};

// ----- Scenarios -----

await scenario('Home starts empty', async (page) => {
  await page.getByText('No drawings yet').waitFor();
  assert.equal(await cards(page).count(), 0);
});

await scenario('A drawing saves by itself and comes back after a reload', async (page) => {
  await newDrawing(page);
  assert.equal(await page.locator('.status').innerText(), 'Start drawing!');
  await pickTool(page, 'Marker', 'Extra thick');
  await pickColour(page, 'Red');
  await stroke(page, line(0.5));
  await waitSaved(page);
  const before = await pixel(page, 0.5, 0.5);
  assert.ok(!isWhite(before), 'the stroke is on the canvas');

  await page.reload();
  await page.locator('.card').first().waitFor();
  assert.equal(await cards(page).count(), 1);
  assert.match(await page.locator('.card-label').innerText(), /Today/);
  await page.getByRole('button', { name: /^Open drawing from Today/ }).click();
  await page.locator('.draw[data-ready="true"]').waitFor();
  assert.ok(near(await pixel(page, 0.5, 0.5), before, 4), 'the same picture opens again');
  assert.equal(await button(page, 'Undo').isDisabled(), true, 'a reopened drawing starts with nothing to undo');
});

await scenario('An empty new drawing is not kept', async (page) => {
  await newDrawing(page);
  await backHome(page);
  await page.getByText('No drawings yet').waitFor();
});

await scenario('Undo and redo, and undo is saved too', async (page) => {
  await newDrawing(page);
  await stroke(page, line(0.3));
  await stroke(page, line(0.6));
  await waitSaved(page);
  assert.ok(!isWhite(await pixel(page, 0.5, 0.6)));
  await button(page, 'Undo').click();
  assert.ok(isWhite(await pixel(page, 0.5, 0.6)), 'the last stroke is gone');
  assert.ok(!isWhite(await pixel(page, 0.5, 0.3)), 'the first stroke stays');
  assert.equal(await button(page, 'Redo').isDisabled(), false);
  await button(page, 'Redo').click();
  assert.ok(!isWhite(await pixel(page, 0.5, 0.6)), 'redo brings it back');
  await page.keyboard.press('Control+z');
  assert.ok(isWhite(await pixel(page, 0.5, 0.6)), 'Ctrl+Z undoes');
  await waitSaved(page);
  await page.reload();
  await page.getByRole('button', { name: /^Open drawing/ }).click();
  await page.locator('.draw[data-ready="true"]').waitFor();
  assert.ok(isWhite(await pixel(page, 0.5, 0.6)), 'the undo was saved');
  assert.ok(!isWhite(await pixel(page, 0.5, 0.3)));
});

await scenario('Every tool draws, and undo rebuilds the picture exactly', async (page) => {
  await newDrawing(page);
  const tools = ['Pencil', 'Crayon', 'Marker', 'Paint', 'Spray'];
  for (let i = 0; i < tools.length; i++) {
    await pickTool(page, tools[i], 'Thick');
    await stroke(page, line(0.15 + i * 0.15));
    assert.ok(!isWhite(await pixel(page, 0.5, 0.15 + i * 0.15)) || tools[i] === 'Spray', `${tools[i]} draws`);
  }
  const picture = await canvasData(page);
  await pickTool(page, 'Eraser', 'Extra thick');
  await stroke(page, [[0.5, 0.05], [0.5, 0.95]]);
  assert.ok(isWhite(await pixel(page, 0.5, 0.45)), 'the eraser rubs out');
  await button(page, 'Undo').click();
  assert.equal(await canvasData(page), picture, 'the picture after undo matches the one before, pixel for pixel');
});

await scenario('Picking a colour while rubbing out goes back to drawing', async (page) => {
  await newDrawing(page);
  await pickTool(page, 'Paint');
  await pickTool(page, 'Eraser');
  assert.match(await page.locator('.tool-btn').getAttribute('aria-label'), /^Tool: Eraser/);
  await pickColour(page, 'Brown');
  assert.match(await page.locator('.tool-btn').getAttribute('aria-label'), /^Tool: Paint/, 'back to the last tool that draws');
  assert.equal(await page.locator('.colour-btn').getAttribute('aria-label'), 'Colour: Brown. Change colour');
  await pickTool(page, 'Paint', 'Extra thick');
  await stroke(page, line(0.5));
  assert.ok(near(await pixel(page, 0.5, 0.5), [0x8A, 0x5A, 0x35]), 'paints in brown');

  // The colour picker lists the colours used so far, and Escape closes it.
  await page.locator('.colour-btn').click();
  const used = page.getByRole('group', { name: 'Used in this drawing' });
  await used.getByRole('button', { name: 'Brown' }).waitFor();
  assert.equal(await used.getByRole('button').count(), 1);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Colours' }).waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('colour-btn')), true, 'focus goes back to the colour button');
});

await scenario('The tool picker stays open while you choose, and shows what is chosen', async (page) => {
  await newDrawing(page);
  await page.locator('.tool-btn').click();
  const picker = page.getByRole('dialog', { name: 'Tools' });
  assert.equal(await page.locator('.tool-btn').getAttribute('aria-expanded'), 'true');
  await picker.getByRole('button', { name: 'Crayon', exact: true }).click();
  await picker.getByRole('button', { name: 'Thick', exact: true }).click();
  assert.ok(await picker.isVisible(), 'still open');
  assert.equal(await picker.getByRole('button', { name: 'Crayon', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await picker.getByRole('button', { name: 'Thick', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.tool-btn').getAttribute('aria-label'), 'Tool: Crayon, thick. Change tool or size');
  assert.equal(await page.locator('.badge-dot').evaluate((d) => d.style.width), '11px', 'the badge shows the size');
  // The tool button again closes it; the colour button swaps to the other picker.
  await page.locator('.tool-btn').click();
  await picker.waitFor({ state: 'hidden' });
  await page.locator('.tool-btn').click();
  await page.locator('.colour-btn').click();
  await page.getByRole('dialog', { name: 'Colours' }).waitFor();
  assert.equal(await openPickers(page), 1);
  // The phone's back button closes a picker and stays on the drawing.
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('.picker:not([hidden])'));
  assert.equal(await page.locator('.draw').count(), 1);
});

await scenario('Tapping outside a picker closes it without drawing', async (page) => {
  await newDrawing(page);
  await page.locator('.tool-btn').click();
  await page.getByRole('dialog', { name: 'Tools' }).waitFor();
  await stroke(page, line(0.2));
  assert.equal(await openPickers(page), 0, 'the picker closed');
  assert.ok(isWhite(await pixel(page, 0.5, 0.2)), 'nothing was drawn');
  assert.equal(await button(page, 'Undo').isDisabled(), true);
  await stroke(page, line(0.2));
  assert.ok(!isWhite(await pixel(page, 0.5, 0.2)), 'the next stroke draws');
});

await scenario('A finger dragged over a button keeps drawing; the buttons hide until it lifts', async (page) => {
  await newDrawing(page);
  const btn = await page.locator('.colour-btn').boundingBox();
  const cx = btn.x + btn.width / 2;
  const cy = btn.y + btn.height / 2;
  const touch = await finger(page);
  await touch('touchStart', 120, 400);
  for (let i = 1; i <= 10; i++) await touch('touchMove', 120 + ((cx - 120) * i) / 10, 400 + ((cy - 400) * i) / 10);
  assert.equal(await controlsShowing(page), false, 'the buttons are hidden mid-stroke');
  await touch('touchMove', cx + 2, cy - 2);
  await touch('touchEnd');
  assert.equal(await openPickers(page), 0, 'the colour button was not pressed');
  assert.equal(await page.locator('.colour-btn').getAttribute('aria-expanded'), 'false');
  assert.ok(!isWhite(await pixelAtScreen(page, cx, cy)), 'the stroke went under the button');
  assert.equal(await controlsShowing(page), false, 'still hidden just after lifting');
  await waitControls(page);

  // A new stroke straight after lifting keeps them hidden.
  await touch('touchStart', 100, 300);
  await touch('touchMove', 200, 320);
  await touch('touchEnd');
  await page.waitForTimeout(250);
  await touch('touchStart', 100, 340);
  await touch('touchMove', 200, 360);
  await page.waitForTimeout(400);
  assert.equal(await controlsShowing(page), false, 'hidden all through a quick run of strokes');
  await touch('touchEnd');

  // A tap that starts on a showing button presses it.
  await waitControls(page);
  await page.locator('.colour-btn').tap();
  await page.getByRole('dialog', { name: 'Colours' }).waitFor();
}, { touch: true });

await scenario('The chosen tool, colour and size are remembered', async (page) => {
  await newDrawing(page);
  await pickTool(page, 'Crayon', 'Thin');
  await pickColour(page, 'Green');
  await page.reload();
  await newDrawing(page);
  assert.equal(await page.locator('.tool-btn').getAttribute('aria-label'), 'Tool: Crayon, thin. Change tool or size');
  assert.equal(await page.locator('.colour-btn').getAttribute('aria-label'), 'Colour: Green. Change colour');
  await page.locator('.colour-btn').click();
  assert.equal(await page.getByRole('dialog', { name: 'Colours' }).getByRole('group', { name: 'All colours' }).getByRole('button', { name: 'Green', exact: true }).getAttribute('aria-pressed'), 'true');
});

await scenario('Copy, save as a picture, and delete', async (page) => {
  await newDrawing(page);
  await stroke(page, line(0.5));
  await backHome(page);
  await page.locator('.card').first().waitFor();

  await page.getByRole('button', { name: /^Options for drawing/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make a copy' }).click();
  await page.getByText('Copy made').waitFor();
  await page.locator('.card').nth(1).waitFor();
  assert.equal(await cards(page).count(), 2);
  assert.match(await page.locator('.section-title').innerText(), /2 drawings/);

  await page.getByRole('button', { name: /^Options for drawing/ }).first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('dialog').getByRole('button', { name: 'Save as a picture' }).click(),
  ]);
  assert.match(download.suggestedFilename(), /^drawing-\d{4}-\d\d-\d\d-\d{4}\.png$/);

  await page.getByRole('button', { name: /^Options for drawing/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByText('Delete this drawing?').waitFor();
  await dialog.getByRole('button', { name: 'No, keep it' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Yes, delete it' }).click();
  await page.getByText('Drawing deleted').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await page.reload();
  await page.locator('.card').first().waitFor();
  assert.equal(await cards(page).count(), 1, 'the delete is saved');
});

await scenario('Keep drawing from the options opens the drawing', async (page) => {
  await newDrawing(page);
  await stroke(page, line(0.5));
  await backHome(page);
  await page.getByRole('button', { name: /^Options for drawing/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Keep drawing' }).click();
  await page.locator('.draw[data-ready="true"]').waitFor();
  assert.ok(!isWhite(await pixel(page, 0.5, 0.5)));
});

await scenario('The phone back button goes from the drawing to Home', async (page) => {
  await newDrawing(page);
  await stroke(page, line(0.5));
  await page.goBack();
  await page.locator('.screen.home').waitFor();
  await page.locator('.card').first().waitFor();
});

await scenario('Drawing with a finger works and does not scroll the page', async (page) => {
  await newDrawing(page);
  const box = await page.locator('canvas.live').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + x * box.width, y: box.y + y * box.height }],
  });
  await touch('touchStart', 0.2, 0.3);
  for (let i = 1; i <= 12; i++) await touch('touchMove', 0.2 + i * 0.05, 0.3 + i * 0.03);
  await touch('touchEnd');
  await waitSaved(page);
  assert.ok(!isWhite(await pixel(page, 0.5, 0.48)), 'the finger drew a line');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
}, { viewport: { width: 390, height: 844 }, touch: true });

/** Checks the canvas fills the screen and the buttons sit in the corners. */
async function checkFullScreen(page, { width, height }) {
  assert.equal(await page.locator('.draw').getAttribute('data-place'), 'fill');
  const paper = await page.locator('.paper').boundingBox();
  assert.ok(paper.x <= 0 && paper.y <= 0 && paper.x + paper.width >= width && paper.y + paper.height >= height, 'the canvas fills the screen');
  const tool = await page.locator('.tool-btn').boundingBox();
  const colour = await page.locator('.colour-btn').boundingBox();
  assert.ok(tool.x < 40 && tool.y + tool.height > height - 60, 'tool button bottom left');
  assert.ok(colour.x + colour.width > width - 40 && colour.y + colour.height > height - 60, 'colour button bottom right');
  assert.equal(await page.locator('.tool-btn').innerText(), '', 'no words on the buttons');
}

/** Opens each picker and checks it is all on screen. */
async function checkPickersFit(page, { width, height }) {
  for (const [btn, name] of [['.tool-btn', 'Tools'], ['.colour-btn', 'Colours']]) {
    await page.locator(btn).click();
    const dialog = page.getByRole('dialog', { name });
    await page.waitForTimeout(250); // the pop-in animation
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${name} fits on screen`);
    const scrolls = await dialog.locator('.picker-body').evaluate((b) => b.scrollHeight > b.clientHeight + 1);
    assert.equal(scrolls, false, `${name} shows everything without scrolling`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
}

await scenario('On a phone, the canvas fills the screen', async (page) => {
  const size = { width: 390, height: 844 };
  await newDrawing(page);
  await checkFullScreen(page, size);
  await checkPickersFit(page, size);
  await stroke(page, [[0.5, 0.02], [0.5, 0.98]]);
  assert.ok(!isWhite(await pixel(page, 0.5, 0.03)) && !isWhite(await pixel(page, 0.5, 0.97)), 'you can draw right to the edges');
});

await scenario('On a tablet held sideways, the canvas fills the screen', async (page) => {
  const size = { width: 1180, height: 820 };
  await newDrawing(page);
  await checkFullScreen(page, size);
  assert.equal((await page.locator('.tool-btn').boundingBox()).width, 72, 'bigger buttons');
  await checkPickersFit(page, size);
  await page.locator('.tool-btn').click();
  const tools = await page.getByRole('dialog', { name: 'Tools' }).boundingBox();
  assert.ok(tools.x < 40 && tools.width <= 430, 'the tool picker sits by its button');
  await page.keyboard.press('Escape');
  await page.locator('.colour-btn').click();
  const colours = await page.getByRole('dialog', { name: 'Colours' }).boundingBox();
  assert.ok(colours.x + colours.width > size.width - 40, 'the colour picker sits by its button');
  await page.keyboard.press('Escape');
  await stroke(page, line(0.5));
  await waitSaved(page);
}, { viewport: { width: 1180, height: 820 } });

await scenario('Sideways on a phone, everything fits', async (page) => {
  const size = { width: 844, height: 390 };
  await newDrawing(page);
  await checkFullScreen(page, size);
  await checkPickersFit(page, size);
  await stroke(page, line(0.5));
  assert.ok(!isWhite(await pixel(page, 0.5, 0.5)));
}, { viewport: { width: 844, height: 390 } });

await scenario('A small phone fits both pickers', async (page) => {
  const size = { width: 375, height: 667 };
  await newDrawing(page);
  await checkFullScreen(page, size);
  await checkPickersFit(page, size);
}, { viewport: { width: 375, height: 667 } });

await scenario('A drawing of another shape is shown whole, with a frame', async (page) => {
  await newDrawing(page);
  await stroke(page, line(0.5, 0.05, 0.95));
  await waitSaved(page);
  // Turned on its side while open.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('.draw').dataset.place === 'framed');
  const paper = await page.locator('.paper').boundingBox();
  assert.ok(paper.x >= 0 && paper.x + paper.width <= 390 && paper.width > paper.height, 'the whole wide drawing is on screen');
  await stroke(page, line(0.7));
  assert.ok(!isWhite(await pixel(page, 0.5, 0.7)), 'and you can still draw on it');
  await waitSaved(page);
  // Opened again on the tall screen, it is still framed, then fills when turned back.
  await backHome(page);
  await page.getByRole('button', { name: /^Open drawing/ }).click();
  await page.locator('.draw[data-ready="true"]').waitFor();
  assert.equal(await page.locator('.draw').getAttribute('data-place'), 'framed');
  assert.ok(!isWhite(await pixel(page, 0.5, 0.5)), 'the first stroke is there');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => document.querySelector('.draw').dataset.place === 'fill');
}, { viewport: { width: 844, height: 390 } });

await scenario('Works offline after the first visit', async (page, context) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator('h1', { hasText: 'Drawing' }).waitFor();
  await newDrawing(page);
  await stroke(page, line(0.5));
  await waitSaved(page);
  await backHome(page);
  await page.locator('.card').first().waitFor();
  await context.setOffline(false);
}, { serviceWorkers: 'allow' });

await scenario('The games launcher links to Drawing', async (page) => {
  await page.goto(BASE.replace('/drawing/', '/'));
  await page.getByRole('link', { name: /Drawing/ }).click();
  await page.locator('h1', { hasText: 'Drawing' }).waitFor();
});

// ----- Report -----

await browser.close();
server.close();
let failed = 0;
for (const [name, outcome] of results) {
  if (outcome !== 'ok') failed++;
  console.log(`${outcome === 'ok' ? '✓' : '✗'} ${name}${outcome === 'ok' ? '' : ` — ${outcome}`}`);
}
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
