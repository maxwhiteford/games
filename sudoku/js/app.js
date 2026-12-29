// Sudoku: the screen. Game rules live in game.js, logic.js and grid.js.

import { h, icon, sheet, confirm, toast, formatTime, registerServiceWorker } from '../../shared/ui.js';
import { keepAwake } from '../../shared/awake.js';
import { userStorage, users, currentUser } from '../../account/household.js';
import { userChip, keepFresh, whoSheet } from '../../account/ui.js';
import { syncAtStart } from '../../account/sync.js';
import { closeSheets } from '../../account/tabs.js';
import * as G from './game.js';
import { LEVELS } from './logic.js';
import { PUZZLES } from './puzzles.js';
import { bit, rowOf, colOf, boxOf, conflicts, UNITS } from './grid.js';

const LEVEL_INFO = {
  easy: { name: 'Easy', blurb: 'Every number can be found by looking along one row, column or box.' },
  medium: { name: 'Medium', blurb: 'Use notes and spot where a number is locked into one line.' },
  hard: { name: 'Hard', blurb: 'Look for pairs and triples hiding in your notes.' },
  expert: { name: 'Expert', blurb: 'Advanced patterns such as X-Wings and XY-Wings.' },
};

// ---------- Saved data ----------

// Each player in the household has their own games and settings.
const store = userStorage('sudoku.v1');
// Signed in: first fetch this player's latest saves from their other devices.
await syncAtStart('sudoku.v1');
const settings = {
  autoNotes: true,       // cross a number off its row, column and box notes
  checkAsYouGo: false,   // show wrong numbers in red straight away
  highlightSame: true,   // highlight every square with the selected number
  showTimer: true,
  ...store.get('settings', {}),
};
let stats = store.get('stats', {}); // level → { started, solved, best, total, clean }
let game = G.fromJSON(store.get('current'));

let kept = true; // was the last save kept? (Not if storage is full.)
const save = () => { if (game) kept = store.set('current', G.toJSON(game)); };
// Changes one level's stats, starting from what is saved: another tab may have
// added to them.
function updateStats(level, change) {
  stats = store.get('stats', stats);
  change(stats[level] ||= { started: 0, solved: 0, best: null, total: 0, clean: 0 });
  store.set('stats', stats);
}
function saveSetting(key, value) {
  Object.assign(settings, store.get('settings', {}), { [key]: value });
  store.set('settings', settings);
}

// The same player can have Sudoku open in two tabs. Every move is saved at
// once, so what is saved is never older than what this tab shows: take it,
// if another tab has played.
function catchUp() {
  const saved = kept && G.fromJSON(store.get('current'));
  if (!saved) return;
  // Everything but the clock. (A list, as a loaded game's fields can be in another order.)
  const moves = (g) => JSON.stringify([g.seed, g.values, g.notes, g.removed, g.hints, g.finished, !!g.counted, g.history, g.future]);
  if (game && moves(saved) === moves(game)) { game.elapsed = Math.max(game.elapsed, saved.elapsed); return; }
  const another = !game || saved.seed !== game.seed;
  game = saved;
  hint = null;
  if (another) {
    selected = Math.max(0, game.values.findIndex((d) => !d));
    paused = false;
    // Such as "Pick a level", which would replace the other tab's new game.
    closeSheets();
  }
  render();
}
// The clock isn't a move: it must never save over another tab's.
const saveClock = () => { catchUp(); save(); };
store.watch((key) => {
  if (key === 'current') { catchUp(); return; }
  Object.assign(settings, store.get('settings', {}));
  stats = store.get('stats', stats);
  if (!key) catchUp();
  render();
});

// ---------- Screen state ----------

let selected = game ? Math.max(0, game.values.findIndex((d) => !d)) : 40;
let notesMode = false;
let paused = false;
let hint = null; // the hint on show, from G.findHint

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
const padEl = $('pad');
const toolsEl = $('tools');
const hintEl = $('hint');

// ---------- Build the board, number pad and tools once ----------

const cells = new Array(81);
for (let b = 0; b < 9; b++) {
  const box = h('div.box', { role: 'presentation' });
  for (let k = 0; k < 9; k++) {
    const i = (((b / 3) | 0) * 3 + ((k / 3) | 0)) * 9 + (b % 3) * 3 + (k % 3);
    const cell = h('button.cell', {
      type: 'button', role: 'gridcell', tabindex: '-1',
      'aria-rowindex': rowOf(i) + 1, 'aria-colindex': colOf(i) + 1,
      onclick: () => { select(i); },
    });
    cell.style.setProperty('--r', rowOf(i));
    cell.style.setProperty('--c', colOf(i));
    cells[i] = cell;
    box.append(cell);
  }
  boardEl.append(box);
}

