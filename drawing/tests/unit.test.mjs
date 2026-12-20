// Rules that don't need a browser. Run from the drawing folder:  npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History, fitSize, shapeFor, sizeFor, placeFor, rememberColour, dayLabel, timeLabel, agoText, fileName } from '../js/model.js';
import { rng, newStroke, addPoint, painter, widthFor, TOOLS, SIZES, ALL_COLOURS, PAPER, hexToRgb } from '../js/brushes.js';
import { loadTools, saveTools } from '../js/store.js';

test('undo and redo', () => {
  const h = new History();
  assert.equal(h.canUndo, false);
  h.push('a');
  h.push('b');
  assert.equal(h.undo(), 'b');
  assert.equal(h.canRedo, true);
  assert.equal(h.redo(), 'b');
  assert.equal(h.redo(), null);
  h.undo();
  h.push('c');
  assert.equal(h.canRedo, false, 'drawing something new clears redo');
  assert.deepEqual(h.done, ['a', 'c']);
});

test('only the newest strokes can be undone; older ones are handed back', () => {
  const h = new History(3);
  assert.deepEqual(h.push(1), []);
  h.push(2);
  h.push(3);
  assert.deepEqual(h.push(4), [1]);
  assert.deepEqual(h.done, [2, 3, 4]);
  h.undo(); h.undo(); h.undo();
  assert.equal(h.undo(), null);
});

test('the paper fits the space and keeps its shape', () => {
  assert.deepEqual(fitSize(350, 600, 3 / 4), { width: 350, height: 466 });
  assert.deepEqual(fitSize(900, 600, 4 / 3), { width: 800, height: 600 });
  assert.deepEqual(fitSize(0, 600, 1), { width: 0, height: 0 });
  assert.equal(shapeFor(390, 844), 'portrait');
  assert.equal(shapeFor(1180, 820), 'landscape');
});

test('a new drawing is the shape of the screen it is started on', () => {
  assert.deepEqual(sizeFor(390, 844), { shape: 'portrait', width: 739, height: 1600 });
  assert.deepEqual(sizeFor(1180, 820), { shape: 'landscape', width: 1600, height: 1112 });
  assert.deepEqual(sizeFor(800, 800), { shape: 'portrait', width: 1600, height: 1600 });
  // A very long, thin window doesn't make a strip.
  assert.deepEqual(sizeFor(1600, 200), { shape: 'landscape', width: 1600, height: 640 });
});

test('a drawing fills the screen when the shapes match, and is framed when not', () => {
  // Started on this screen: fills it exactly.
  assert.deepEqual(placeFor(390, 844, 739, 1600), { mode: 'fill', width: 390, height: 845 });
  // The browser bar shows or hides: still fills, trimming a sliver.
  assert.equal(placeFor(390, 800, 739, 1600).mode, 'fill');
  // Turned on its side, or an old 3:4 drawing on a tall phone: shown whole.
  assert.equal(placeFor(844, 390, 739, 1600).mode, 'framed');
  assert.equal(placeFor(390, 844, 1200, 1600).mode, 'framed');
  assert.equal(placeFor(1180, 820, 1200, 1600).mode, 'framed');
});

test('colours used are remembered newest first, without repeats', () => {
  let list = [];
  for (const c of ['#1', '#2', '#1', '#3']) list = rememberColour(list, c, 3);
  assert.deepEqual(list, ['#3', '#1', '#2']);
});

test('dates in friendly words', () => {
  const now = new Date(2026, 11, 20, 16, 30).getTime();
  assert.equal(dayLabel(new Date(2026, 11, 20, 9, 5).getTime(), now), 'Today');
  assert.equal(dayLabel(new Date(2026, 11, 19, 23, 0).getTime(), now), 'Yesterday');
  assert.equal(dayLabel(new Date(2026, 11, 12, 10, 0).getTime(), now), 'Sat 12 Dec');
  assert.equal(dayLabel(new Date(2025, 4, 3, 10, 0).getTime(), now), '3 May 2025');
  assert.equal(timeLabel(new Date(2026, 11, 20, 16, 12).getTime()), '4:12 pm');
  assert.equal(timeLabel(new Date(2026, 11, 20, 0, 5).getTime()), '12:05 am');
  assert.equal(timeLabel(new Date(2026, 11, 20, 12, 0).getTime()), '12:00 pm');
  assert.equal(agoText(now - 20 * 1000, now), 'just now');
  assert.equal(agoText(now - 60 * 1000, now), '1 minute ago');
  assert.equal(agoText(now - 3 * 60 * 1000, now), '3 minutes ago');
  assert.equal(agoText(now - 2 * 3600 * 1000, now), '2 hours ago');
  assert.equal(agoText(new Date(2026, 11, 19, 18, 0).getTime(), now), 'yesterday at 6:00 pm');
  assert.equal(agoText(new Date(2026, 11, 12, 10, 0).getTime(), now), 'on Sat 12 Dec');
  assert.equal(fileName(new Date(2026, 11, 20, 9, 5).getTime()), 'drawing-2026-12-20-0905.png');
});

