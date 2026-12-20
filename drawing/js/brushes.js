// The drawing tools, colours and sizes, and how each tool paints a stroke.
//
// A stroke is { tool, colour, size, seed, points: [{ x, y, t }] } in canvas pixels.
// Painting is deterministic: the same stroke always gives the same pixels, because
// the random speckles of the spray can come from a generator seeded per stroke.
// That lets undo rebuild the picture by painting the strokes again.

export const TOOLS = [
  { id: 'pencil', name: 'Pencil', alpha: 0.9 },
  { id: 'crayon', name: 'Crayon', alpha: 1 },
  { id: 'marker', name: 'Marker', alpha: 0.6 },
  { id: 'paint', name: 'Paint', alpha: 1 },
  { id: 'spray', name: 'Spray', alpha: 1 },
  { id: 'eraser', name: 'Eraser', alpha: 1 },
];

/** dot: the size of the dot on its button (CSS px). px: the brush width on the canvas. */
export const SIZES = [
  { name: 'Thin', dot: 6, px: 8 },
  { name: 'Medium', dot: 10, px: 16 },
  { name: 'Thick', dot: 16, px: 30 },
  { name: 'Extra thick', dot: 24, px: 56 },
];

export const PAPER = '#FFFFFF';

export const ALL_COLOURS = [
  ['Red', '#E8442E'], ['Orange', '#FF9F43'], ['Yellow', '#FFD23F'], ['Green', '#3DDC97'], ['Blue', '#4EA8FF'], ['Purple', '#7B5CF0'],
  ['Pink', '#FF8FD0'], ['Peach', '#FFC59E'], ['Lemon', '#FFF09A'], ['Mint', '#B6F2D4'], ['Sky', '#BFE3FF'], ['Lilac', '#CDBEFF'],
  ['Dark red', '#9B1D20'], ['Brown', '#8A5A35'], ['Dark green', '#1F7A4D'], ['Navy', '#1D2B53'], ['Plum', '#5B2A86'], ['Black', '#111111'],
  ['Skin 1', '#FFDBC2'], ['Skin 2', '#E8B48F'], ['Skin 3', '#B9805A'], ['Skin 4', '#7A4B2E'], ['Grey', '#9AA3B5'], ['White', '#FFFFFF'],
].map(([name, hex]) => ({ name, hex }));

/** The colours always on the toolbar. Orange and Pink only show where there is room. */
export const QUICK_COLOURS = ['#E8442E', '#FF9F43', '#FFD23F', '#3DDC97', '#4EA8FF', '#7B5CF0', '#FF8FD0', '#111111'];
export const WIDE_ONLY = new Set(['#FF9F43', '#FF8FD0']);

export const DEFAULT_TOOLS = { tool: 'marker', colour: '#4EA8FF', size: 1 };

export const toolById = (id) => TOOLS.find((t) => t.id === id) || TOOLS[0];
export const colourName = (hex) => ALL_COLOURS.find((c) => c.hex === hex)?.name || 'Colour';

/** Small, fast, seeded random numbers (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newStroke({ tool, colour, size }, seed = Math.floor(Math.random() * 2 ** 31)) {
  return { tool, colour: tool === 'eraser' ? PAPER : colour, size, seed, points: [] };
}

/** Brush width in canvas pixels for a stroke's tool and size. */
export function widthFor(tool, size) {
  const px = SIZES[size]?.px ?? SIZES[1].px;
  switch (tool) {
    case 'pencil': return Math.max(3, px * 0.45);
    case 'crayon': return px * 0.9;
    case 'marker': return px * 1.2;
    case 'paint': return px * 1.3;
    case 'spray': return px * 1.6; // the radius of the spray
    case 'eraser': return px * 1.6;
    default: return px;
  }
}

/**
 * Adds a point unless it is too close to the last one to matter.
 * `force` keeps it anyway (the spray can keeps spraying when the finger is still).
 */
