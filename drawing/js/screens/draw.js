// The drawing screen: the canvas, the tools, undo and redo, and saving as you go.
//
// Two canvases sit on top of each other. The stroke being drawn goes on the top
// ("live") one, shown at the tool's see-through-ness, and is copied onto the main
// canvas when the finger lifts. That way a marker stroke that crosses itself
// doesn't get darker where it overlaps.

import { h, icon, toast } from '../ui.js';
import {
  TOOLS, SIZES, QUICK_COLOURS, WIDE_ONLY, PAPER, toolById, colourName,
  newStroke, addPoint, painter, createGrains,
} from '../brushes.js';
import { History, SHAPES, shapeFor, fitSize, rememberColour } from '../model.js';
import { newId } from '../store.js';
import { colourSheet } from './sheets.js';

const SAVE_DELAY = 400; // ms after the last stroke
const THUMB_LONG_SIDE = 360;

const makeCanvas = (w, h2) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h2;
  return c;
};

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

  // ----- Top bar -----
  const status = h('span.status', { role: 'status' });
  const undoBtn = h('button.round-btn', { type: 'button', 'aria-label': 'Undo', disabled: true, onclick: () => undo() }, icon('undo', 22));
  const redoBtn = h('button.round-btn', { type: 'button', 'aria-label': 'Redo', disabled: true, onclick: () => redo() }, icon('redo', 22));
  const backBtn = h('button.back-btn', { type: 'button', onclick: () => app.go('home') },
    icon('back', 22), h('span.back-label', 'My drawings'));
  backBtn.setAttribute('aria-label', 'Back to my drawings');

  // ----- Tools -----
  const toolBtns = TOOLS.map((t) => h('button.tool', {
    type: 'button', 'data-tool': t.id, onclick: () => choose({ tool: t.id }),
  }, icon(t.id, 30), h('span', t.name)));

  const swatchBtns = QUICK_COLOURS.map((hex) => h('button.swatch', {
    type: 'button', 'data-colour': hex, 'aria-label': colourName(hex),
    class: WIDE_ONLY.has(hex) ? 'wide-only' : '',
    style: { '--c': hex },
    onclick: () => choose({ colour: hex, tool: drawingTool() }),
  }));
  const moreDot = h('span.more-dot');
  const moreBtn = h('button.swatch.more', {
    type: 'button', 'aria-label': 'More colours',
    onclick: () => colourSheet({
      current: app.tools.colour,
      used: meta?.colours || [],
      onPick: (hex) => choose({ colour: hex, tool: drawingTool() }),
    }),
  }, moreDot);

  const sizeBtns = SIZES.map((s, i) => h('button.size', {
    type: 'button', 'aria-label': s.name, onclick: () => choose({ size: i }),
  }, h('span.size-dot', { style: { width: `${s.dot}px`, height: `${s.dot}px` } })));

  const el = h('div.screen.draw',
    h('h1.visually-hidden', { tabindex: '-1' }, 'Drawing'),
    h('div.draw-top', backBtn, h('div.status-wrap', status), undoBtn, redoBtn),
    h('div.draw-body',
      stage,
      h('div.panel',
        h('div.tools', { role: 'group', 'aria-label': 'Drawing tools' }, toolBtns),
        h('div.palette',
          h('div.swatches', { role: 'group', 'aria-label': 'Colours' }, swatchBtns, moreBtn),
          h('div.sizes', { role: 'group', 'aria-label': 'Brush size' }, h('span.sizes-label', 'Size'), sizeBtns)))));

  // Picking a colour while the eraser is on goes back to the last tool that draws.
  const drawingTool = () => (app.tools.tool === 'eraser' ? app.tools.lastTool || 'marker' : app.tools.tool);

  function choose(change) {
    if (change.tool && change.tool !== 'eraser') change.lastTool = change.tool;
    app.saveTools({ ...app.tools, ...change });
    showTools();
  }

  function showTools() {
    const { tool, colour, size } = app.tools;
    const ink = tool === 'eraser' ? '#A9B3C9' : colour;
    toolBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    let quick = false;
    swatchBtns.forEach((b) => {
      const on = tool !== 'eraser' && b.dataset.colour === colour;
      if (b.dataset.colour === colour) quick = true;
      b.setAttribute('aria-pressed', String(on));
    });
    // A colour from the "more" sheet shows on the more button itself.
    const fromMore = !quick && tool !== 'eraser';
    moreBtn.classList.toggle('picked', fromMore);
    moreBtn.setAttribute('aria-pressed', String(fromMore));
    moreBtn.setAttribute('aria-label', fromMore ? `More colours, ${colourName(colour)} chosen` : 'More colours');
    moreDot.style.background = fromMore ? colour : '';
    sizeBtns.forEach((b, i) => {
      b.setAttribute('aria-pressed', String(i === size));
      b.firstChild.style.background = ink;
    });
  }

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
    live.setPointerCapture?.(e.pointerId);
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

  // ----- Fit the paper to the space -----
  const fit = () => {
    if (!meta) return;
    const r = stage.getBoundingClientRect();
    const border = 6; // the paper's 3px outline on each side
    const { width, height } = fitSize(r.width - border, r.height - border, meta.width / meta.height);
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
      const shape = shapeFor(window.innerWidth, window.innerHeight);
      const now = Date.now();
      meta = { id: newId(), createdAt: now, updatedAt: now, shape, ...SHAPES[shape], colours: [] };
      setStatus(app.store.saved ? 'new' : 'memory');
    }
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
      ro.disconnect();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', save);
      await save();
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