const keys = [];
for (let d = 1; d <= 9; d++) {
  const key = h('button.key', { type: 'button', 'aria-label': String(d), onclick: () => input(d) },
    h('span.kd', String(d)), h('small.kc'));
  keys[d] = key;
  padEl.append(key);
}

const tool = (name, label, onclick) => h('button.tool', { type: 'button', onclick }, icon(name, 22), h('span', label));
const tools = {
  undo: tool('undo', 'Undo', () => { if (game && G.undo(game)) changed(); }),
  erase: tool('erase', 'Erase', () => { if (game && G.erase(game, selected)) changed(); }),
  notes: tool('pencil', 'Notes', () => { notesMode = !notesMode; render(); }),
  hint: tool('hint', 'Hint', showHint),
};
tools.notes.append(h('span.pip', 'Off'));
toolsEl.append(...Object.values(tools));

userChip($('who'));
keepFresh();
$('menu').append(icon('more', 22));
$('menu').addEventListener('click', openMenu);
$('timer').addEventListener('click', () => setPaused(!paused));
$('resume').addEventListener('click', () => setPaused(false));

// ---------- Drawing ----------

function render() {
  const has = !!game;
  document.body.classList.toggle('no-game', !has);
  if (!has) return;

  const sel = selected;
  const selDigit = game.values[sel];
  const clash = conflicts(game.values);
  const hintCells = new Set(hint?.cells || []);
  const hintUnits = new Set();
  for (const u of hint?.step?.units || []) for (const i of UNITS[u]) hintUnits.add(i);
  const elim = new Map();
  for (const [i, d] of hint?.step?.eliminate || []) elim.set(i, (elim.get(i) || 0) | bit(d));

  for (let i = 0; i < 81; i++) {
    const cell = cells[i];
    const v = game.values[i];
    const given = G.isGiven(game, i);
    const peer = !hint && i !== sel && (rowOf(i) === rowOf(sel) || colOf(i) === colOf(sel) || boxOf(i) === boxOf(sel));
    const same = !hint && settings.highlightSame && selDigit && v === selDigit && i !== sel;
    const cls = cell.classList;
    cls.toggle('given', given);
    cls.toggle('selected', !hint && i === sel);
    cls.toggle('peer', peer);
    cls.toggle('same', !!same);
    cls.toggle('clash', clash.has(i) && !given);
    cls.toggle('clash-given', clash.has(i) && given);
    cls.toggle('wrong', !given && (settings.checkAsYouGo || hint?.kind === 'mistake') && G.isWrong(game, i));
    cls.toggle('hint-cell', hintCells.has(i));
    cls.toggle('hint-unit', hintUnits.has(i) && !hintCells.has(i));
    cls.toggle('hint-elim', elim.has(i));

    // Contents: a number, or the notes grid (plus options a hint rules out).
    const noteMask = v ? 0 : game.notes[i] | (elim.get(i) || 0);
    const key = `${v}|${noteMask}|${elim.get(i) || 0}|${settings.highlightSame && !v ? selDigit : 0}`;
    if (cell.dataset.key !== key) {
      cell.dataset.key = key;
      if (v) {
        cell.replaceChildren(h('span.v', String(v)));
      } else if (noteMask) {
        const notes = h('span.notes');
        for (let d = 1; d <= 9; d++) {
          const on = noteMask & bit(d);
          const x = (elim.get(i) || 0) & bit(d);
          notes.append(h(`span${x ? '.x' : ''}${on && d === selDigit && settings.highlightSame ? '.match' : ''}`, on ? String(d) : ''));
        }
        cell.replaceChildren(notes);
      } else {
        cell.replaceChildren();
      }
    }
    const what = v ? String(v) : game.notes[i] ? `notes ${[...Array(9)].map((_, k) => k + 1).filter((d) => game.notes[i] & bit(d)).join(' ')}` : 'empty';
    cell.setAttribute('aria-label', `Row ${rowOf(i) + 1}, column ${colOf(i) + 1}, ${given ? 'given ' : ''}${what}`);
    cell.tabIndex = i === sel ? 0 : -1;
  }

  // Number pad: how many of each number are still to place.
  const n = G.counts(game);
  for (let d = 1; d <= 9; d++) {
    const left = 9 - n[d];
    keys[d].querySelector('.kc').textContent = left > 0 ? String(left) : '';
    keys[d].classList.toggle('done', left <= 0);
    keys[d].classList.toggle('current', !!selDigit && d === selDigit);
  }
  padEl.classList.toggle('notes-mode', notesMode);

  tools.undo.disabled = !game.history.length || game.finished;
  tools.erase.disabled = game.finished || G.isGiven(game, sel) || (!game.values[sel] && !game.notes[sel]);
  tools.notes.setAttribute('aria-pressed', String(notesMode));
  tools.notes.querySelector('.pip').textContent = notesMode ? 'On' : 'Off';
  tools.hint.disabled = game.finished;

  $('level').textContent = LEVEL_INFO[game.level].name;
  renderTimer();
  $('paused').hidden = !paused;
  boardEl.classList.toggle('is-paused', paused);
  boardEl.classList.toggle('solved', game.finished);
  renderHint();
}