test('every tool, size and colour is set up', () => {
  assert.deepEqual(TOOLS.map((t) => t.id), ['pencil', 'crayon', 'marker', 'paint', 'spray', 'eraser']);
  for (const t of TOOLS) for (let s = 0; s < SIZES.length; s++) assert.ok(widthFor(t.id, s) > 0);
  assert.equal(ALL_COLOURS.length, 24);
  assert.equal(new Set(ALL_COLOURS.map((c) => c.hex)).size, 24, 'no colour twice');
  assert.deepEqual(SIZES.map((s) => s.dot), [5, 8, 11, 14]);
  assert.deepEqual(hexToRgb('#4EA8FF'), [0x4e, 0xa8, 0xff]);
});

test('the eraser paints with the paper colour', () => {
  assert.equal(newStroke({ tool: 'eraser', colour: '#E8442E', size: 1 }).colour, PAPER);
  assert.equal(newStroke({ tool: 'marker', colour: '#E8442E', size: 1 }).colour, '#E8442E');
});

test('points too close together are skipped unless forced', () => {
  const s = newStroke({ tool: 'paint', colour: '#000000', size: 1 }, 1);
  assert.equal(addPoint(s, { x: 0, y: 0 }), true);
  assert.equal(addPoint(s, { x: 1, y: 0 }), false);
  assert.equal(addPoint(s, { x: 1, y: 0 }, true), true);
  assert.equal(addPoint(s, { x: 10, y: 0 }), true);
  assert.equal(s.points.length, 3);
});

test('seeded random numbers repeat', () => {
  const a = rng(42);
  const b = rng(42);
  const xs = Array.from({ length: 5 }, a);
  assert.deepEqual(xs, Array.from({ length: 5 }, b));
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  assert.notDeepEqual(xs, Array.from({ length: 5 }, rng(43)));
});

/** A pretend canvas context that writes down everything done to it. */
function recorder() {
  const log = [];
  return new Proxy({ log }, {
    get(target, key) {
      if (key === 'log') return log;
      return (...args) => log.push([key, ...args.map((a) => (typeof a === 'number' ? Math.round(a * 1000) / 1000 : a))]);
    },
    set(_, key, value) {
      log.push(['set', key, typeof value === 'number' ? Math.round(value * 1000) / 1000 : value]);
      return true;
    },
  });
}

const grains = { pattern: () => 'grain' };

/** Drop settings that repeat the value already set: they change no pixels. */
function marks(log) {
  const now = {};
  return log.filter(([k, prop, value]) => {
    if (k !== 'set') return true;
    if (now[prop] === value) return false;
    now[prop] = value;
    return true;
  });
}

for (const tool of TOOLS.map((t) => t.id)) {
  test(`${tool}: drawing bit by bit gives the same marks as drawing all at once`, () => {
    const stroke = newStroke({ tool, colour: '#7B5CF0', size: 2 }, 1234);
    const points = Array.from({ length: 30 }, (_, i) => ({ x: 100 + i * 9, y: 200 + Math.sin(i / 3) * 40, t: i * 16 }));
    const live = recorder();
    const p = painter(stroke, grains);
    for (const pt of points) {
      addPoint(stroke, pt);
      if (pt.t % 48 === 0) p.draw(live);
    }
    p.finish(live);
    const again = recorder();
    painter(stroke, grains).finish(again);
    assert.ok(live.log.length > 10);
    assert.deepEqual(marks(again.log), marks(live.log));
  });
}

test('a single tap leaves a dot', () => {
  const stroke = newStroke({ tool: 'marker', colour: '#111111', size: 0 }, 1);
  addPoint(stroke, { x: 5, y: 5, t: 0 });
  const ctx = recorder();
  painter(stroke, grains).finish(ctx);
  assert.ok(ctx.log.some(([k]) => k === 'arc'));
  assert.ok(ctx.log.some(([k]) => k === 'fill'));
});

test('the chosen tools are remembered', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(loadTools(storage).tool, 'marker');
  saveTools({ tool: 'spray', colour: '#E8442E', size: 3 }, storage);
  assert.deepEqual(loadTools(storage), { tool: 'spray', colour: '#E8442E', size: 3 });
  storage.setItem('drawing.v1.tools', '{oops');
  assert.equal(loadTools(storage).tool, 'marker');
});
