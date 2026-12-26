// Draws a backgammon board as SVG. Used by every game screen and by the
// guide's diagrams.
//
// The board is drawn from one player's side (`viewer`): their home board is
// bottom right and they move anticlockwise, from top right round to bottom
// right. Positions and moves are given in each player's own numbering (see
// engine.js); this file turns them into places on the board.

import { BAR, OFF } from './engine.js';

const W = 600, H = 424, F = 12, PW = 40, BW = 36, TH = 170, R = 17;
const LEFT = F, BAR_X = F + 6 * PW, RIGHT = BAR_X + BW, TRAY_X = RIGHT + 6 * PW + F, TRAY_W = 48;
const MID = H / 2;

// Centre x of the viewer's point i, and whether it is on the top half.
function column(i) {
  if (i <= 6) return { x: RIGHT + (6 - i) * PW + PW / 2, top: false };
  if (i <= 12) return { x: LEFT + (12 - i) * PW + PW / 2, top: false };
  if (i <= 18) return { x: LEFT + (i - 13) * PW + PW / 2, top: true };
  return { x: RIGHT + (i - 19) * PW + PW / 2, top: true };
}

const spacing = (n) => (n <= 5 ? 2 * R : (TH - 2 * R) / (n - 1));

// Centre of the k-th checker (0 = against the edge) on a point holding n.
function slot(i, k, n) {
  const c = column(i);
  const d = spacing(Math.max(n, k + 1));
  return { x: c.x, y: c.top ? F + R + k * d : H - F - R - k * d };
}

// Bar checkers: the viewer's sit below the middle, the other side's above.
function barSlot(isViewer, k) {
  const x = BAR_X + BW / 2;
  const d = Math.min(2 * R, 140 / Math.max(k + 1, 4));
  return { x, y: isViewer ? MID + 30 + k * d : MID - 30 - k * d };
}

const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };

function die(x, y, size, value, cls) {
  const s = size / 2, o = size * 0.26, r = size * 0.09;
  const dots = PIPS[value].map(([a, b]) => `<circle cx="${x + a * o}" cy="${y + b * o}" r="${r}"/>`).join('');
  return `<g class="die ${cls}"><rect x="${x - s}" y="${y - s}" width="${size}" height="${size}" rx="${size * 0.18}"/>${dots}</g>`;
}

export class BoardView {
  // onPoint(point) gets a point in the mover's numbering: 1–24, 25 for the
  // bar or 0 for bearing off.
  constructor({ onPoint = null, small = false, label = 'Backgammon board' } = {}) {
    this.el = document.createElement('div');
    this.el.className = 'board' + (small ? ' small' : '');
    this.el.setAttribute('role', 'img');
    this.el.setAttribute('aria-label', label);
    this.onPoint = onPoint;
    this.opts = null;
    if (onPoint) {
      this.el.addEventListener('click', (e) => {
        const hit = e.target.closest('[data-pt]');
        if (!hit || !this.opts) return;
        const v = Number(hit.dataset.pt);
        const mover = this.opts.mover ?? this.opts.viewer;
        let pt = v;
        if (v >= 1 && v <= 24 && mover !== this.opts.viewer) pt = 25 - v;
        this.onPoint(pt);
      });
    }
  }

