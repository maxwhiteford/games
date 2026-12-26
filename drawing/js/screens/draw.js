// The drawing screen: the canvas fills the screen and the buttons float on top.
//
// Two canvases sit on top of each other. The stroke being drawn goes on the top
// ("live") one, shown at the tool's see-through-ness, and is copied onto the main
// canvas when the finger lifts. That way a marker stroke that crosses itself
// doesn't get darker where it overlaps.
//
// While a finger is drawing, every button is hidden and can't be pressed, so
// a stroke that passes over one just keeps drawing. They come back a moment after
// the finger lifts.

import { h, icon, toast } from '../ui.js';
import {
  TOOLS, SIZES, ALL_COLOURS, PAPER, toolById, colourName, hexToRgb,
  newStroke, addPoint, painter, createGrains,
} from '../brushes.js';
import { History, sizeFor, placeFor, fitSize, rememberColour } from '../model.js';
import { newId } from '../store.js';

const SAVE_DELAY = 400; // ms after the last stroke
const SHOW_AGAIN = 500; // ms after the finger lifts before the buttons come back
const THUMB_LONG_SIDE = 360;
const USED_SHOWN = 6;
const ERASER_INK = '#A9B3C9';

const makeCanvas = (w, h2) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h2;
  return c;
};

/** Pale colours get an outline so they show up on white. */
const isPale = (hex) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 200;
};

const sizeSample = (width) => h('span.size-line', {
  'aria-hidden': 'true',
  html: '<svg width="56" height="36" viewBox="0 0 56 36" fill="none" stroke-linecap="round">'
    + `<path class="edge" d="M8 24c10-14 18 6 28-4s10-6 12-8" stroke-width="${width + 3}"/>`
    + `<path d="M8 24c10-14 18 6 28-4s10-6 12-8" stroke="currentColor" stroke-width="${width}"/></svg>`,
});

