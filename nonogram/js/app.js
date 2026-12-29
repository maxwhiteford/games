// Nonogram: the screens. Rules live in game.js and solver.js.
//
// Two views, chosen by the address: the puzzle library (#) and a puzzle
// (#play/<id>), so the browser's back button works as expected.

import { h, icon, sheet, confirm, formatTime, registerServiceWorker } from '../../shared/ui.js';
import { keepAwake } from '../../shared/awake.js';
import { userStorage, currentUser } from '../../account/household.js';
import { userChip, keepFresh, whoSheet } from '../../account/ui.js';
import { syncAtStart } from '../../account/sync.js';
import * as G from './game.js';
import { PACKS } from './puzzles.js';

// Each player in the household has their own games and settings.
const store = userStorage('nonogram.v1');
// Signed in: first fetch this player's latest saves from their other devices.
await syncAtStart('nonogram.v1');
const settings = {
  autoCross: false,     // cross out the rest of a line once it matches its clues
  showMistakes: false,  // show wrong squares in red straight away
  showTimer: true,
  ...store.get('settings', {}),
};
let solved = store.get('solved', {}); // id → { best, hints }

const loadGame = (id) => G.fromJSON(store.get(`game.${id}`));
let kept = true; // was the last save kept? (Not if storage is full.)
const saveGame = (game) => { kept = store.set(`game.${game.id}`, game); };
function saveSetting(key, value) {
  Object.assign(settings, store.get('settings', {}), { [key]: value });
  store.set('settings', settings);
}

const $ = (id) => document.getElementById(id);
const view = $('view');
const timerEl = $('timer');
userChip($('who'));
keepFresh();
$('menu').append(icon('more', 22));
$('menu').addEventListener('click', () => (play ? playMenu() : libraryMenu()));
timerEl.addEventListener('click', () => play && setPaused(!play.paused));

let play = null; // the puzzle on screen: { p, game, paused, tool, hint, cursor, stroke, ... }

// ---------- Other tabs ----------

// The same player can have a puzzle open in two tabs. Every move is saved at
// once, so what is saved is never older than what this tab shows: take it,
// if another tab has played.
function catchUp() {
  if (!play || play.stroke || !kept) return;
  const saved = loadGame(play.p.id);
  if (!saved) return;
  const { game } = play;
  // Everything but the clock. (A list, as a loaded game's fields can be in another order.)
  const moves = (g) => JSON.stringify([g.cells, g.hints, g.finished, !!g.counted, g.history, g.future]);
  if (moves(saved) === moves(game)) { game.elapsed = Math.max(game.elapsed, saved.elapsed); return; }
  play.game = saved;
  play.hint = null;
  renderPlay();
}
// The clock isn't a move: it must never save over another tab's.
function saveClock() {
  if (!play || play.stroke) return;
  catchUp();
  saveGame(play.game);
}
store.watch((key) => {
  if (key?.startsWith('game.')) { catchUp(); return; }
  Object.assign(settings, store.get('settings', {}));
  solved = store.get('solved', solved);
  if (!play) { const y = window.scrollY; showLibrary(); window.scrollTo(0, y); return; }
  if (!key) catchUp();
  renderPlay();
});

// ---------- Routing ----------

