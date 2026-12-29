// Word Tiles: the screens.
//
// Three ways to play:
//  - against the computer, Easy, Medium or Hard (works offline)
//  - two to four people on one device, passing it round; each player's
//    tiles are hidden until they are ready (works offline)
//  - against a friend on their own device, through a link (the server deals
//    the tiles and checks every word)
// None of these are rated. Results of games on this device stay on it.

import { h, icon, sheet, toast, confirm, registerServiceWorker } from '../../shared/ui.js';
import { keepAwake } from '../../shared/awake.js';
import { userStorage, currentUser, users } from '../../account/household.js';
import { userChip, keepFresh, playerSlot, nextPlayer } from '../../account/ui.js';
import { syncAtStart } from '../../account/sync.js';
import { oneTab, elsewhere, closeSheets } from '../../account/tabs.js';
import * as E from './engine.js';
import { BoardView, tile } from './board.js';
import { LEVELS } from './ai.js';
import { renderGuide } from './guide.js';

// Each player in the household has their own games and records.
const store = userStorage('words.v1');
// Signed in: first fetch this player's latest saves from their other devices.
await syncAtStart('words.v1');
const aiSave = oneTab(store, 'ai');
const localSave = oneTab(store, 'local');
const app = document.getElementById('app');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const upper = (w) => w.toUpperCase();
let online = navigator.onLine;
window.addEventListener('online', () => { online = true; if (!location.hash) renderHome(); });
window.addEventListener('offline', () => { online = false; if (!location.hash) renderHome(); });

// ---------- The word list ----------

let WORDS = null;
const wordsReady = fetch('words.txt')
  .then((r) => { if (!r.ok) throw new Error(); return r.text(); })
  .then((t) => { WORDS = E.parseWords(t); })
  .catch(() => toast('Could not load the word list. Check your connection and reload.', { duration: 0 }));
const isWord = (w) => !!WORDS?.has(w);

// ---------- The player ----------
//
// The household's current player (see account/). Word Tiles has no ratings,
// so nothing is sent to a server except in a game with a friend, where the
// name is shown to the other player.

const playerId = () => currentUser().id;
const myName = () => currentUser().name;

const identity = document.getElementById('identity');
function renderIdentity() { userChip(identity); }
keepFresh();

// ---------- Routing ----------

let current = null;

function route() {
  if (current) { current.dispose(); current = null; }
  const hash = location.hash.slice(1);
  if (hash === 'guide' || hash.startsWith('guide/')) return showGuide(hash.split('/')[1]);
  if (hash.startsWith('play/')) return openFriendGame(hash.slice(5));
  if (hash === 'computer' || hash === 'local') {
    const saved = store.get(hash === 'computer' ? 'ai' : 'local');
    if (saved?.game?.phase === 'play') { (hash === 'computer' ? aiSave : localSave).claim(); current = hash === 'computer' ? new AiGame(saved) : new LocalGame(saved); return; }
    location.hash = '';
    return;
  }
  renderHome();
}
window.addEventListener('hashchange', route);
keepAwake(() => current && current.game?.phase !== 'over');

// Another tab now has the game on screen: leave it to that one.
function stepAside() {
  current.dispose();
  current = null;
  closeSheets();
  document.body.className = 'home-view';
  app.replaceChildren(elsewhere(route));
}
store.watch(() => {
  if (!current?.held || current.over) return;
  if (!current.held.mine()) stepAside();
  else if (current.held.changed()) { closeSheets(); route(); }
});

function showGuide(section) {
  document.body.className = 'guide-view';
  app.replaceChildren(renderGuide({ onPlay: (where) => { if (where === 'computer') startComputerGame(); else location.hash = ''; } }));
  if (section) document.getElementById('g-' + section)?.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, 0);
}

// ---------- Home ----------

const row = (lead, title, sub, end) => h('div.row', h('span.row-icon', lead), h('span.row-main', h('b', title), sub ? h('small', sub) : null), end);
const turns = (game) => game.log.filter((e) => e.type !== 'end').length;