function renderTimer() {
  const t = $('timer');
  t.hidden = !settings.showTimer || !game;
  if (!game) return;
  t.textContent = formatTime(game.elapsed);
  t.setAttribute('aria-label', paused ? 'Resume' : `Pause (time ${formatTime(game.elapsed)})`);
  t.classList.toggle('is-paused', paused);
}

function renderHint() {
  hintEl.hidden = !hint;
  toolsEl.hidden = padEl.hidden = !!hint;
  if (!hint) return;
  const title = hint.kind === 'mistake' ? 'Check these' : hint.kind === 'reveal' ? 'A free number' : hint.step.technique;
  const action = hint.kind === 'mistake' ? 'Take out' : hint.kind === 'reveal' || hint.step.place ? 'Fill it in' : 'Cross them off';
  hintEl.replaceChildren(...[
    h('div.hint-head', icon('hint', 18), h('b', title),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close hint', onclick: closeHint }, icon('x', 18))),
    h('p', hint.text),
    hint.kind === 'step' && !hint.step.place
      ? h('p.faint.small', 'The red numbers can be crossed off your notes.')
      : null,
    h('div.hint-actions',
      h('button.btn', { type: 'button', onclick: closeHint }, 'Got it'),
      h('button.btn.primary', { type: 'button', onclick: acceptHint }, action)),
  ].filter(Boolean));
}

// ---------- Input ----------

function select(i) {
  if (!game || paused) return;
  if (hint) closeHint();
  selected = i;
  render();
  cells[i].focus({ preventScroll: true });
}

function input(d) {
  if (!game || paused || game.finished) return;
  if (hint) hint = null;
  const ok = notesMode && !game.values[selected]
    ? G.toggleNote(game, selected, d)
    : G.setDigit(game, selected, d, { autoNotes: settings.autoNotes });
  if (ok) changed();
  else if (G.isGiven(game, selected)) nudge();
}

function nudge() {
  cells[selected].classList.remove('nudge');
  void cells[selected].offsetWidth;
  cells[selected].classList.add('nudge');
}

function changed() {
  hint = null;
  save();
  render();
  if (game.finished && !game.counted) finish();
}

function showHint() {
  if (!game || game.finished || paused) return;
  hint = G.findHint(game);
  render();
}

function closeHint() {
  hint = null;
  render();
}

function acceptHint() {
  const shown = hint;
  hint = null;
  if (shown.kind !== 'mistake') {
    const place = shown.kind === 'reveal' ? shown.place : shown.step.place;
    if (place) selected = place[0];
  }
  G.applyHint(game, shown, { autoNotes: settings.autoNotes });
  changed();
}

// Keyboard: arrows move, 1–9 write, Backspace erases, N toggles notes,
// H hints, P pauses, Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z or Ctrl+Y redoes.
document.addEventListener('keydown', (e) => {
  if (!game || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && (k === 'z' || k === 'Z')) {
    e.preventDefault();
    if (e.shiftKey ? G.redo(game) : G.undo(game)) changed();
    return;
  }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); if (G.redo(game)) changed(); return; }
  if (mod || e.altKey) return;
  if (k === 'p' || k === 'P') { setPaused(!paused); return; }
  if (paused) return;
  if (k === 'Escape' && hint) { closeHint(); return; }
  if (/^[1-9]$/.test(k)) { e.preventDefault(); input(+k); return; }
  if (k === 'Backspace' || k === 'Delete' || k === '0') { e.preventDefault(); if (G.erase(game, selected)) changed(); return; }
  if (k === 'n' || k === 'N') { notesMode = !notesMode; render(); return; }
  if (k === 'h' || k === 'H') { showHint(); return; }
  if (k === 'Enter' && hint) { acceptHint(); return; }
  const move = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[k];
  if (move) {
    e.preventDefault();
    let r = rowOf(selected), c = colOf(selected);
    if (move === -9) r = (r + 8) % 9;
    if (move === 9) r = (r + 1) % 9;
    if (move === -1) c = (c + 8) % 9;
    if (move === 1) c = (c + 1) % 9;
    select(r * 9 + c);
  }
});