  // opts: { pos, viewer, mover, dice: [{ value, used, side }], diceSide,
  //   cube: { enabled, value, owner }, selected, targets, movable,
  //   last: { side, steps }, arrows: [{ side, from, to }], numbers, flash }
  render(opts) {
    this.opts = opts;
    const { pos, viewer = 0 } = opts;
    const mover = opts.mover ?? viewer;
    // A player's point as the viewer's point.
    const view = (side, i) => (side === viewer ? i : 25 - i);
    const out = [];
    out.push(`<rect class="frame" x="0" y="0" width="${W}" height="${H}" rx="14"/>`);
    out.push(`<rect class="felt" x="${LEFT}" y="${F}" width="${6 * PW}" height="${H - 2 * F}"/>`);
    out.push(`<rect class="felt" x="${RIGHT}" y="${F}" width="${6 * PW}" height="${H - 2 * F}"/>`);
    out.push(`<rect class="bar" x="${BAR_X}" y="${F}" width="${BW}" height="${H - 2 * F}"/>`);
    out.push(`<rect class="tray" x="${TRAY_X}" y="${F}" width="${TRAY_W}" height="${H - 2 * F}" rx="6"/>`);

    const lastPts = new Set();
    if (opts.last?.steps) for (const s of opts.last.steps) { if (s.from !== BAR) lastPts.add(view(opts.last.side, s.from)); if (s.to !== OFF) lastPts.add(view(opts.last.side, s.to)); }
    const sel = opts.selected != null && opts.selected >= 1 && opts.selected <= 24 ? view(mover, opts.selected) : null;
    const targets = new Set((opts.targets || []).filter((t) => t >= 1 && t <= 24).map((t) => view(mover, t)));
    const movable = new Set((opts.movable || []).filter((t) => t >= 1 && t <= 24).map((t) => view(mover, t)));

    // Points (triangles) and their numbers, from the viewer's side.
    for (let i = 1; i <= 24; i++) {
      const c = column(i);
      const base = c.top ? F : H - F;
      const tip = c.top ? F + TH : H - F - TH;
      const cls = ['pt', i % 2 ? 'a' : 'b'];
      if (lastPts.has(i)) cls.push('last');
      out.push(`<path class="${cls.join(' ')}" d="M${c.x - PW / 2 + 1} ${base} L${c.x} ${tip} L${c.x + PW / 2 - 1} ${base} Z"/>`);
      if (sel === i) out.push(`<rect class="col-sel" x="${c.x - PW / 2}" y="${c.top ? F : MID}" width="${PW}" height="${MID - F}"/>`);
      if (opts.numbers !== false) out.push(`<text class="num" x="${c.x}" y="${c.top ? F - 2.5 : H - 2.5}">${i}</text>`);
    }

    // Checkers on the points.
    for (let side = 0; side < 2; side++) {
      for (let i = 1; i <= 24; i++) {
        const n = pos[side][i];
        if (!n) continue;
        const v = view(side, i);
        for (let k = 0; k < n; k++) {
          const p = slot(v, k, n);
          const top = k === n - 1;
          const cls = ['ck', side ? 'dark' : 'light'];
          if (top && side === mover && movable.has(v)) cls.push('can');
          if (top && sel === v && side === mover) cls.push('sel');
          if (top && opts.flash && opts.flash.side === side && opts.flash.point === i) cls.push('flash');
          out.push(`<circle class="${cls.join(' ')}" cx="${p.x}" cy="${p.y}" r="${R - 1}"/>`);
        }
        if (n > 5) {
          const p = slot(v, n - 1, n);
          out.push(`<text class="count ${side ? 'dark' : 'light'}" x="${p.x}" y="${p.y + 4.5}">${n}</text>`);
        }
      }
      // The bar.
      const nb = pos[side][BAR];
      for (let k = 0; k < nb; k++) {
        const p = barSlot(side === viewer, k);
        const cls = ['ck', side ? 'dark' : 'light'];
        if (k === nb - 1 && side === mover && (opts.movable || []).includes(BAR)) cls.push('can');
        if (k === nb - 1 && side === mover && opts.selected === BAR) cls.push('sel');
        out.push(`<circle class="${cls.join(' ')}" cx="${p.x}" cy="${p.y}" r="${R - 1}"/>`);
      }
      if (nb > 1) { const p = barSlot(side === viewer, nb - 1); out.push(`<text class="count ${side ? 'dark' : 'light'}" x="${p.x}" y="${p.y + 4.5}">${nb}</text>`); }
      // Borne off: thin slabs in the tray, the viewer's at the bottom.
      const no = pos[side][OFF];
      for (let k = 0; k < no; k++) {
        const y = side === viewer ? H - F - 6 - (k + 1) * 9 : F + 6 + k * 9;
        out.push(`<rect class="slab ${side ? 'dark' : 'light'}" x="${TRAY_X + 6}" y="${y}" width="${TRAY_W - 12}" height="8" rx="2"/>`);
      }
    }

    // Where the selected checker can go.
    for (const t of targets) {
      const n = pos[mover][t === undefined ? 0 : (mover === viewer ? t : 25 - t)] || 0;
      const p = slot(t, n, n + 1);
      out.push(`<circle class="ghost" cx="${p.x}" cy="${p.y}" r="${R - 3}"/>`);
    }
    if ((opts.targets || []).includes(OFF)) {
      const yTop = mover === viewer ? MID : F;
      out.push(`<rect class="tray-target" x="${TRAY_X + 2}" y="${yTop + 2}" width="${TRAY_W - 4}" height="${MID - F - 4}" rx="6"/>`);
    }

    // The doubling cube, in the tray: middle when nobody owns it.
    if (opts.cube?.enabled) {
      const c = opts.cube;
      const y = c.owner === -1 ? MID : c.owner === viewer ? MID + 46 : MID - 46;
      out.push(`<g class="cube"><rect x="${TRAY_X + 6}" y="${y - 18}" width="36" height="36" rx="6"/><text x="${TRAY_X + 24}" y="${y + 6}">${c.value === 1 ? 64 : c.value}</text></g>`);
    }

    // Dice: on the right of whoever rolled them.
    if (opts.dice?.length) {
      const leftSide = opts.diceSide != null && opts.diceSide !== viewer;
      const cx = leftSide ? LEFT + 3 * PW : RIGHT + 3 * PW;
      const size = opts.dice.length > 2 ? 30 : 38;
      const gap = size + 8;
      const x0 = cx - ((opts.dice.length - 1) * gap) / 2;
      opts.dice.forEach((d, k) => out.push(die(x0 + k * gap, MID, size, d.value, `${d.side ? 'dark' : 'light'}${d.used ? ' used' : ''}${opts.diceFaded ? ' faded' : ''}`)));
    }

    // Arrows, for the guide.
    if (opts.arrows) {
      out.push('<defs><marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrow-head"/></marker></defs>');
      for (const a of opts.arrows) {
        const fromN = a.from === BAR ? 0 : pos[a.side][a.from];
        const p1 = a.from === BAR ? barSlot(a.side === viewer, 0) : slot(view(a.side, a.from), Math.max(fromN - 1, 0), Math.max(fromN, 1));
        let p2;
        if (a.to === OFF) p2 = { x: TRAY_X + TRAY_W / 2, y: a.side === viewer ? H - 60 : 60 };
        else { const tv = view(a.side, a.to); const n = pos[a.side][a.to] || 0; p2 = slot(tv, n, n + 1); }
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2 + (column(view(a.side, a.from === BAR ? 24 : a.from)).top ? 40 : -40);
        out.push(`<path class="arrow${a.bad ? ' bad' : ''}" d="M${p1.x} ${p1.y} Q${mx} ${my} ${p2.x} ${p2.y}" marker-end="url(#ah)"/>`);
      }
    }

    // Labels, for the guide.
    for (const l of opts.labels || []) out.push(`<text class="label" x="${l.x}" y="${l.y}">${l.text}</text>`);

    // Tap areas: each point's half of the board, the bar and the tray.
    if (this.onPoint) {
      for (let i = 1; i <= 24; i++) {
        const c = column(i);
        out.push(`<rect class="hit" data-pt="${i}" x="${c.x - PW / 2}" y="${c.top ? 0 : MID}" width="${PW}" height="${MID}"/>`);
      }
      out.push(`<rect class="hit" data-pt="${BAR}" x="${BAR_X}" y="0" width="${BW}" height="${H}"/>`);
      out.push(`<rect class="hit" data-pt="${OFF}" x="${TRAY_X - 6}" y="0" width="${TRAY_W + 12}" height="${H}"/>`);
    }

    this.el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${out.join('')}</svg>`;
  }
}

// Board coordinates, for labels in the guide.
export const GEOMETRY = { W, H, F, PW, BW, TH, R, LEFT, RIGHT, BAR_X, TRAY_X, TRAY_W, MID, column };