export function addPoint(stroke, p, force = false) {
  const last = stroke.points.at(-1);
  if (!force && last && Math.hypot(p.x - last.x, p.y - last.y) < 1.5) return false;
  stroke.points.push({ x: p.x, y: p.y, t: p.t ?? 0 });
  return true;
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * A painter draws a stroke onto a 2D context bit by bit: call draw() as points
 * arrive and finish() when the finger lifts. Calling draw() then finish() once on
 * a finished stroke paints exactly the same pixels.
 */
export function painter(stroke, grains) {
  return stroke.tool === 'spray' ? sprayPainter(stroke) : linePainter(stroke, grains);
}

function linePainter(stroke, grains) {
  const { tool, colour, size } = stroke;
  const base = widthFor(tool, size);
  let done = 0; // points already drawn up to
  let width = base;

  const style = (ctx) => (tool === 'pencil' || tool === 'crayon') ? grains.pattern(ctx, tool, colour) : colour;

  const segment = (ctx, a, c, b, w) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = style(ctx);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    ctx.stroke();
  };

  // Paint gets thinner the faster the finger moves, like a real brush.
  const widthAt = (p, q) => {
    if (tool !== 'paint') return base;
    const speed = Math.hypot(q.x - p.x, q.y - p.y) / Math.max(8, q.t - p.t);
    const target = base * Math.min(1.25, Math.max(0.45, 1.3 - speed * 0.35));
    width = width * 0.75 + target * 0.25;
    return width;
  };

  return {
    draw(ctx) {
      const p = stroke.points;
      for (; done < p.length; done++) {
        const i = done;
        if (i === 0) continue;
        const w = widthAt(p[i - 1], p[i]);
        if (i === 1) segment(ctx, p[0], p[0], mid(p[0], p[1]), w);
        else segment(ctx, mid(p[i - 2], p[i - 1]), p[i - 1], mid(p[i - 1], p[i]), w);
      }
    },
    finish(ctx) {
      this.draw(ctx);
      const p = stroke.points;
      if (!p.length) return;
      if (p.length === 1) {
        ctx.fillStyle = style(ctx);
        ctx.beginPath();
        ctx.arc(p[0].x, p[0].y, base / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      const n = p.length;
      segment(ctx, mid(p[n - 2], p[n - 1]), p[n - 1], p[n - 1], width);
    },
  };
}

function sprayPainter(stroke) {
  const radius = widthFor('spray', stroke.size);
  const random = rng(stroke.seed);
  const perPuff = Math.round(10 + radius * 0.35);
  const dot = Math.max(1.5, radius / 28);
  let done = 0;

  const puff = (ctx, x, y) => {
    for (let k = 0; k < perPuff; k++) {
      const r = radius * Math.sqrt(random());
      const a = random() * Math.PI * 2;
      const s = dot * (0.6 + random() * 0.8);
      ctx.fillRect(x + Math.cos(a) * r - s / 2, y + Math.sin(a) * r - s / 2, s, s);
    }
  };

  return {
    draw(ctx) {
      ctx.fillStyle = stroke.colour;
      const p = stroke.points;
      for (; done < p.length; done++) {
        const i = done;
        if (i === 0) { puff(ctx, p[0].x, p[0].y); continue; }
        const a = p[i - 1];
        const b = p[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (radius * 0.6)));
        for (let s = 1; s <= steps; s++) puff(ctx, a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps);
      }
    },
    finish(ctx) { this.draw(ctx); },
  };
}

/**
 * Pencil and crayon paint with a speckled pattern, so they look grainy instead of
 * smooth. The speckles come from a fixed seed, so they are the same every time.
 */
export function createGrains(makeCanvas) {
  const cache = new Map();
  return {
    pattern(ctx, tool, colour) {
      const key = `${tool}${colour}`;
      let entry = cache.get(key);
      if (!entry) {
        entry = { canvas: grainTile(makeCanvas, tool, colour), patterns: new WeakMap() };
        cache.set(key, entry);
      }
      let pat = entry.patterns.get(ctx);
      if (!pat) {
        pat = ctx.createPattern(entry.canvas, 'repeat');
        entry.patterns.set(ctx, pat);
      }
      return pat;
    },
  };
}

function grainTile(makeCanvas, tool, colour) {
  const size = 64;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const [r, g, b] = hexToRgb(colour);
  const random = rng(tool === 'pencil' ? 7 : 11);
  const fill = tool === 'pencil' ? 0.7 : 0.62;
  const block = tool === 'pencil' ? 1 : 2; // crayon wax leaves bigger gaps
  for (let y = 0; y < size; y += block) {
    for (let x = 0; x < size; x += block) {
      const on = random() < fill;
      const alpha = on ? Math.round(255 * (0.65 + random() * 0.35)) : Math.round(255 * random() * 0.15);
      for (let dy = 0; dy < block; dy++) {
        for (let dx = 0; dx < block; dx++) {
          const i = ((y + dy) * size + (x + dx)) * 4;
          img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = alpha;
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