function renderHome() {
  document.body.className = 'home-view';
  const newcomer = !store.get('played');
  const learn = h('a.learn.card', { href: '#guide' },
    h('span.mode-icon', icon('help', 26)),
    h('span.mode-text', h('h2', newcomer ? 'New to word tile games? Start here' : 'How to play'),
      h('p', 'The rules in a few minutes, with pictures: making words, scoring, bonus squares and blanks.')),
    icon('back', 18));
  const modes = h('div.modes',
    h('button.mode.card', { type: 'button', onclick: startComputerGame },
      h('span.mode-icon', icon('cpu', 26)),
      h('span.mode-text', h('h2', 'Play the computer'), h('p', 'Easy, Medium or Hard. Works offline.'))),
    h('button.mode.card', { type: 'button', onclick: startLocalGame },
      h('span.mode-icon', icon('people', 26)),
      h('span.mode-text', h('h2', 'Players on this device'), h('p', 'Two to four people pass one phone or tablet round. Your tiles stay hidden from the others. Works offline.'))),
    h('button.mode.card', { type: 'button', onclick: startFriendGame, disabled: !online },
      h('span.mode-icon', icon('copy', 26)),
      h('span.mode-text', h('h2', 'Play a friend online'), h('p', online ? 'Send a link. You each play on your own device.' : 'Needs an internet connection.'))));

  const cont = [];
  const ai = store.get('ai');
  if (ai?.game?.phase === 'play') {
    cont.push(row(icon('cpu', 18), `v Computer (${LEVELS[ai.level].name})`, `${ai.game.scores[0]} – ${ai.game.scores[1]} · ${plural(turns(ai.game), 'turn')} played`,
      h('button.btn.sm.primary', { type: 'button', onclick: () => { location.hash = 'computer'; } }, 'Resume')));
  }
  const local = store.get('local');
  if (local?.game?.phase === 'play') {
    cont.push(row(icon('people', 18), local.game.names.join(', '), `On this device · ${local.game.scores.join(' – ')}`,
      h('button.btn.sm', { type: 'button', onclick: () => { location.hash = 'local'; } }, 'Resume')));
  }
  for (const g of store.get('online', []).filter((g) => !g.over).slice(0, 5)) {
    cont.push(row(icon('copy', 18), g.opp ? `v ${g.opp}` : 'Waiting for a friend', 'Online', h('button.btn.sm', { type: 'button', onclick: () => { location.hash = 'play/' + g.room; } }, 'Open')));
  }

  const stats = store.get('stats', {});
  const record = Object.entries(LEVELS).filter(([lv]) => stats[lv]).map(([lv, L]) => {
    const s = stats[lv];
    return row(icon('cpu', 18), L.name, `Best score ${s.best}`, h('span.score.num', `${s.won} won · ${s.lost} lost`));
  });
  const best = store.get('bestWord');
  const results = store.get('results', []);

  app.replaceChildren(h('div.page.home',
    !online ? h('p.offline-note', icon('wifiOff', 18), 'You are offline. You can still play the computer or people on this device.') : null,
    newcomer ? learn : null,
    modes,
    cont.length ? h('section', h('h2.section-title', 'Continue playing'), h('div.list.card', cont)) : null,
    h('div.columns',
      h('section', h('h2.section-title', 'Against the computer'), h('div.list.card',
        record.length ? record : h('p.empty', 'No games yet.'),
        best ? row(icon('trophy', 18), `Best move: ${upper(best.word)}`, plural(best.score, 'point'), null) : null)),
      h('section', h('h2.section-title', 'On this device'), h('div.list.card',
        results.length ? results.slice(0, 6).map((r) => row(icon('people', 18),
          r.names.map((n, i) => `${n} ${r.scores[i]}`).join(' · '),
          `${r.winners.map((i) => r.names[i]).join(' and ')} won · ${new Date(r.at).toLocaleDateString()}`, null))
          : h('p.empty', 'Games between people on this device will show here.')))),
    newcomer ? null : learn));
}

// ---------- Starting games ----------

async function startComputerGame() {
  let level = store.get('level', 1);
  const about = h('p.muted.level-about');
  const seg = h('div.seg.level-seg', { role: 'radiogroup', 'aria-label': 'Level' });
  const draw = () => {
    seg.replaceChildren(...Object.entries(LEVELS).map(([lv, L]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(Number(lv) === level), class: Number(lv) === level ? 'on' : '',
      onclick: () => { level = Number(lv); draw(); },
    }, L.name)));
    about.textContent = LEVELS[level].about;
  };
  draw();
  const ok = await sheet({
    title: 'Play the computer',
    body: h('div', seg, about),
    actions: [{ label: 'Cancel', value: false }, { label: 'Start', value: true, primary: true }],
  });
  if (!ok) return;
  store.set('level', level);
  aiSave.claim();
  aiSave.save({ id: crypto.randomUUID(), level, game: E.newGame([myName(), 'Computer']) });
  if (location.hash === '#computer') route(); else location.hash = 'computer';
}

async function startLocalGame() {
  // Who sat down last time: household players by id, anyone else by name.
  const last = store.get('localSeats', null)
    || (store.get('localNames', null) || []).map((name) => ({ id: users().find((u) => u.name === name)?.id || null, name }));
  let count = Math.min(4, Math.max(2, last.length));
  const seats = [];
  for (let i = 0; i < 4; i++) {
    const was = last[i] || (i === 0 ? { id: playerId(), name: myName() } : nextPlayer(seats.map((s) => s.start)) || { id: null, name: `Player ${i + 1}` });
    seats.push({ start: was.id, ...playerSlot({ ...was, label: `Player ${i + 1}` }) });
  }
  const fields = h('div.fields');
  const seg = h('div.seg', { role: 'radiogroup', 'aria-label': 'Number of players' });
  const draw = () => {
    seg.replaceChildren(...[2, 3, 4].map((n) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(n === count), class: n === count ? 'on' : '', onclick: () => { count = n; draw(); } }, `${n} players`)));
    fields.replaceChildren(...seats.slice(0, count).map((seat, i) => h('div.field', h('span', String(i + 1)), seat.el)));
  };
  draw();
  const ok = await sheet({
    title: 'Players on this device',
    body: h('div.local-form', h('p.muted', 'Pass the device round. Each player’s tiles stay hidden until they tap to see them. Player 1 starts. The result is saved for each of your household’s players who play.'), seg, fields),
    actions: [{ label: 'Cancel', value: false }, { label: 'Start', value: true, primary: true }],
  });
  if (!ok) return;
  const chosen = seats.slice(0, count).map((seat) => seat.value());
  // A household player can only sit once.
  chosen.forEach((c, i) => { if (c.id && chosen.slice(0, i).some((d) => d.id === c.id)) chosen[i] = { id: null, name: c.name }; });
  const names = chosen.map((c, i) => c.name || `Player ${i + 1}`);
  names.forEach((n, i) => { if (names.slice(0, i).some((m) => m.toLowerCase() === n.toLowerCase())) names[i] = `${n} ${i + 1}`; });
  const ids = chosen.map((c) => c.id);
  store.set('localSeats', names.map((name, i) => ({ id: ids[i], name })));
  store.set('localNames', names);
  localSave.claim();
  localSave.save({ id: crypto.randomUUID(), ids, game: E.newGame(names), shown: -1 });
  if (location.hash === '#local') route(); else location.hash = 'local';
}