// ---------- Clock ----------

function setPaused(p) {
  if (!game || game.finished) p = false;
  paused = p;
  if (p) hint = null;
  render();
}

setInterval(() => {
  if (!game || game.finished || paused || document.hidden || document.querySelector('dialog[open]')) return;
  game.elapsed++;
  renderTimer();
  if (game.elapsed % 5 === 0) saveClock();
}, 1000);

document.addEventListener('visibilitychange', () => { if (document.hidden) saveClock(); });
window.addEventListener('pagehide', saveClock);
keepAwake(() => game && !game.finished && !paused);

// ---------- Starting and finishing ----------

function pickIndex(level) {
  const played = store.get('played', {});
  const seen = new Set(played[level] || []);
  if (seen.size >= PUZZLES[level].length) seen.clear();
  const open = PUZZLES[level].map((_, i) => i).filter((i) => !seen.has(i));
  const index = open[Math.floor(Math.random() * open.length)];
  seen.add(index);
  played[level] = [...seen];
  store.set('played', played);
  return index;
}

function start(level) {
  game = G.newGame(level, { index: pickIndex(level) });
  updateStats(level, (s) => { s.started++; });
  selected = game.values.findIndex((d) => !d);
  notesMode = false;
  paused = false;
  hint = null;
  save();
  render();
  cells[selected]?.focus({ preventScroll: true });
}

async function chooseLevel({ dismissible = true } = {}) {
  let switching = false;
  const level = await sheet({
    title: 'New game',
    dismissible,
    stack: true,
    className: 'level-sheet',
    body: h('div',
      h('p.muted', 'Pick a level. Every puzzle has exactly one answer and can be solved without guessing.'),
      users().length > 1 ? h('p.muted.level-who', `Playing as ${currentUser().name}. `,
        h('button.linkish', { type: 'button', onclick: (e) => { switching = true; e.currentTarget.closest('dialog').close(); } }, 'Switch player')) : null),
    actions: LEVELS.map((l) => {
      const best = stats[l]?.best;
      return {
        value: l,
        className: 'level-opt',
        label: h('span.lo',
          h('span.lo-top', h('b', LEVEL_INFO[l].name), best != null ? h('span.badge', `Best ${formatTime(best)}`) : null),
          h('span.lo-blurb', LEVEL_INFO[l].blurb)),
      };
    }),
  });
  if (switching) { if (!(await whoSheet())) chooseLevel({ dismissible }); return; }
  if (level) start(level);
  else if (!game) chooseLevel({ dismissible: false });
}

async function newGameFlow() {
  if (game && !game.finished && game.history.length) {
    const ok = await confirm('Start a new game?', 'Your progress on this puzzle will be lost.', { ok: 'New game' });
    if (!ok) return;
  }
  chooseLevel();
}

function finish() {
  game.counted = true;
  const done = game;
  let best, again;
  updateStats(game.level, (s) => {
    s.solved++;
    s.total += game.elapsed;
    if (!game.hints) s.clean++;
    best = s.best == null || game.elapsed < s.best;
    if (best) s.best = game.elapsed;
    again = s.solved > 1;
  });
  save();
  render();
  setTimeout(async () => {
    if (game !== done) return; // another tab has started a new one
    const choice = await sheet({
      title: 'Solved!',
      body: h('div.done',
        h('div.stats',
          h('div.stat', h('div.v', formatTime(game.elapsed)), h('div.k', best && again ? 'New best time' : 'Time')),
          h('div.stat', h('div.v', LEVEL_INFO[game.level].name), h('div.k', 'Level')),
          h('div.stat', h('div.v', String(game.hints)), h('div.k', game.hints === 1 ? 'Hint' : 'Hints'))),
        game.hints ? null : h('p.muted', 'No hints. Nicely done.')),
      actions: [
        { label: 'Change level', value: 'level' },
        { label: `Another ${LEVEL_INFO[game.level].name.toLowerCase()} one`, value: 'again', primary: true },
      ],
    });
    if (choice === 'again') start(game.level);
    else if (choice === 'level') chooseLevel();
  }, 900);
}

// ---------- Menu and sheets ----------