export function draw(app, { id } = {}) {
  const grains = createGrains(makeCanvas);
  const history = new History();
  let meta = null;
  let base = null; // the picture as it was when opened, plus strokes too old to undo
  let scratch = null;
  let ready = false;

  // ----- Canvas -----
  const main = h('canvas.main');
  const live = h('canvas.live');
  const mainCtx = main.getContext('2d');
  const liveCtx = live.getContext('2d');
  const paper = h('div.paper', { role: 'img', 'aria-label': 'Your drawing. Draw on it with your finger.' }, main, live);
  const stage = h('div.stage', paper);

  // ----- Buttons along the top -----
  const status = h('span.status', { role: 'status' });
  const undoBtn = h('button.round-btn', { type: 'button', 'aria-label': 'Undo', disabled: true, onclick: () => undo() }, icon('undo', 22));
  const redoBtn = h('button.round-btn', { type: 'button', 'aria-label': 'Redo', disabled: true, onclick: () => redo() }, icon('redo', 22));
  const backBtn = h('button.back-btn', { type: 'button', 'aria-label': 'Back to my drawings', onclick: () => app.go('home') },
    icon('back', 22), h('span.back-label', 'My drawings'));

  // ----- The tool and colour buttons in the bottom corners -----
  const toolIcon = h('span.tool-icon');
  const badgeDot = h('span.badge-dot');
  const toolBtn = h('button.dock-btn.tool-btn', {
    type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'tool-picker',
    onclick: () => toggle('tool'),
  }, toolIcon, h('span.badge', { 'aria-hidden': 'true' }, badgeDot));
  const colourDot = h('span.colour-dot', { 'aria-hidden': 'true' });
  const colourBtn = h('button.dock-btn.colour-btn', {
    type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'colour-picker',
    onclick: () => toggle('colour'),
  }, colourDot);

  // ----- The pickers that pop up above them -----
  const tiles = TOOLS.map((t) => h('button.tile', {
    type: 'button', 'data-tool': t.id, onclick: () => choose({ tool: t.id }),
  }, icon(t.id, 38), h('span', t.name)));
  const sizeBtns = SIZES.map((s, i) => h('button.size', {
    type: 'button', 'aria-label': s.name, onclick: () => choose({ size: i }),
  }, sizeSample(s.line)));

  const swatch = (hex) => h('button.swatch', {
    type: 'button', 'aria-label': colourName(hex), 'data-colour': hex, style: { '--c': hex },
    onclick: () => pickColour(hex),
  });
  const allSwatches = ALL_COLOURS.map((c) => swatch(c.hex));
  const usedTitle = h('h3.picker-sub', 'Used in this drawing');
  const usedRow = h('div.swatch-row', { role: 'group', 'aria-label': 'Used in this drawing' });

  const picker = (pid, title, ...body) => h('div.picker', {
    id: pid, role: 'dialog', 'aria-labelledby': `${pid}-title`, hidden: true,
  },
  h('div.picker-body',
    h('div.picker-head',
      h('h2.picker-title', { id: `${pid}-title` }, title),
      h('button.round-btn.small.flat', { type: 'button', 'aria-label': `Close ${title.toLowerCase()}`, onclick: () => closePicker() }, icon('close', 16))),
    ...body),
  h('span.tail', { 'aria-hidden': 'true' }));

  const toolPicker = picker('tool-picker', 'Tools',
    h('div.tiles', { role: 'group', 'aria-label': 'Drawing tools' }, tiles),
    h('h3.picker-sub', { id: 'size-title' }, 'Size'),
    h('div.sizes', { role: 'group', 'aria-labelledby': 'size-title' }, sizeBtns));
  const colourPicker = picker('colour-picker', 'Colours',
    h('div.colour-grid', { role: 'group', 'aria-label': 'All colours' }, allSwatches),
    usedTitle, usedRow);

  // Tapping anywhere else closes a picker, without drawing.
  const scrim = h('div.scrim', {
    hidden: true,
    onpointerdown: (e) => { e.preventDefault(); closePicker(); },
  });

  const controls = h('div.controls',
    h('div.draw-top', backBtn, h('div.status-wrap', status), undoBtn, redoBtn),
    toolBtn, colourBtn);

  const el = h('div.screen.draw',
    h('h1.visually-hidden', { tabindex: '-1' }, 'Drawing'),
    stage, scrim, controls, toolPicker, colourPicker);

  // ----- Choosing tools, sizes and colours -----

  // Picking a colour while the eraser is on goes back to the last tool that draws.
  const drawingTool = () => (app.tools.tool === 'eraser' ? app.tools.lastTool || 'marker' : app.tools.tool);

  function choose(change) {
    if (change.tool && change.tool !== 'eraser') change.lastTool = change.tool;
    app.saveTools({ ...app.tools, ...change });
    showTools();
  }

  function pickColour(hex) {
    choose({ colour: hex, tool: drawingTool() });
    closePicker();
  }

  function showTools() {
    const { tool, colour, size } = app.tools;
    const ink = tool === 'eraser' ? ERASER_INK : colour;
    const s = SIZES[size] || SIZES[1];
    const pale = tool !== 'eraser' && isPale(colour);

    toolIcon.replaceChildren(icon(tool, 36));
    badgeDot.style.width = `${s.dot}px`;
    badgeDot.style.height = `${s.dot}px`;
    badgeDot.style.background = ink;
    toolBtn.setAttribute('aria-label', `Tool: ${toolById(tool).name}, ${s.name.toLowerCase()}. Change tool or size`);
    colourDot.style.background = colour;
    colourBtn.setAttribute('aria-label', `Colour: ${colourName(colour)}. Change colour`);
    el.classList.toggle('pale', pale);

    tiles.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    sizeBtns.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === size));
      b.style.color = ink;
    });
    for (const b of [...allSwatches, ...usedRow.children]) b.setAttribute('aria-pressed', String(b.dataset.colour === colour));
  }

  // ----- Opening and closing the pickers -----
  let openName = null;
  const pickers = { tool: [toolPicker, toolBtn], colour: [colourPicker, colourBtn] };

  function toggle(name) {
    if (openName === name) closePicker();
    else openPicker(name);
  }

  function openPicker(name) {
    if (openName) closePicker({ focus: false });
    const [box, btn] = pickers[name];
    if (name === 'colour') {
      const used = (meta?.colours || []).slice(0, USED_SHOWN);
      usedRow.replaceChildren(...used.map(swatch));
      usedTitle.hidden = usedRow.hidden = used.length === 0;
    }
    openName = name;
    showTools();
    box.hidden = false;
    scrim.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onPickerKey, true);
    (box.querySelector('[aria-pressed="true"]') || box.querySelector('button'))?.focus({ preventScroll: true });
  }

  function closePicker({ focus = true } = {}) {
    if (!openName) return;
    const [box, btn] = pickers[openName];
    const hadFocus = box.contains(document.activeElement);
    openName = null;
    box.hidden = true;
    scrim.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onPickerKey, true);
    if (focus && hadFocus) btn.focus({ preventScroll: true });
  }

  function onPickerKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closePicker();
  }

  // ----- Hiding the buttons while a finger draws -----
  let showTimer = 0;
  const hideControls = () => {
    clearTimeout(showTimer);
    el.classList.add('is-drawing');
  };
  const showControlsSoon = () => {
    clearTimeout(showTimer);
    showTimer = setTimeout(() => el.classList.remove('is-drawing'), SHOW_AGAIN);
  };

  // ----- Saving -----
  let saveTimer = 0;
  let saving = null;
  let dirty = false;

  function setStatus(kind) {
    const words = {
      new: 'Start drawing!',
      saving: 'Saving…',
      saved: 'Saved',
      error: 'Not saved',
      memory: 'Can’t save here',
    };
    status.dataset.kind = kind;
    status.replaceChildren(kind === 'saved' ? icon('check', 16) : kind === 'error' || kind === 'memory' ? icon('warn', 16) : '', words[kind]);
  }

  function changed() {
    dirty = true;
    if (!app.store.saved) return setStatus('memory');
    setStatus('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY);
  }

  async function save() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (saving) {
      await saving;
      if (!dirty) return;
    }
    if (!dirty || !meta) return;
    dirty = false;
    saving = (async () => {
      try {
        const [blob, thumb] = await Promise.all([toBlob(main, 'image/png'), thumbnail()]);
        meta = { ...meta, updatedAt: Date.now(), thumb };
        await app.store.save(meta, blob);
        app.askToKeep();
        if (!dirty) setStatus(app.store.saved ? 'saved' : 'memory');
      } catch {
        dirty = true;
        setStatus('error');
        toast('Your drawing couldn’t be saved. The device may be full.');
      }
    })();
    await saving;
    saving = null;
  }

  function thumbnail() {
    const scale = THUMB_LONG_SIDE / Math.max(main.width, main.height);
    const t = makeCanvas(Math.round(main.width * scale), Math.round(main.height * scale));
    const ctx = t.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(main, 0, 0, t.width, t.height);
    return toBlob(t, 'image/jpeg', 0.85);
  }

  // ----- Painting strokes -----
  function composite(ctx, src, tool) {
    ctx.save();
    ctx.globalAlpha = toolById(tool).alpha;
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }

  function paintStroke(ctx, stroke) {
    const sctx = scratch.getContext('2d');
    sctx.clearRect(0, 0, scratch.width, scratch.height);
    painter(stroke, grains).finish(sctx);
    composite(ctx, scratch, stroke.tool);
  }

  function redrawMain() {
    mainCtx.drawImage(base, 0, 0);
    for (const s of history.done) paintStroke(mainCtx, s);
  }

  function showHistory() {
    undoBtn.disabled = !history.canUndo;
    redoBtn.disabled = !history.canRedo;
  }

  function undo() {
    if (!ready || current || !history.undo()) return;
    redrawMain();
    showHistory();
    changed();
  }

  function redo() {
    if (!ready || current) return;
    const s = history.redo();
    if (!s) return;
    paintStroke(mainCtx, s);
    showHistory();
    changed();
  }

  // ----- Finger (or mouse, or pen) on the canvas -----
  let current = null; // { id, stroke, painter, rect, spray }
  let frame = 0;

  const toCanvas = (e, rect) => ({
    x: ((e.clientX - rect.left) / rect.width) * live.width,
    y: ((e.clientY - rect.top) / rect.height) * live.height,
    t: e.timeStamp,
  });

  const drawFrame = () => {
    frame = 0;
    if (current) current.painter.draw(liveCtx);
  };
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(drawFrame); };

  live.addEventListener('pointerdown', (e) => {
    if (!ready || current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    if (openName) { closePicker(); return; }
    live.setPointerCapture?.(e.pointerId);
    hideControls();
    const stroke = newStroke(app.tools);
    const rect = live.getBoundingClientRect();
    current = { id: e.pointerId, stroke, painter: painter(stroke, grains), rect };
    live.style.opacity = String(toolById(stroke.tool).alpha);
    addPoint(stroke, toCanvas(e, rect));
    if (stroke.tool === 'spray') {
      // Keep spraying while the finger stays still.
      current.spray = setInterval(() => {
        const last = stroke.points.at(-1);
        addPoint(stroke, { ...last, t: performance.now() }, true);
        requestDraw();
      }, 45);
    }
    requestDraw();
  });

  live.addEventListener('pointermove', (e) => {
    if (!current || e.pointerId !== current.id) return;
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) addPoint(current.stroke, toCanvas(ev, current.rect));
    requestDraw();
  });

  const end = (e) => {
    if (!current || e.pointerId !== current.id) return;
    const { stroke, painter: p, spray } = current;
    clearInterval(spray);
    cancelAnimationFrame(frame);
    frame = 0;
    current = null;
    p.finish(liveCtx);
    composite(mainCtx, live, stroke.tool);
    liveCtx.clearRect(0, 0, live.width, live.height);
    live.style.opacity = '';
    showControlsSoon();
    for (const old of history.push(stroke)) paintStroke(base.getContext('2d'), old);
    if (stroke.tool !== 'eraser') meta.colours = rememberColour(meta.colours, stroke.colour);
    showHistory();
    changed();
  };
  live.addEventListener('pointerup', end);
  live.addEventListener('pointercancel', end);
  live.addEventListener('contextmenu', (e) => e.preventDefault());

  // ----- Keyboard: Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y -----
  const onKey = (e) => {
    if (!(e.ctrlKey || e.metaKey) || document.querySelector('.sheet-backdrop')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
  };
  document.addEventListener('keydown', onKey);

  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', save);

  // ----- Fit the paper to the screen -----
  // A drawing the shape of the screen fills it. One of another shape (started
  // on another device, or the other way up) is shown whole, with a frame round it.
  const fit = () => {
    if (!meta) return;
    const r = stage.getBoundingClientRect();
    const place = placeFor(r.width, r.height, meta.width, meta.height);
    el.dataset.place = place.mode;
    let { width, height } = place;
    if (place.mode === 'framed') {
      const cs = getComputedStyle(stage);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const border = 6; // the frame's 3px outline on each side
      ({ width, height } = fitSize(r.width - padX - border, r.height - padY - border, meta.width / meta.height));
    }
    paper.style.width = `${width}px`;
    paper.style.height = `${height}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(stage);

  // ----- Open the drawing -----
  async function open() {
    setStatus(app.store.saved ? 'saved' : 'memory');
    let image = null;
    if (id) {
      meta = await app.store.get(id);
      const blob = meta && await app.store.image(id);
      image = blob && await loadImage(blob).catch(() => null);
      if (!meta || !image) {
        toast('That drawing couldn’t be opened.');
        app.go('home');
        return;
      }
    } else {
      const now = Date.now();
      meta = { id: newId(), createdAt: now, updatedAt: now, ...sizeFor(window.innerWidth, window.innerHeight), colours: [] };
      setStatus(app.store.saved ? 'new' : 'memory');
    }
    app.store.editing = meta.id; // left alone by syncing until it is closed
    for (const c of [main, live]) { c.width = meta.width; c.height = meta.height; }
    base = makeCanvas(meta.width, meta.height);
    scratch = makeCanvas(meta.width, meta.height);
    const bctx = base.getContext('2d');
    bctx.fillStyle = PAPER;
    bctx.fillRect(0, 0, base.width, base.height);
    if (image) bctx.drawImage(image, 0, 0, base.width, base.height);
    image?.close?.();
    mainCtx.drawImage(base, 0, 0);
    el.dataset.shape = meta.shape;
    fit();
    ready = true;
    el.dataset.ready = 'true';
  }

  showTools();
  setStatus(app.store.saved ? 'saved' : 'memory');
  open();

  return {
    el,
    /** Called before another screen is shown: finish saving first. */
    async leave() {
      if (current) end({ pointerId: current.id });
      closePicker({ focus: false });
      clearTimeout(showTimer);
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
      await save();
      // Closed: now it can be sent to (or fetched from) the household's other devices.
      if (app.store.editing === meta?.id) { app.store.editing = null; app.store.sync?.(); }
      // iPhones and iPads hold on to canvas memory, so give it back straight away.
      for (const c of [main, live, base, scratch]) if (c) { c.width = 0; c.height = 0; }
    },
  };
}

function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), type, quality);
  });
}

async function loadImage(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}