function startFriendGame() {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const room = [...bytes].map((b) => abc[b % abc.length]).join('');
  rememberOnline(room, {});
  location.hash = 'play/' + room;
}

function rememberOnline(room, info) {
  const list = store.get('online', []);
  const k = list.findIndex((g) => g.room === room);
  const entry = { ...(k >= 0 ? list[k] : { room }), ...info, at: Date.now() };
  if (k >= 0) list.splice(k, 1);
  list.unshift(entry);
  store.set('online', list.slice(0, 12));
}

function openFriendGame(room) {
  if (!/^[A-Za-z0-9]{6,32}$/.test(room)) { location.hash = ''; return; }
  current = new OnlineGame(room);
}

// ---------- The game screen ----------
//
// Table is the shared screen: the scores, the board, your rack and the
// buttons. Tiles you put down stay yours until you press Play: tap one on
// the board to take it back. Subclasses say who moves and how a move is sent.

class Table {
  constructor() {
    document.body.className = 'game-view';
    this.board = new BoardView({ onSquare: (i) => this.tapSquare(i) });
    this.tiles = []; // { id, l, at, as }: your rack, in your order; `at` is the square a tile is on, -1 on the rack
    this.selected = null; // id of the selected rack tile
    this.cursor = -1; // a selected empty square
    this.across = true;
    this.hint = new Map();
    this.message = null;

    this.scoresEl = h('div.scores');
    this.statusEl = h('div.wstatus', { 'aria-live': 'polite' });
    this.rackEl = h('div.rack', { role: 'group', 'aria-label': 'Your tiles' });
    this.playBtn = h('button.btn.primary.main', { type: 'button', onclick: () => this.submit() }, 'Play');
    this.recallBtn = h('button.btn.icon-only', { type: 'button', 'aria-label': 'Take back your tiles', title: 'Take back', onclick: () => this.recall() }, icon('undo'));
    this.shuffleBtn = h('button.btn.icon-only', { type: 'button', 'aria-label': 'Shuffle your tiles', title: 'Shuffle', onclick: () => this.shuffle() }, icon('shuffle'));
    this.hintBtn = h('button.btn.icon-only', { type: 'button', 'aria-label': 'Show me a good move', title: 'Hint', hidden: true, onclick: () => this.showHint() }, icon('hint'));
    this.moreBtn = h('button.btn.icon-only', { type: 'button', 'aria-label': 'More: swap, pass or resign', title: 'More', onclick: () => this.more() }, icon('more'));
    this.logEl = h('div.moves');
    this.cover = h('div.cover', { hidden: true });
    this.rackWrap = h('div.rack-wrap', this.rackEl, this.cover);

    this.root = h('div.page.wgame',
      h('div.main-col',
        this.scoresEl,
        h('div.board-wrap', this.board.el),
        this.statusEl,
        this.rackWrap,
        h('div.controls', this.moreBtn, this.shuffleBtn, this.hintBtn, h('span.grow'), this.recallBtn, this.playBtn)),
      h('aside.side-col', h('div.card.moves-card', h('h2.section-title', 'Moves'), this.logEl)));
    app.replaceChildren(this.root);

    this.onKey = (e) => this.key(e);
    document.addEventListener('keydown', this.onKey);
    this.setupDrag();
  }

  dispose() {
    document.removeEventListener('keydown', this.onKey);
    this.disposed = true;
  }

  // Saves a game kept on this device (`held` says where). False if another tab
  // has it: this one has then stepped aside.
  save() {
    if (this.disposed) return false;
    if (this.held.save(this.saved)) return true;
    stepAside();
    return false;
  }
  get over() { return this.game.phase === 'over'; }

  // ----- To be provided by each kind of game -----
  get game() { return this._game; }
  set game(g) { this._game = g; }
  get seat() { return 0; } // whose rack is shown
  canMove() { return false; }
  names() { return this.game.names; }

  // ----- The rack -----

  // Rebuilds the rack from the game, keeping the order of tiles that stay.
  syncRack(keepPlaced = false) {
    const rack = this.game?.racks?.[this.seat];
    if (!Array.isArray(rack)) { this.tiles = []; return; }
    const left = rack.slice();
    const kept = [];
    for (const t of this.tiles) {
      const k = left.indexOf(t.l);
      if (k >= 0) { left.splice(k, 1); kept.push(keepPlaced ? t : { ...t, at: -1, as: null }); }
    }
    let id = Math.max(0, ...this.tiles.map((t) => t.id + 1));
    this.tiles = kept.concat(left.map((l) => ({ id: id++, l, at: -1, as: null })));
    if (!keepPlaced) { this.selected = null; this.cursor = -1; this.hint.clear(); }
    if (keepPlaced) for (const t of this.tiles) if (t.at >= 0 && this.game.board[t.at]) { t.at = -1; t.as = null; }
  }

  placements() {
    return this.tiles.filter((t) => t.at >= 0).map((t) => ({ i: t.at, l: t.l === '?' ? t.as : t.l, b: t.l === '?' }));
  }

  async place(t, i) {
    if (!this.canMove() || this.game.board[i] || this.tiles.some((x) => x.at === i)) return false;
    if (t.l === '?' && !t.as) {
      const l = await pickLetter();
      if (!l) return false;
      t.as = l;
    }
    t.at = i;
    this.selected = null;
    this.hint.clear();
    this.message = null;
    return true;
  }

  async tapSquare(i) {
    if (!this.canMove()) return;
    const mine = this.tiles.find((t) => t.at === i);
    if (mine) { mine.at = -1; mine.as = null; this.message = null; this.refresh(); return; }
    if (this.game.board[i]) return;
    const t = this.tiles.find((x) => x.id === this.selected);
    if (t) {
      if (await this.place(t, i)) this.advanceCursor(i);
    } else if (this.cursor === i) {
      this.across = !this.across;
    } else {
      this.cursor = i;
    }
    this.refresh();
  }