function route() {
  const m = location.hash.match(/^#play\/([\w-]+)$/);
  if (play) leavePlay();
  if (m && G.PUZZLES.has(m[1])) openPuzzle(G.PUZZLES.get(m[1]));
  else showLibrary();
}
window.addEventListener('hashchange', route);

// ---------- Library ----------

function showLibrary() {
  document.title = 'Nonogram';
  $('title').textContent = 'Nonogram';
  $('back').href = '../';
  $('back-label').textContent = 'Games';
  timerEl.hidden = true;
  document.body.className = 'library-view';

  const sections = PACKS.map((pack) => {
    const done = pack.puzzles.filter((p) => solved[p.id]).length;
    return h('section.pack',
      h('div.pack-head',
        h('h2', pack.name),
        h('span.badge', `${pack.size}×${pack.size}`),
        h('span.pack-count.faint', `${done} of ${pack.puzzles.length} solved`)),
      h('div.cards', pack.puzzles.map((def, n) => card(G.PUZZLES.get(def.id), n + 1))));
  });
  view.replaceChildren(h('div.page.library',
    h('p.intro.muted', 'Fill in squares to match the number clues and uncover a hidden picture. Every puzzle has exactly one answer and can be solved without guessing.'),
    sections));
}

function card(p, n) {
  const win = solved[p.id];
  const game = win ? null : loadGame(p.id);
  const started = game && game.cells.some((v) => v !== G.UNKNOWN);
  const canvas = h('canvas.thumb', { width: 96, height: 96, 'aria-hidden': 'true' });
  drawThumb(canvas, p, win ? p.solution : game?.cells, !!win);
  return h('a.card.puzzle-card', { href: `#play/${p.id}`, class: win ? 'is-solved' : '' },
    canvas,
    h('span.pc-name', win ? p.name : `Puzzle ${n}`),
    h('span.pc-sub', win
      ? [icon('check', 14), formatTime(win.best)]
      : started ? 'In progress' : '\u00a0'));
}

function cssVar(name) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

function drawThumb(canvas, p, cells, isSolved) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const cs = size / p.width;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = cssVar('--surface-3');
  ctx.fillRect(0, 0, size, size);
  if (!cells) {
    // Unsolved: a faint grid with a question mark.
    ctx.strokeStyle = cssVar('--border');
    ctx.lineWidth = 1;
    for (let k = 1; k < p.width; k++) {
      ctx.beginPath(); ctx.moveTo(Math.round(k * cs) + 0.5, 0); ctx.lineTo(Math.round(k * cs) + 0.5, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, Math.round(k * cs) + 0.5); ctx.lineTo(size, Math.round(k * cs) + 0.5); ctx.stroke();
    }
    ctx.fillStyle = cssVar('--ink-3');
    ctx.font = `800 ${size * 0.42}px Nunito, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', size / 2, size / 2 + 2);
    return;
  }
  ctx.fillStyle = isSolved ? p.color : cssVar('--ink-3');
  cells.forEach((v, i) => {
    if (v !== G.FILLED) return;
    const x = (i % p.width) * cs, y = ((i / p.width) | 0) * cs;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(cs), Math.ceil(cs));
  });
}

function libraryMenu() {
  sheet({
    title: 'Nonogram', stack: true, className: 'menu-sheet',
    actions: [
      { label: menuItem('settings', 'Settings'), value: 'settings', className: 'menu-opt' },
      { label: menuItem('help', 'How to play'), value: 'help', className: 'menu-opt' },
      { label: menuItem('people', `Switch player (${currentUser().name})`), value: 'who', className: 'menu-opt' },
    ],
  }).then((v) => { if (v === 'settings') showSettings(); if (v === 'help') showHelp(); if (v === 'who') whoSheet(); });
}

const menuItem = (name, text) => h('span.menu-item', icon(name, 20), text);

// ---------- Playing ----------

function openPuzzle(p) {
  const game = loadGame(p.id) || G.newGame(p);
  play = { p, game, paused: false, tool: G.FILLED, hint: null, cursor: 0, stroke: null, activeRow: -1, activeCol: -1 };
  document.body.className = 'play-view';
  document.title = `${puzzleTitle(p)} · Nonogram`;
  $('title').textContent = puzzleTitle(p);
  $('back').href = '#';
  $('back-label').textContent = 'Puzzles';
  buildBoard();
  renderPlay();
  fitBoard();
}

const puzzleTitle = (p) => (solved[p.id] ? p.name : `${p.packName} ${p.number}`);

function leavePlay() {
  if (play) play.stroke = null;
  saveClock();
  play = null;
}

function buildBoard() {
  const { p } = play;
  const board = h('div.board', { role: 'grid', 'aria-label': `${p.width} by ${p.height} puzzle`, style: { '--w': p.width, '--h': p.height } });
  board.append(h('div.corner'));
  play.colClues = p.cols.map((clues, c) => {
    const el = h('div.clue.col-clue', { style: { gridColumn: c + 2, gridRow: 1 }, class: thick(c, p.width) ? 'thick' : '' },
      (clues.length ? clues : [0]).map((n) => h('span', String(n))));
    board.append(el);
    return el;
  });
  play.rowClues = p.rows.map((clues, r) => {
    const el = h('div.clue.row-clue', { style: { gridColumn: 1, gridRow: r + 2 }, class: thick(r, p.height) ? 'thick' : '' },
      (clues.length ? clues : [0]).map((n) => h('span', String(n))));
    board.append(el);
    return el;
  });
  play.cells = [];
  for (let r = 0; r < p.height; r++) {
    for (let c = 0; c < p.width; c++) {
      const i = r * p.width + c;
      const cls = [thick(c, p.width) ? 'tr' : '', thick(r, p.height) ? 'tb' : '', c === 0 ? 'l0' : '', r === 0 ? 't0' : ''].filter(Boolean).join(' ');
      const el = h('div.cell', { role: 'gridcell', 'data-i': i, class: cls, style: { gridColumn: c + 2, gridRow: r + 2 } });
      play.cells.push(el);
      board.append(el);
    }
  }
  board.addEventListener('pointerdown', onPointerDown);
  board.addEventListener('pointermove', onPointerMove);
  board.addEventListener('pointerup', onPointerUp);
  board.addEventListener('pointercancel', () => { play.stroke = null; renderPlay(); });
  board.addEventListener('contextmenu', (e) => e.preventDefault());
  play.board = board;

  const seg = h('div.seg', { role: 'group', 'aria-label': 'Tool' },
    h('button', { type: 'button', 'data-tool': G.FILLED, onclick: () => setTool(G.FILLED) }, icon('square', 16), 'Fill'),
    h('button', { type: 'button', 'data-tool': G.CROSSED, onclick: () => setTool(G.CROSSED) }, icon('cross', 16), 'Cross'));
  const tool = (name, label, onclick) => h('button.tool', { type: 'button', onclick }, icon(name, 22), h('span', label));
  play.tools = {
    undo: tool('undo', 'Undo', () => { if (G.undo(play.p, play.game)) changed(); }),
    redo: tool('redo', 'Redo', () => { if (G.redo(play.p, play.game)) changed(); }),
    hint: tool('hint', 'Hint', showHint),
  };
  play.seg = seg;
  play.hintEl = h('div.hint-panel.card', { hidden: true });
  play.bar = h('div.bar', seg, h('div.toolbar', Object.values(play.tools)));
  play.pausedEl = h('div.paused', { hidden: true }, h('p', 'Paused'), h('button.btn.primary', { type: 'button', onclick: () => setPaused(false) }, 'Resume'));
  play.scroll = h('div.board-scroll', board, play.pausedEl);
  view.replaceChildren(h('div.play', play.scroll, h('div.controls', play.hintEl, play.bar)));
}

const thick = (k, n) => (k + 1) % 5 === 0 && k !== n - 1;

// Cell size: as large as fits the screen, but never too small to tap.
function fitBoard() {
  if (!play) return;
  const { p, board, scroll } = play;
  const maxRow = Math.max(...p.rows.map((c) => Math.max(c.length, 1)));
  const maxCol = Math.max(...p.cols.map((c) => Math.max(c.length, 1)));
  const availW = Math.min(view.clientWidth - 16, 900);
  const availH = window.innerHeight - scroll.getBoundingClientRect().top - play.bar.parentElement.offsetHeight - 28;
  const coarse = matchMedia('(pointer: coarse)').matches;
  let cs = 40;
  for (let k = 0; k < 3; k++) {
    const font = Math.max(10.5, Math.min(15, cs * 0.5));
    const rowW = maxRow * (font * 0.72 + 6) + 10;
    const colH = maxCol * (font * 1.12) + 10;
    cs = Math.floor(Math.min((availW - rowW) / p.width, (availH - colH) / p.height, 44));
  }
  cs = Math.max(cs, coarse ? 21 : 16);
  board.style.setProperty('--cs', `${cs}px`);
  board.style.setProperty('--clue-font', `${Math.max(10.5, Math.min(15, cs * 0.5))}px`);
}
window.addEventListener('resize', () => fitBoard());

function setTool(t) {
  play.tool = t;
  renderPlay();
}

// ---------- Drawing the board ----------

function renderPlay() {
  if (!play) return;
  const { p, game, stroke, hint } = play;
  const cells = stroke ? stroke.preview : game.cells;
  const wrong = new Set(settings.showMistakes || hint?.kind === 'mistake' ? G.mistakes(p, { cells }) : []);
  const gains = new Map(hint?.kind === 'line' ? hint.gains : []);
  const hintLine = hint?.kind === 'line' ? (hint.line === 'row' ? G.rowCells(p, hint.index) : G.colCells(p, hint.index)) : [];
  const inHintLine = new Set(hintLine);

  play.cells.forEach((el, i) => {
    const v = cells[i];
    const r = (i / p.width) | 0, c = i % p.width;
    el.classList.toggle('f', v === G.FILLED);
    el.classList.toggle('x', v === G.CROSSED);
    el.classList.toggle('bad', wrong.has(i));
    el.classList.toggle('cursor', !!play.showCursor && i === play.cursor);
    el.classList.toggle('lit', !hint && (r === play.activeRow || c === play.activeCol));
    el.classList.toggle('hint-line', inHintLine.has(i));
    el.classList.toggle('gain-f', gains.get(i) === G.FILLED);
    el.classList.toggle('gain-x', gains.get(i) === G.EMPTY);
    el.setAttribute('aria-label', `Row ${r + 1}, column ${c + 1}, ${v === G.FILLED ? 'filled' : v === G.CROSSED ? 'crossed out' : 'empty'}`);
  });
  const now = { cells };
  p.rows.forEach((_, r) => {
    const el = play.rowClues[r];
    el.classList.toggle('done', G.lineDone(p, now, 'row', r));
    el.classList.toggle('lit', r === play.activeRow || (hint?.line === 'row' && hint.index === r));
  });
  p.cols.forEach((_, c) => {
    const el = play.colClues[c];
    el.classList.toggle('done', G.lineDone(p, now, 'col', c));
    el.classList.toggle('lit', c === play.activeCol || (hint?.line === 'column' && hint.index === c));
  });

  play.board.classList.toggle('won', game.finished);
  play.board.style.setProperty('--picture', p.color);
  play.board.classList.toggle('is-paused', play.paused);
  play.pausedEl.hidden = !play.paused;
  for (const b of play.seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(+b.dataset.tool === play.tool));
  play.tools.undo.disabled = !game.history.length || game.finished;
  play.tools.redo.disabled = !game.future.length || game.finished;
  play.tools.hint.disabled = game.finished;
  play.bar.hidden = !!hint;
  play.hintEl.hidden = !hint;
  if (hint) renderHint();
  renderTimer();
}

function renderTimer() {
  timerEl.hidden = !play || !settings.showTimer;
  if (!play) return;
  timerEl.textContent = formatTime(play.game.elapsed);
  timerEl.classList.toggle('is-paused', play.paused);
  timerEl.setAttribute('aria-label', play.paused ? 'Resume' : `Pause (time ${formatTime(play.game.elapsed)})`);
}

function renderHint() {
  const { hint } = play;
  let title, text, action;
  if (hint.kind === 'mistake') {
    title = 'Check these';
    text = hint.cells.length === 1 ? 'This square isn’t right.' : `These ${hint.cells.length} squares aren’t right.`;
    action = 'Clear them';
  } else {
    const nf = hint.gains.filter(([, v]) => v === G.FILLED).length;
    const nx = hint.gains.length - nf;
    const parts = [];
    if (nf) parts.push(`${nf} square${nf === 1 ? '' : 's'} to fill`);
    if (nx) parts.push(`${nx} to cross out`);
    title = `${hint.line === 'row' ? 'Row' : 'Column'} ${hint.index + 1}`;
    text = `Compare this ${hint.line}’s clues with what is already marked: there ${nf + nx === 1 ? 'is' : 'are'} ${parts.join(' and ')}. Try every way the clues could fit; the squares that come out the same every time are certain.`;
    action = 'Show me';
  }
  play.hintEl.replaceChildren(
    h('div.hint-head', icon('hint', 18), h('b', title),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close hint', onclick: closeHint }, icon('x', 18))),
    h('p', text),
    h('div.hint-actions',
      h('button.btn', { type: 'button', onclick: closeHint }, 'Got it'),
      h('button.btn.primary', { type: 'button', onclick: acceptHint }, action)));
}

// ---------- Input: tap and drag ----------

function cellAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest?.('.cell');
  return el && play.board.contains(el) ? +el.dataset.i : -1;
}

function onPointerDown(e) {
  if (!play || play.paused || play.game.finished) return;
  const i = cellAt(e.clientX, e.clientY);
  if (i < 0) return;
  e.preventDefault();
  play.board.setPointerCapture(e.pointerId);
  if (play.hint) play.hint = null;
  const target = e.button === 2 || e.shiftKey ? G.CROSSED : play.tool;
  const cur = play.game.cells[i];
  play.stroke = {
    start: i, last: i, axis: null,
    value: target,
    mode: cur === target ? 'clear' : 'set',
  };
  play.showCursor = false;
  play.cursor = i;
  updateStroke(i);
}

function onPointerMove(e) {
  const s = play?.stroke;
  if (!s) return;
  const i = cellAt(e.clientX, e.clientY);
  if (i < 0 || i === s.last) return;
  s.last = i;
  updateStroke(i);
}

function onPointerUp() {
  const s = play?.stroke;
  if (!s) return;
  play.stroke = null;
  const changes = s.indexes;
  const value = s.mode === 'set' ? s.value : G.UNKNOWN;
  if (G.paint(play.p, play.game, changes, value, { autoCross: settings.autoCross && value === G.FILLED })) changed();
  else renderPlay();
}

// The stroke is a straight line from where it started, along the row or
// column the finger first moves in.
function updateStroke(i) {
  const s = play.stroke;
  const { p, game } = play;
  const w = p.width;
  const sr = (s.start / w) | 0, sc = s.start % w;
  const r = (i / w) | 0, c = i % w;
  if (!s.axis && i !== s.start) s.axis = r === sr ? 'row' : c === sc ? 'col' : Math.abs(r - sr) > Math.abs(c - sc) ? 'col' : 'row';
  const line = [];
  if (s.axis === 'row') for (let k = Math.min(sc, c); k <= Math.max(sc, c); k++) line.push(sr * w + k);
  else if (s.axis === 'col') for (let k = Math.min(sr, r); k <= Math.max(sr, r); k++) line.push(k * w + sc);
  else line.push(s.start);
  s.indexes = line.filter((k) => (s.mode === 'set' ? game.cells[k] === G.UNKNOWN || game.cells[k] === s.value : game.cells[k] === s.value));
  s.preview = game.cells.slice();
  for (const k of s.indexes) s.preview[k] = s.mode === 'set' ? s.value : G.UNKNOWN;
  play.activeRow = s.axis === 'col' ? -1 : sr;
  play.activeCol = s.axis === 'row' ? -1 : sc;
  if (s.axis === 'row') play.activeCol = c;
  if (s.axis === 'col') play.activeRow = r;
  renderPlay();
}

// Keyboard: arrows move, Space fills, X crosses, Ctrl/Cmd+Z undo,
// Ctrl/Cmd+Shift+Z or Ctrl+Y redo, H hint, P pause.
document.addEventListener('keydown', (e) => {
  if (!play || document.querySelector('dialog[open]')) return;
  const { p, game } = play;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey ? G.redo(p, game) : G.undo(p, game)) changed(); return; }
  if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); if (G.redo(p, game)) changed(); return; }
  if (mod || e.altKey) return;
  if (e.key === 'p' || e.key === 'P') { setPaused(!play.paused); return; }
  if (play.paused || game.finished) return;
  if (e.key === 'Escape' && play.hint) { closeHint(); return; }
  if (e.key === 'h' || e.key === 'H') { showHint(); return; }
  const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (move) {
    e.preventDefault();
    const r = Math.min(p.height - 1, Math.max(0, ((play.cursor / p.width) | 0) + move[0]));
    const c = Math.min(p.width - 1, Math.max(0, (play.cursor % p.width) + move[1]));
    play.cursor = r * p.width + c;
    play.showCursor = true;
    play.activeRow = r; play.activeCol = c;
    renderPlay();
    return;
  }
  const value = e.key === ' ' || e.key === 'Enter' || e.key === 'f' || e.key === 'F' ? G.FILLED : e.key === 'x' || e.key === 'X' ? G.CROSSED : null;
  if (value != null) {
    e.preventDefault();
    play.showCursor = true;
    const i = play.cursor;
    const next = game.cells[i] === value ? G.UNKNOWN : value;
    if (G.paint(p, game, [i], next, { autoCross: settings.autoCross && next === G.FILLED })) changed();
  }
});

// ---------- Moves, hints and the clock ----------

function changed() {
  const { p, game } = play;
  play.hint = null;
  saveGame(game);
  renderPlay();
  if (game.finished && !game.counted) won();
}

function showHint() {
  if (!play || play.game.finished || play.paused) return;
  play.hint = G.findHint(play.p, play.game);
  renderPlay();
}

function closeHint() {
  play.hint = null;
  renderPlay();
}

function acceptHint() {
  const hint = play.hint;
  play.hint = null;
  G.applyHint(play.p, play.game, hint, { autoCross: settings.autoCross });
  changed();
}

function setPaused(paused) {
  if (!play || play.game.finished) paused = false;
  if (!play) return;
  play.paused = paused;
  if (paused) play.hint = null;
  renderPlay();
}

setInterval(() => {
  if (!play || play.game.finished || play.paused || document.hidden || document.querySelector('dialog[open]')) return;
  play.game.elapsed++;
  renderTimer();
  if (play.game.elapsed % 5 === 0) saveClock();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveClock(); });
window.addEventListener('pagehide', saveClock);
keepAwake(() => play && !play.game.finished && !play.paused);

function nextUnsolved(after) {
  const all = PACKS.flatMap((k) => k.puzzles.map((d) => d.id));
  const from = all.indexOf(after);
  return [...all.slice(from + 1), ...all.slice(0, from)].find((id) => !solved[id]) || null;
}

function won() {
  const { p, game } = play;
  game.counted = true;
  saveGame(game);
  solved = store.get('solved', solved); // another tab may have added to it
  const prev = solved[p.id];
  solved[p.id] = { best: Math.min(prev?.best ?? Infinity, game.elapsed), hints: game.hints };
  store.set('solved', solved);
  $('title').textContent = p.name;
  document.title = `${p.name} · Nonogram`;
  const next = nextUnsolved(p.id);
  setTimeout(async () => {
    if (!play || play.p !== p) return;
    const pic = h('canvas.reveal', { width: 160, height: 160, 'aria-hidden': 'true' });
    drawThumb(pic, p, p.solution, true);
    const choice = await sheet({
      title: `It’s a ${p.name.toLowerCase()}!`,
      body: h('div.won-sheet',
        pic,
        h('div.stats',
          h('div.stat', h('div.v', formatTime(game.elapsed)), h('div.k', 'Time')),
          h('div.stat', h('div.v', `${p.width}×${p.height}`), h('div.k', 'Size')),
          h('div.stat', h('div.v', String(game.hints)), h('div.k', game.hints === 1 ? 'Hint' : 'Hints')))),
      actions: [
        { label: 'All puzzles', value: 'all' },
        next ? { label: 'Next puzzle', value: 'next', primary: true } : null,
      ].filter(Boolean),
    });
    if (choice === 'next' && next) location.hash = `play/${next}`;
    else if (choice === 'all') location.hash = '';
  }, 1100);
}

async function playMenu() {
  const choice = await sheet({
    title: puzzleTitle(play.p), stack: true, className: 'menu-sheet',
    actions: [
      { label: menuItem('restart', 'Restart this puzzle'), value: 'restart', className: 'menu-opt' },
      { label: menuItem('grid', 'All puzzles'), value: 'all', className: 'menu-opt' },
      { label: menuItem('settings', 'Settings'), value: 'settings', className: 'menu-opt' },
      { label: menuItem('help', 'How to play'), value: 'help', className: 'menu-opt' },
      { label: menuItem('people', `Switch player (${currentUser().name})`), value: 'who', className: 'menu-opt' },
    ],
  });
  if (choice === 'who') whoSheet();
  if (choice === 'restart' && await confirm('Restart this puzzle?', 'Every square you have marked will be cleared.', { ok: 'Restart' })) {
    const { p } = play;
    play.game = G.newGame(p);
    changed();
  }
  if (choice === 'all') location.hash = '';
  if (choice === 'settings') showSettings();
  if (choice === 'help') showHelp();
}

function showSettings() {
  const row = (key, label, hintText) => h('label.switch-row',
    h('span', h('span.label', label), h('span.hint', hintText)),
    h('input.switch', {
      type: 'checkbox', checked: settings[key],
      onchange: (e) => { saveSetting(key, e.target.checked); renderPlay(); },
    }));
  sheet({
    title: 'Settings',
    body: h('div',
      row('autoCross', 'Cross out finished lines', 'When a row or column matches its clues, its other squares are crossed out for you.'),
      row('showMistakes', 'Show mistakes straight away', 'Wrong squares turn red as soon as you mark them.'),
      row('showTimer', 'Show the timer', 'The clock still runs for your best times when it is hidden.')),
    actions: [{ label: 'Done', value: true, primary: true }],
  });
}

function showHelp() {
  sheet({
    title: 'How to play',
    className: 'help-sheet',
    body: h('div.help',
      h('p', 'The numbers beside each row and above each column are the lengths of the runs of filled squares in that line, in order. Runs are separated by at least one empty square.'),
      h('p', 'For example, ', h('b', '3 1'), ' means three filled squares in a row, a gap, then one more.'),
      h('p', 'Tap a square to fill it. Switch to ', h('b', 'Cross'), ' (or right-click) to mark squares you know are empty. Drag to mark a whole run at once.'),
      h('p', 'A row or column’s numbers fade once it matches its clues. ', h('b', 'Hint'), ' shows a line you can make progress on, and points out mistakes first.'),
      h('h3', 'Keyboard'),
      h('ul',
        h('li', 'Arrow keys move, ', h('kbd', 'Space'), ' fills, ', h('kbd', 'X'), ' crosses out'),
        h('li', h('kbd', 'H'), ' hint, ', h('kbd', 'P'), ' pause, ', h('kbd', 'Ctrl'), ' + ', h('kbd', 'Z'), ' undo'))),
    actions: [{ label: 'Got it', value: true, primary: true }],
  });
}

// ---------- Start ----------

registerServiceWorker({ name: 'Nonogram' });
route();