async function openMenu() {
  const item = (iconName, text) => h('span.menu-item', icon(iconName, 20), text);
  const choice = await sheet({
    title: 'Sudoku',
    stack: true,
    className: 'menu-sheet',
    actions: [
      { label: item('play', 'New game'), value: 'new', className: 'menu-opt' },
      { label: item('restart', 'Restart this puzzle'), value: 'restart', className: 'menu-opt', disabled: !game || game.finished },
      { label: item('sparkle', 'Fill in all notes'), value: 'notes', className: 'menu-opt', disabled: !game || game.finished },
      { label: item('stats', 'Statistics'), value: 'stats', className: 'menu-opt' },
      { label: item('settings', 'Settings'), value: 'settings', className: 'menu-opt' },
      { label: item('help', 'How to play'), value: 'help', className: 'menu-opt' },
      { label: item('people', `Switch player (${currentUser().name})`), value: 'who', className: 'menu-opt' },
    ],
  });
  if (choice === 'who') whoSheet();
  if (choice === 'new') newGameFlow();
  if (choice === 'restart' && await confirm('Restart this puzzle?', 'Every number and note you have added will be cleared. You can undo this.', { ok: 'Restart' })) {
    if (G.restart(game)) changed();
  }
  if (choice === 'notes' && G.fillNotes(game)) { changed(); toast('Notes filled in for every empty square.'); }
  if (choice === 'stats') showStats();
  if (choice === 'settings') showSettings();
  if (choice === 'help') showHelp();
}

function showStats() {
  const rows = LEVELS.map((l) => {
    const s = stats[l] || {};
    const avg = s.solved ? formatTime(s.total / s.solved) : '–';
    return h('div.stat-row',
      h('h3', LEVEL_INFO[l].name),
      h('div.stats',
        h('div.stat', h('div.v', String(s.solved || 0)), h('div.k', 'Solved')),
        h('div.stat', h('div.v', s.best != null ? formatTime(s.best) : '–'), h('div.k', 'Best')),
        h('div.stat', h('div.v', avg), h('div.k', 'Average')),
        h('div.stat', h('div.v', String(s.clean || 0)), h('div.k', 'No hints'))));
  });
  sheet({ title: 'Statistics', body: h('div.stat-list', rows), actions: [{ label: 'Done', value: true, primary: true }] });
}

function showSettings() {
  const row = (key, label, hintText) => h('label.switch-row',
    h('span', h('span.label', label), h('span.hint', hintText)),
    h('input.switch', {
      type: 'checkbox', checked: settings[key],
      onchange: (e) => { saveSetting(key, e.target.checked); render(); },
    }));
  sheet({
    title: 'Settings',
    body: h('div',
      row('autoNotes', 'Tidy notes automatically', 'Writing a number crosses it off the notes in its row, column and box.'),
      row('checkAsYouGo', 'Show mistakes straight away', 'Wrong numbers turn red as soon as you write them.'),
      row('highlightSame', 'Highlight matching numbers', 'Selecting a square highlights the same number everywhere.'),
      row('showTimer', 'Show the timer', 'The clock still runs for your statistics when it is hidden.')),
    actions: [{ label: 'Done', value: true, primary: true }],
  });
}

function showHelp() {
  sheet({
    title: 'How to play',
    className: 'help-sheet',
    body: h('div.help',
      h('p', 'Fill the grid so that every row, every column and every 3×3 box contains each number from 1 to 9 exactly once.'),
      h('p', 'Tap a square, then tap a number. Turn on ', h('b', 'Notes'), ' to pencil in the numbers a square could be.'),
      h('p', 'Stuck? ', h('b', 'Hint'), ' explains the next step a person could spot, and points out mistakes first.'),
      h('h3', 'Keyboard'),
      h('ul',
        h('li', h('kbd', '1'), '–', h('kbd', '9'), ' write a number, ', h('kbd', '⌫'), ' erase'),
        h('li', 'Arrow keys move, ', h('kbd', 'N'), ' notes, ', h('kbd', 'H'), ' hint, ', h('kbd', 'P'), ' pause'),
        h('li', h('kbd', 'Ctrl'), ' + ', h('kbd', 'Z'), ' undo, add ', h('kbd', 'Shift'), ' to redo'))),
    actions: [{ label: 'Got it', value: true, primary: true }],
  });
}

// ---------- Start ----------

registerServiceWorker({ name: 'Sudoku' });
render();
if (!game) chooseLevel({ dismissible: false });
else if (game.finished) chooseLevel({ dismissible: true });