  advanceCursor(from) {
    const step = this.across ? 1 : E.SIZE;
    let i = from + step;
    while (i < E.CELLS && (!this.across || Math.floor(i / E.SIZE) === Math.floor(from / E.SIZE)) && (this.game.board[i] || this.tiles.some((t) => t.at === i))) i += step;
    const ok = i < E.CELLS && (!this.across || Math.floor(i / E.SIZE) === Math.floor(from / E.SIZE));
    this.cursor = this.cursor >= 0 && ok ? i : -1;
  }

  async tapTile(id) {
    if (!this.canMove()) return;
    const t = this.tiles.find((x) => x.id === id);
    if (this.cursor >= 0) {
      const at = this.cursor;
      if (await this.place(t, at)) { this.cursor = at; this.advanceCursor(at); }
    } else {
      this.selected = this.selected === id ? null : id;
    }
    this.refresh();
  }

  async key(e) {
    if (e.target.closest?.('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey || !this.canMove()) return;
    if (e.key === 'Enter') { e.preventDefault(); this.submit(); return; }
    if (e.key === 'Escape') { this.recall(); return; }
    if (e.key === 'Backspace') {
      const placed = this.tiles.filter((t) => t.at >= 0);
      const last = placed.sort((a, b) => (this.across ? a.at - b.at : (a.at % E.SIZE) - (b.at % E.SIZE) || a.at - b.at)).pop();
      if (last) { this.cursor = last.at; last.at = -1; last.as = null; this.refresh(); }
      e.preventDefault();
      return;
    }
    if (this.cursor < 0 || !/^[a-z]$/i.test(e.key)) return;
    const l = e.key.toLowerCase();
    const t = this.tiles.find((x) => x.at < 0 && x.l === l) || this.tiles.find((x) => x.at < 0 && x.l === '?');
    if (!t) { toast(`You have no ${upper(l)}.`); return; }
    if (t.l === '?') t.as = l;
    const at = this.cursor;
    if (await this.place(t, at)) { this.cursor = at; this.advanceCursor(at); }
    this.refresh();
  }

  recall() {
    for (const t of this.tiles) { t.at = -1; t.as = null; }
    this.selected = null;
    this.hint.clear();
    this.message = null;
    this.refresh();
  }

  shuffle() {
    const free = this.tiles.filter((t) => t.at < 0);
    E.shuffle(free, Math.random);
    let k = 0;
    this.tiles = this.tiles.map((t) => (t.at < 0 ? free[k++] : t));
    this.refresh();
  }

  // Drag a tile from the rack to the board, from square to square, back to
  // the rack, or along the rack to reorder it. A short tap is still a tap.
  setupDrag() {
    let drag = null;
    const root = this.root;
    const tileAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return { sq: el?.closest('.wboard .sq'), rt: el?.closest('.rack .rt'), rack: el?.closest('.rack') };
    };
    root.addEventListener('pointerdown', (e) => {
      if (!this.canMove() || e.button > 0) return;
      const rt = e.target.closest('.rack .rt:not(.gone)');
      const sq = e.target.closest('.wboard .sq');
      let t = null;
      if (rt) t = this.tiles.find((x) => x.id === Number(rt.dataset.id));
      else if (sq) t = this.tiles.find((x) => x.at === Number(sq.dataset.i));
      if (!t) return;
      drag = { t, x: e.clientX, y: e.clientY, moved: false, src: rt || sq, pointer: e.pointerId };
    });
    root.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.ghost = tile(drag.t.l === '?' ? (drag.t.as || '?') : drag.t.l, { blank: drag.t.l === '?', cls: 'ghost' });
        document.body.append(drag.ghost);
        drag.src.classList.add('dragging');
        try { drag.src.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      }
      drag.ghost.style.transform = `translate(${e.clientX - 22}px, ${e.clientY - 30}px)`;
      e.preventDefault();
    });
    const end = async (e) => {
      if (!drag || e.pointerId !== drag.pointer) return;
      const d = drag;
      drag = null;
      if (!d.moved) return; // a tap: the click handlers deal with it
      d.ghost.remove();
      d.src.classList.remove('dragging');
      this.suppressClick = true;
      setTimeout(() => { this.suppressClick = false; }, 50);
      const { sq, rt, rack } = tileAt(e.clientX, e.clientY);
      if (sq) {
        const i = Number(sq.dataset.i);
        if (!this.game.board[i] && !this.tiles.some((x) => x.at === i && x !== d.t)) {
          const was = d.t.at;
          d.t.at = -1;
          if (!(await this.place(d.t, i))) d.t.at = was;
        }
      } else if (rack) {
        d.t.at = -1; d.t.as = null;
        if (rt) {
          const target = this.tiles.find((x) => x.id === Number(rt.dataset.id));
          if (target && target !== d.t) {
            this.tiles.splice(this.tiles.indexOf(d.t), 1);
            this.tiles.splice(this.tiles.indexOf(target), 0, d.t);
          }
        }
      }
      this.refresh();
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', (e) => { if (drag?.ghost) drag.ghost.remove(); drag?.src.classList.remove('dragging'); drag = null; });
    // The click a drag ends with lands on the board or the rack: ignore it
    // there, but never swallow a quick tap on Play and the other buttons.
    root.addEventListener('click', (e) => {
      if (this.suppressClick && !e.target.closest('.controls')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  // ----- Drawing -----

  preview() {
    const placements = this.placements();
    if (!placements.length) return null;
    if (!WORDS) return { error: 'Loading the word list…' };
    return E.evaluate(this.game.board, placements, isWord);
  }

  lastCells() {
    const last = [...this.game.log].reverse().find((e) => e.type === 'play');
    const lastAny = this.game.log.at(-1);
    return last && lastAny === last ? last.cells : [];
  }

  refresh() {
    if (this.disposed || !this.game) return;
    const g = this.game;
    const p = this.preview();
    const pending = new Map(this.placements().map((x) => [x.i, { l: x.l, b: x.b }]));
    const bad = new Set();
    if (p?.invalid?.length) for (const w of p.words) if (p.invalid.includes(w.word)) for (const c of w.cells) bad.add(c);
    this.board.render({ board: g.board, pending, last: this.lastCells(), hint: this.hint, bad, selectedCell: this.canMove() ? this.cursor : -1 });
    this.board.el.classList.toggle('down', !this.across);

    // Scores
    const names = this.names();
    this.scoresEl.replaceChildren(...names.map((n, i) => h('div.pscore', { class: [g.turn === i && g.phase === 'play' ? 'turn' : '', g.winners?.includes(i) && g.phase === 'over' ? 'won' : ''].join(' ') },
      this.dot(i),
      h('span.pname', n),
      h('b.num', String(g.scores[i])))),
    h('div.bag', { title: 'Tiles left in the bag' }, h('span.bag-icon', { 'aria-hidden': 'true' }), h('b.num', String(Array.isArray(g.bag) ? g.bag.length : g.bag)), h('span.sr-only', ' tiles in the bag')));

    // Rack
    const can = this.canMove();
    this.rackEl.replaceChildren(...this.tiles.map((t) => {
      const b = h('button.rt', { type: 'button', 'data-id': t.id, class: [t.at >= 0 ? 'gone' : '', this.selected === t.id ? 'sel' : ''].join(' '),
        disabled: t.at >= 0 || !can, 'aria-label': t.l === '?' ? 'Blank tile' : `${upper(t.l)}, ${E.value(t.l)} point${E.value(t.l) === 1 ? '' : 's'}`,
        'aria-pressed': String(this.selected === t.id),
        onclick: () => { if (!this.suppressClick) this.tapTile(t.id); } });
      if (t.at < 0) b.append(tile(t.l, { blank: t.l === '?' }));
      return b;
    }));

    // Status: what this play would score, or what is wrong with it.
    let status;
    if (g.phase === 'over') status = h('span', this.resultText());
    else if (p?.error) status = h('span.bad-text', p.error);
    else if (p?.invalid?.length) status = h('span.bad-text', `${p.invalid.map(upper).join(', ')} ${p.invalid.length > 1 ? 'aren’t words' : 'isn’t a word'} in the list.`);
    else if (p) status = h('span.good-text', h('b', p.words.map((w) => upper(w.word)).join(' + ')), ` · ${plural(p.score, 'point')}${p.bonus ? ` (with ${p.bonus} for using all seven tiles)` : ''}`);
    else if (this.message) status = h('span', this.message, this.canMove() ? h('span.muted', ' ' + this.idleText().split('. ')[0].replace(/\.$/, '') + '.') : null);
    else status = h('span.muted', this.idleText());
    this.statusEl.replaceChildren(status);

    const ready = !!p && !p.error && !p.invalid?.length;
    this.playBtn.disabled = !can || !ready;
    this.playBtn.classList.toggle('ready', can && ready);
    this.recallBtn.disabled = !can || !this.placements().length;
    this.shuffleBtn.disabled = !this.tiles.length;
    this.moreBtn.disabled = g.phase !== 'play';
    this.hintBtn.disabled = !can;
    this.renderLog();
  }

  dot(i) { return h('span.pdot', { 'data-p': i }); }

  idleText() {
    const g = this.game;
    if (!this.canMove()) return `${this.names()[g.turn]}’s turn.`;
    if (!g.board.some(Boolean)) return 'Make a word across or down through the star. Tap a tile, then a square, or drag it.';
    return 'Your turn. Tap a tile, then a square, or drag tiles onto the board.';
  }

  resultText() {
    const g = this.game;
    const names = this.names();
    if (g.winners.length > 1) return `A draw between ${g.winners.map((i) => names[i]).join(' and ')}.`;
    return `${names[g.winners[0]]} won.`;
  }

  renderLog() {
    const names = this.names();
    const rows = this.game.log.map((e) => {
      const who = h('span.who', this.dot(e.player ?? 0), names[e.player] ?? '');
      if (e.type === 'play') return h('div.mv', who, h('span.w', e.words.map(upper).join(', ')), h('b.num', String(e.score)));
      if (e.type === 'swap') return h('div.mv.faint', who, h('span.w', `swapped ${plural(e.count, 'tile')}`));
      if (e.type === 'pass') return h('div.mv.faint', who, h('span.w', 'passed'));
      if (e.type === 'resign') return h('div.mv.faint', who, h('span.w', 'resigned'));
      if (e.type === 'end') return h('div.mv.end', h('span.w', 'Tiles left: ' + e.final.map((f, i) => `${names[i]} ${f >= 0 ? '+' : '−'}${Math.abs(f)}`).join(', ')));
      return null;
    }).filter(Boolean);
    this.logEl.replaceChildren(...(rows.length ? rows.reverse() : [h('p.empty', 'No moves yet.')]));
  }

  // ----- Moves -----

  async submit() {
    if (!this.canMove()) return;
    const p = this.preview();
    if (!p || p.error || p.invalid?.length) return;
    await this.sendPlay(this.placements());
  }

  async more() {
    const g = this.game;
    const canSwap = (Array.isArray(g.bag) ? g.bag.length : g.bag) >= E.RACK;
    const choice = await sheet({
      title: 'More',
      body: h('p.muted', canSwap ? 'Swap tiles for new ones, or pass. Either way your turn ends and you score nothing.' : `Fewer than ${E.RACK} tiles are left in the bag, so you can’t swap any more.`),
      actions: [
        { label: 'Swap tiles', value: 'swap', disabled: !this.canMove() || !canSwap },
        { label: 'Pass', value: 'pass', disabled: !this.canMove() },
        { label: this.resignLabel(), value: 'resign', danger: true },
      ],
      stack: true,
    });
    if (choice === 'swap') {
      const letters = await pickSwap(this.tiles.map((t) => t.l));
      if (letters?.length) { this.recall(); await this.sendSwap(letters); }
    } else if (choice === 'pass') {
      if (await confirm('Pass?', 'You score nothing this turn.', { ok: 'Pass' })) { this.recall(); await this.sendPass(); }
    } else if (choice === 'resign') {
      if (await confirm(this.resignLabel() + '?', this.resignText(), { ok: this.resignLabel(), danger: true })) await this.sendResign();
    }
  }

  resignLabel() { return 'Resign'; }
  resignText() { return 'The other player wins.'; }

  showResult(extra) {
    const g = this.game;
    const names = this.names();
    const order = names.map((n, i) => i).sort((a, b) => g.scores[b] - g.scores[a]);
    const youWon = g.winners.includes(this.seat) && g.winners.length === 1;
    const body = h('div.result-body',
      h('div.final', order.map((i) => h('div.final-row', { class: g.winners.includes(i) ? 'won' : '' },
        this.dot(i), h('span.pname', names[i]),
        g.final ? h('small.num', `${g.final[i] >= 0 ? '+' : '−'}${Math.abs(g.final[i])} for tiles left`) : null,
        h('b.num', String(g.scores[i]))))),
      extra || null);
    return sheet({ title: this.resultTitle(youWon), body, actions: this.resultActions() });
  }

  resultTitle() { return this.resultText(); }
}

// ---------- Against the computer ----------

let worker = null;
let nextId = 1;
const waiting = new Map();
function ask(msg) {
  if (!worker) {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const r = waiting.get(e.data.id); if (r) { waiting.delete(e.data.id); r(e.data.move); } };
  }
  const id = nextId++;
  return new Promise((resolve) => { waiting.set(id, resolve); worker.postMessage({ ...msg, id }); });
}

class AiGame extends Table {
  constructor(saved) {
    super();
    this.saved = saved;
    this.game = saved.game;
    this.hintBtn.hidden = false;
    this.syncRack();
    this.refresh();
    this.drive();
  }

  names() { return [myName(), 'Computer']; }
  canMove() { return this.game.phase === 'play' && this.game.turn === 0 && !this.busy; }
  get held() { return aiSave; }

  async drive() {
    const g = this.game;
    if (g.phase !== 'play' || g.turn !== 1 || this.thinking) return;
    this.thinking = true;
    this.message = 'The computer is thinking…';
    this.refresh();
    await wordsReady;
    const [move] = await Promise.all([ask({ board: g.board, rack: g.racks[1], bagSize: g.bag.length, level: this.saved.level }), wait(700)]);
    this.thinking = false;
    if (this.disposed) return;
    try {
      if (move.type === 'play') E.play(g, move.placements, isWord);
      else if (move.type === 'swap') E.exchange(g, move.letters);
      else E.pass(g);
    } catch {
      E.pass(g);
    }
    const e = g.log.filter((x) => x.type !== 'end').at(-1);
    this.message = e.type === 'play' ? `The computer played ${e.words.map(upper).join(', ')} for ${plural(e.score, 'point')}.`
      : e.type === 'swap' ? `The computer swapped ${plural(e.count, 'tile')}.` : 'The computer passed.';
    this.after();
  }

  after() {
    if (!this.save()) return;
    this.syncRack(true);
    this.refresh();
    if (this.game.phase === 'over') this.finish();
    else this.drive();
  }

  async sendPlay(placements) {
    try { E.play(this.game, placements, isWord); } catch (err) { toast(err.message); return; }
    this.noteBest(this.game.log.filter((x) => x.type === 'play').at(-1));
    this.syncRack();
    this.message = null;
    this.after();
  }
  async sendSwap(letters) { E.exchange(this.game, letters); this.syncRack(); this.after(); }
  async sendPass() { E.pass(this.game); this.after(); }
  async sendResign() { E.resign(this.game, 0); this.after(); }

  noteBest(e) {
    if (!e) return;
    const best = store.get('bestWord');
    const top = e.words.map((w) => ({ word: w, score: e.score })).sort((a, b) => b.word.length - a.word.length)[0];
    if (!best || e.score > best.score) store.set('bestWord', { word: top.word, score: e.score });
  }

  async showHint() {
    if (!this.canMove()) return;
    this.recall();
    this.busy = true;
    this.message = 'Looking for a good move…';
    this.refresh();
    await wordsReady;
    const move = await ask({ board: this.game.board, rack: this.tiles.map((t) => t.l), bagSize: this.game.bag.length, level: 3 });
    this.busy = false;
    if (this.disposed) return;
    this.message = null;
    if (move.type !== 'play') { this.message = 'There’s no word to make. Try swapping some tiles.'; this.refresh(); return; }
    // Put the tiles down for you; press Play to use the move or take them back.
    for (const p of move.placements) {
      const t = this.tiles.find((x) => x.at < 0 && x.l === (p.b ? '?' : p.l));
      if (t) { t.at = p.i; t.as = p.b ? p.l : null; }
    }
    this.refresh();
  }

  async finish() {
    const g = this.game;
    const s = store.get('stats', {});
    const lv = this.saved.level;
    const st = s[lv] || { won: 0, lost: 0, best: 0 };
    if (g.winners.length === 1 && g.winners[0] === 0) st.won++; else if (!g.winners.includes(0)) st.lost++;
    st.best = Math.max(st.best, g.scores[0]);
    s[lv] = st;
    store.set('stats', s);
    store.set('played', true);
    const choice = await this.showResult();
    if (choice === 'again') startComputerGame();
    else if (choice === 'home') location.hash = '';
  }

  resultTitle(youWon) { return this.game.winners.length > 1 ? 'A draw' : youWon ? 'You won!' : 'The computer won'; }
  resultActions() { return [{ label: 'Home', value: 'home' }, { label: 'Play again', value: 'again', primary: true }]; }
}

// ---------- People on this device ----------
//
// The device is passed round. Between turns, the rack is covered until the
// next player taps to see their tiles, so nobody sees anyone else's.

class LocalGame extends Table {
  constructor(saved) {
    super();
    this.saved = saved;
    this.game = saved.game;
    this.syncRack();
    this.refresh();
  }

  get seat() { return this.game.turn; }
  canMove() { return this.game.phase === 'play' && this.saved.shown === this.game.turn; }
  get held() { return localSave; }
  resignLabel() { return 'End game'; }
  resignText() {
    return this.game.names.length === 2 ? `${this.game.names[this.game.turn]} resigns and ${this.game.names[1 - this.game.turn]} wins.` : 'The game ends now, and the highest score wins.';
  }

  refresh() {
    super.refresh();
    if (!this.game) return;
    const g = this.game;
    const hidden = g.phase === 'play' && this.saved.shown !== g.turn;
    this.rackWrap.classList.toggle('covered', hidden);
    this.cover.hidden = !hidden;
    if (hidden) {
      const last = g.log.filter((x) => x.type !== 'end').at(-1);
      const lastText = !last ? '' : last.type === 'play' ? `${g.names[last.player]} played ${last.words.map(upper).join(', ')} for ${plural(last.score, 'point')}.`
        : last.type === 'swap' ? `${g.names[last.player]} swapped ${plural(last.count, 'tile')}.` : `${g.names[last.player]} passed.`;
      this.cover.replaceChildren(
        h('p', lastText ? h('span.muted', lastText + ' ') : null, h('b', `Pass the device to ${g.names[g.turn]}.`)),
        h('button.btn.primary', { type: 'button', onclick: () => { this.saved.shown = g.turn; if (!this.save()) return; this.syncRack(); this.refresh(); } }, `Show ${g.names[g.turn]}’s tiles`));
    }
  }

  idleText() {
    const g = this.game;
    if (this.saved.shown !== g.turn) return `${g.names[g.turn]}’s turn.`;
    return super.idleText().replace('Your turn.', `${g.names[g.turn]}, your turn.`);
  }

  after() {
    this.saved.shown = -1;
    this.cursor = -1;
    if (!this.save()) return;
    this.tiles = [];
    this.refresh();
    if (this.game.phase === 'over') this.finish();
  }

  async sendPlay(placements) {
    try { E.play(this.game, placements, isWord); } catch (err) { toast(err.message); return; }
    this.after();
  }
  async sendSwap(letters) { E.exchange(this.game, letters); this.after(); }
  async sendPass() { E.pass(this.game); this.after(); }
  async sendResign() { E.resign(this.game, this.game.turn); this.after(); }

  async finish() {
    const g = this.game;
    // The result goes in the history of whoever is playing on this device, and
    // of each household player who sat down.
    const result = { id: this.saved.id, names: g.names, scores: g.scores, winners: g.winners, at: Date.now() };
    const who = new Set([playerId(), ...(this.saved.ids || []).filter((id) => id && users().some((u) => u.id === id))]);
    for (const id of who) {
      const theirs = id === playerId() ? store : userStorage('words.v1', id);
      const results = theirs.get('results', []);
      if (!results.some((r) => r.id === result.id)) theirs.set('results', [result, ...results].slice(0, 20));
      theirs.set('played', true);
    }
    const choice = await this.showResult();
    if (choice === 'again') {
      localSave.claim();
      localSave.save({ id: crypto.randomUUID(), ids: this.saved.ids, game: E.newGame(g.names), shown: -1 });
      route();
    } else if (choice === 'home') location.hash = '';
  }

  resultTitle() { return this.resultText(); }
  resultActions() { return [{ label: 'Home', value: 'home' }, { label: 'Play again', value: 'again', primary: true }]; }
}

// ---------- A friend online ----------

class OnlineGame extends Table {
  constructor(room) {
    super();
    this.room = room;
    this.mySeat = -1;
    this.players = [null, null];
    this.statusEl.replaceChildren(h('span.muted', 'Connecting…'));
    this.connect();
  }

  get seat() { return this.mySeat < 0 ? 0 : this.mySeat; }
  names() { return this.players.map((p, i) => p?.name || (i === this.mySeat ? myName() : 'Friend')); }
  canMove() { return !!this.game && this.game.phase === 'play' && this.game.turn === this.mySeat && !this.sending; }

  connect() {
    if (this.disposed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}${location.pathname.replace(/[^/]*$/, '')}ws/${this.room}?playerId=${encodeURIComponent(playerId())}&name=${encodeURIComponent(myName())}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      if (this.disposed || this.ws !== ws) return;
      this.sending = false;
      this.message = 'Reconnecting…';
      if (this.game) this.refresh(); else this.statusEl.replaceChildren(h('span.muted', 'Reconnecting…'));
      setTimeout(() => this.connect(), 2000);
    };
    clearInterval(this.ping);
    this.ping = setInterval(() => { try { ws.send('{"type":"ping"}'); } catch { /* ignore */ } }, 25000);
  }

  dispose() {
    super.dispose();
    clearInterval(this.ping);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* ignore */ }
  }

  onMessage(msg) {
    if (msg.type === 'error') { this.sending = false; toast(msg.message); this.refresh(); return; }
    if (msg.type !== 'state') return;
    const before = this.game;
    this.mySeat = msg.seat;
    this.players = msg.players;
    const opp = this.players[1 - this.mySeat]?.name;
    if (!msg.game) { this.showInvite(); return; }
    this.inviting = false;
    const wasOver = before?.phase === 'over';
    const myTurnBefore = before && before.turn === this.mySeat && before.phase === 'play';
    this.game = msg.game;
    rememberOnline(this.room, { opp, over: msg.game.phase === 'over' });
    if (!before || !this.root.isConnected) { document.body.className = 'game-view'; app.replaceChildren(this.root); }
    // Keep tiles you have put down while the other player's move arrives.
    const moved = !before || before.log.length !== msg.game.log.length;
    this.syncRack(!moved || !myTurnBefore);
    this.sending = false;
    if (moved && before) {
      const e = msg.game.log.filter((x) => x.type !== 'end').at(-1);
      const n = this.names()[e?.player];
      if (e && e.player !== this.mySeat) {
        this.message = e.type === 'play' ? `${n} played ${e.words.map(upper).join(', ')} for ${plural(e.score, 'point')}.` : e.type === 'swap' ? `${n} swapped ${plural(e.count, 'tile')}.` : e.type === 'pass' ? `${n} passed.` : `${n} resigned.`;
      } else this.message = null;
    }
    if (this.mySeat < 0) this.message = 'You are watching this game.';
    else if (!this.players[1 - this.mySeat]?.connected && msg.game.phase === 'play') this.message = `${opp || 'Your friend'} has left the game. They can come back with the same link.`;
    this.refresh();
    if (msg.game.phase === 'over' && !wasOver) this.finish();
  }

  showInvite() {
    if (this.inviting) return;
    this.inviting = true;
    document.body.className = 'home-view';
    const link = location.href;
    const input = h('input.text-input', { value: link, readonly: true, 'aria-label': 'Link to the game', onfocus: (e) => e.target.select() });
    app.replaceChildren(h('div.page.invite',
      h('div.card.invite-card',
        h('h2', 'Send this link to a friend'),
        h('p.muted', 'The game starts when they open it. You can leave this page and come back: the game is on the Word Tiles home screen.'),
        h('div.name-row', input,
          h('button.btn', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { input.select(); } } }, icon('copy', 18), 'Copy'),
          navigator.share ? h('button.btn.primary', { type: 'button', onclick: () => navigator.share({ title: 'Word Tiles', text: 'Play Word Tiles with me', url: link }).catch(() => {}) }, 'Share') : null),
        h('p.waiting', h('span.spinner', { 'aria-hidden': 'true' }), 'Waiting for your friend…'))));
  }

  send(msg) {
    if (this.ws?.readyState !== 1) { toast('Not connected. Trying again…'); return false; }
    this.ws.send(JSON.stringify(msg));
    this.sending = true;
    this.refresh();
    return true;
  }

  async sendPlay(placements) { this.send({ type: 'play', placements }); }
  async sendSwap(letters) { this.send({ type: 'swap', letters }); }
  async sendPass() { this.send({ type: 'pass' }); }
  async sendResign() { this.send({ type: 'resign' }); }

  idleText() {
    if (this.sending) return 'Sending…';
    if (this.game.turn !== this.mySeat) return `Waiting for ${this.names()[this.game.turn]}.`;
    return super.idleText();
  }

  async finish() {
    store.set('played', true);
    const choice = await this.showResult();
    if (choice === 'again') startFriendGame();
    else if (choice === 'home') location.hash = '';
  }

  resultTitle(youWon) { return this.game.winners.length > 1 ? 'A draw' : youWon ? 'You won!' : `${this.names()[this.game.winners[0]]} won`; }
  resultActions() { return [{ label: 'Home', value: 'home' }, { label: 'New game', value: 'again', primary: true }]; }
}

