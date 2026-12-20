// Plain logic with no screen code, so it can be tested on its own.

/**
 * Undo and redo for the strokes drawn since a drawing was opened.
 * Only the last `limit` strokes can be undone; older ones are handed back from
 * push() so the caller can paint them into the picture for good.
 */
export class History {
  constructor(limit = 40) {
    this.limit = limit;
    this.done = [];
    this.undone = [];
  }

  push(stroke) {
    this.done.push(stroke);
    this.undone = [];
    return this.done.length > this.limit ? this.done.splice(0, this.done.length - this.limit) : [];
  }

  undo() {
    const s = this.done.pop();
    if (s) this.undone.push(s);
    return s || null;
  }

  redo() {
    const s = this.undone.pop();
    if (s) this.done.push(s);
    return s || null;
  }

  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }
}

/** The longest side of a new drawing, in pixels. */
export const LONG_SIDE = 1600;
/** No drawing is thinner than this (short side ÷ long side), whatever the window. */
const MIN_RATIO = 0.4;

export const shapeFor = (w, h) => (w > h ? 'landscape' : 'portrait');

/**
 * The canvas size for a new drawing: the shape of the screen it is started on,
 * so it fills that screen, with the long side LONG_SIDE pixels.
 */
export function sizeFor(screenW, screenH) {
  const shape = shapeFor(screenW, screenH);
  const long = Math.max(screenW, screenH);
  const short = Math.min(screenW, screenH);
  const ratio = long > 0 ? Math.min(1, Math.max(MIN_RATIO, short / long)) : 0.75;
  const side = Math.round(LONG_SIDE * ratio);
  return shape === 'landscape'
    ? { shape, width: LONG_SIDE, height: side }
    : { shape, width: side, height: LONG_SIDE };
}

/**
 * How to show a drawing in a space. If its shape is close to the space's, it fills
 * the space and a sliver may be cut off the edges ("fill"). Otherwise it is shown
 * whole, smaller, with a frame round it ("framed").
 */
export function placeFor(spaceW, spaceH, drawW, drawH, maxCrop = 0.06) {
  const cover = Math.max(spaceW / drawW, spaceH / drawH);
  const width = Math.ceil(drawW * cover);
  const height = Math.ceil(drawH * cover);
  const crop = Math.max(1 - spaceW / width, 1 - spaceH / height);
  return crop <= maxCrop ? { mode: 'fill', width, height } : { mode: 'framed' };
}

/** The biggest box with the given width:height ratio that fits inside `box`. */
export function fitSize(boxW, boxH, ratio) {
  if (boxW <= 0 || boxH <= 0) return { width: 0, height: 0 };
  let width = boxW;
  let height = width / ratio;
  if (height > boxH) {
    height = boxH;
    width = height * ratio;
  }
  return { width: Math.floor(width), height: Math.floor(height) };
}

/** Put a colour at the front of the "used in this drawing" list. */
export function rememberColour(list = [], hex, max = 10) {
  return [hex, ...list.filter((c) => c !== hex)].slice(0, max);
}

// ----- Dates, in friendly words (British English) -----

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(t) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** "Today", "Yesterday", "Sat 14 Dec", or "14 Dec 2025" for another year. */
export function dayLabel(t, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const day = d.getDate();
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  if (!sameYear) return `${day} ${month} ${d.getFullYear()}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${day} ${month}`;
}

/** "4:12 pm" */
export function timeLabel(t) {
  const d = new Date(t);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

/** "just now", "3 minutes ago", "2 hours ago", or the day. */
export function agoText(t, now = Date.now()) {
  const mins = Math.floor((now - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 12 && startOfDay(t) === startOfDay(now)) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const day = dayLabel(t, now);
  return /^(Today|Yesterday)$/.test(day) ? `${day.toLowerCase()} at ${timeLabel(t)}` : `on ${day}`;
}

/** A file name for "Save as a picture": drawing-2026-12-20-1612.png */
export function fileName(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `drawing-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.png`;
}