// ---------- Small sheets ----------

function pickLetter() {
  return sheet({
    title: 'Choose a letter for the blank',
    body: h('p.muted', 'A blank can be any letter. It scores nothing.'),
    actions: [...'abcdefghijklmnopqrstuvwxyz'].map((l) => ({ label: upper(l), value: l, className: 'letter' })),
    className: 'letters-sheet',
  });
}

async function pickSwap(letters) {
  const chosen = new Set();
  const label = h('span', 'Swap');
  const row2 = h('div.swap-rack', letters.map((l, k) => {
    const b = h('button.rt', { type: 'button', 'aria-pressed': 'false', 'aria-label': l === '?' ? 'Blank' : upper(l), onclick: () => {
      if (chosen.has(k)) chosen.delete(k); else chosen.add(k);
      b.classList.toggle('sel', chosen.has(k));
      b.setAttribute('aria-pressed', String(chosen.has(k)));
      label.textContent = chosen.size ? `Swap ${chosen.size}` : 'Swap';
    } }, tile(l, { blank: l === '?' }));
    return b;
  }));
  const ok = await sheet({
    title: 'Swap tiles',
    body: h('div', h('p.muted', 'Choose the tiles to put back in the bag. You’ll get the same number of new ones.'), row2),
    actions: [{ label: 'Cancel', value: false }, { label, value: true, primary: true }],
  });
  return ok ? [...chosen].map((k) => letters[k]) : null;
}

// ---------- Start ----------

renderIdentity();
route();
registerServiceWorker({ name: 'Word Tiles' });
