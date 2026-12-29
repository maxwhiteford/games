// Chess: the screens. The engine (shared/engine.js) runs in a Web Worker;
// ratings, history and games with friends go through the server
// (chess/server/), which is reached at ./api/… and ./ws/….
//
// Playing the computer works offline: the game is kept on this device, and a
// finished result waits in a queue until the server can be reached.
//
// The player is the household's current player (see account/). Signed in,
// their rating is kept on the server and shown on the leaderboard. Signed
// out, they play as a guest: their rating is kept on this device, so the
// computer still plays at their level, and online games are unrated.

import { Chess } from './vendor/chess.js';
import { ratingToAiDepth, ratingToBlunderChance, updateRating, DEFAULT_RATING } from './shared/rating.js';
import { h, icon, sheet, toast, registerServiceWorker } from '../../shared/ui.js';
import { keepAwake } from '../../shared/awake.js';
import { userStorage, currentUser, isSignedIn } from '../../account/household.js';
import { userChip, keepFresh } from '../../account/ui.js';
import { sendLater } from '../../account/results.js';
import { syncAtStart } from '../../account/sync.js';
import { oneTab, elsewhere, closeSheets } from '../../account/tabs.js';

const store = userStorage('chess.v1');
// Signed in: first fetch this player's latest saves from their other devices.
await syncAtStart('chess.v1');
const aiSave = oneTab(store, 'ai');
const app = document.getElementById('app');
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
// Filled glyphs for both sides (coloured by CSS) and U+FE0E, which asks for
// the plain text form so phones don't swap in an emoji pawn.
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (type) => GLYPH[type] + '\uFE0E';
const PIECE_NAME = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

// ---------- Player and server ----------

const me = currentUser();
const member = isSignedIn();
// { id, display_name, rating, rd, games_played, … }: from the server when
// signed in, and kept on this device either way.
let player = { rating: DEFAULT_RATING, rd: 350, games_played: 0, ...store.get('player'), id: me.id, display_name: me.name };
let online = navigator.onLine;

async function api(path, method = 'GET', body) {
  const res = await fetch('api' + path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  online = true;
  if (res.status === 403) keepFresh(() => location.reload()); // signed out elsewhere
  if (!res.ok) { const err = new Error(`Server error ${res.status}`); err.status = res.status; throw err; }
  return res.json();
}

function savePlayer() { store.set('player', player); renderIdentity(); }
function takePlayer(p) { if (p) { player = { ...player, ...p, id: me.id, display_name: me.name }; savePlayer(); } }

// Fetches a household player's rating. Resolves false when offline.
async function syncPlayer() {
  if (!member) return navigator.onLine;
  try {
    takePlayer((await api('/player', 'POST', { id: player.id })).player);
    return true;
  } catch (err) {
    if (!err.status) online = false;
    return !!err.status;
  }
}

// Results of games against the computer waiting to be sent.
const pending = () => (member ? store.get('pending', []) : []);
async function flushPending() {
  const queue = pending();
  if (!queue.length) return;
  let sent = 0;
  for (const body of queue) {
    try {
      takePlayer((await api('/game/ai/finish', 'POST', body)).player);
      sent++;
    } catch (err) {
      if (!err.status) { online = false; break; }
      if (await sendLater(err)) continue;
    }
    store.set('pending', pending().filter((b) => b.gameId !== body.gameId));
  }
  if (sent) toast(sent === 1 ? 'A finished game has been added to your rating.' : `${sent} finished games have been added to your rating.`);
  if (!location.hash) renderHome();
}
window.addEventListener('online', async () => { online = true; await syncPlayer(); flushPending(); if (!location.hash) renderHome(); });
window.addEventListener('offline', () => { online = false; if (!location.hash) renderHome(); });

// ---------- Header ----------

const identity = document.getElementById('identity');
function renderIdentity() {
  userChip(identity, { extra: h('span.uc-extra.num', String(Math.round(player.rating))), label: `rating ${Math.round(player.rating)}` });
}

// ---------- Routing ----------

let current = null; // the game on screen (AiGame or PvpGame)

function route() {
  if (current) { current.dispose(); current = null; }
  const hash = location.hash.slice(1);
  if (hash.startsWith('play/')) return openFriendGame(hash.slice(5));
  if (hash === 'computer') {
    const saved = store.get('ai');
    if (saved) { aiSave.claim(); current = new AiGame(saved.color, saved); return; }
    location.hash = '';
    return;
  }
  renderHome();
}
window.addEventListener('hashchange', route);
keepAwake(() => current && !current.finished);

// Another tab now has the game on screen: leave it to that one.
function stepAside() {
  current.dispose();
  current = null;
  closeSheets();
  document.body.className = 'home-view';
  app.replaceChildren(elsewhere(route));
}
store.watch((key) => {
  if (!key || key === 'player') { // rated in another tab
    player = { ...player, ...store.get('player'), id: me.id, display_name: me.name };
    renderIdentity();
  }
  if (!current?.held || current.over) return;
  if (!current.held.mine()) stepAside();
  else if (current.held.changed()) { closeSheets(); route(); }
});

// ---------- Home ----------

function renderHome() {
  document.body.className = 'home-view';
  const saved = store.get('ai');
  const rating = Math.round(player.rating);
  const modes = h('div.modes',
    h('button.mode.card', { type: 'button', onclick: chooseSide },
      h('span.mode-icon', icon('cpu', 26)),
      h('span.mode-text',
        h('h2', 'Play the computer'),
        h('p', `It plays at your rating (${rating}). Win and it gets stronger. Works offline.`))),
    h('button.mode.card', { type: 'button', onclick: startFriendGame, disabled: !online },
      h('span.mode-icon', icon('people', 26)),
      h('span.mode-text',
        h('h2', 'Play a friend'),
        h('p', online ? 'Get a link to send. You each play on your own device, live.' : 'Needs an internet connection.'))));

  const cont = h('div.list.card');
  const contWrap = h('section', { hidden: true }, h('h2.section-title', 'Continue playing'), cont);
  const hist = h('div.list.card', h('p.empty', 'Loading…'));
  const board = h('div.list.card', h('p.empty', 'Loading…'));
  const queued = pending().length;
  // Everyone, or just this household.
  let lbHousehold = member && store.get('lbHousehold', false);
  const lbTabs = member ? h('div.seg.sm', ['Everyone', 'Our household'].map((label, i) => h('button', {
    type: 'button', 'aria-pressed': String(lbHousehold === !!i),
    onclick: (e) => {
      lbHousehold = !!i;
      store.set('lbHousehold', lbHousehold);
      for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      loadBoard();
    },
  }, label))) : null;

  app.replaceChildren(h('div.page.home',
    !online ? h('p.offline-note', icon('wifiOff', 18), member ? 'You are offline. You can still play the computer; your rating will update when you are back online.' : 'You are offline. You can still play the computer.') : null,
    online && !member ? h('p.offline-note', icon('people', 18), h('span', 'Playing as a guest: your rating is kept on this device and games with friends are unrated. ', h('a', { href: '../account/' }, 'Sign in to your household'), ' to join the leaderboard.')) : null,
    queued && online ? h('p.offline-note', icon('clock', 18), `${queued} finished game${queued === 1 ? '' : 's'} waiting to be added to your rating.`) : null,
    modes,
    contWrap,
    h('div.columns',
      h('section', h('h2.section-title', 'Your recent games'), hist),
      h('section', h('div.lb-head', h('h2.section-title', 'Leaderboard'), lbTabs), board))));

  // Continue: the computer game on this device, plus friend games from the server.
  const rows = [];
  if (saved) {
    const moves = countMoves(saved.pgn);
    rows.push(row(icon('cpu', 18), 'vs Computer', `${moves} move${moves === 1 ? '' : 's'} · you are ${saved.color === 'w' ? 'White' : 'Black'}`,
      h('button.btn.sm.primary', { type: 'button', onclick: () => { location.hash = 'computer'; } }, 'Resume')));
  }
  const showCont = () => { contWrap.hidden = !rows.length; cont.replaceChildren(...rows); };
  showCont();

  if (!online) {
    const msg = 'Connect to the internet to see this.';
    hist.replaceChildren(h('p.empty', msg));
    board.replaceChildren(h('p.empty', msg));
    return;
  }
  function loadBoard() {
    board.replaceChildren(h('p.empty', 'Loading…'));
    api('/leaderboard' + (lbHousehold ? '?household=1' : '')).then(({ leaderboard }) => {
      if (!leaderboard?.length) { board.replaceChildren(h('p.empty', 'No rated games yet. Be the first!')); return; }
      board.replaceChildren(...leaderboard.map((p, i) => h('div.row', { class: p.id === player.id ? 'me' : '' },
        h('span.rank.num', String(i + 1)),
        h('span.row-main', h('b', p.display_name), h('small', `${p.wins} won · ${p.losses} lost · ${p.draws} drawn`)),
        h('span.score.num', String(Math.round(p.rating))))));
    }).catch(() => board.replaceChildren(h('p.empty', 'Could not load the leaderboard.')));
  }
  loadBoard();
  if (!member) {
    hist.replaceChildren(h('p.empty', 'Sign in to your household to keep a history of your games.'));
    return;
  }
  api('/games/active/' + player.id).then(({ games }) => {
    for (const g of games || []) {
      if (g.mode !== 'pvp') continue; // games against the computer are saved games (see account/sync.js)
      const opp = (g.white_id === player.id ? g.black_name : g.white_name) || 'a friend';
      const moves = countMoves(g.pgn);
      rows.push(row(icon('people', 18), `vs ${opp}`, `${moves} move${moves === 1 ? '' : 's'}`,
        h('button.btn.sm', { type: 'button', onclick: () => { location.hash = 'play/' + g.id; } }, 'Open')));
    }
    showCont();
  }).catch(() => {});
  api('/games/' + player.id).then(({ games }) => {
    if (!games?.length) { hist.replaceChildren(h('p.empty', 'No finished games yet.')); return; }
    hist.replaceChildren(...games.map((g) => {
      const asWhite = g.white_id === player.id;
      const opp = (asWhite ? g.black_name : g.white_name) || 'Computer';
      const won = (g.result === '1-0' && asWhite) || (g.result === '0-1' && !asWhite);
      const outcome = g.result === '1/2-1/2' ? 'Draw' : won ? 'Won' : 'Lost';
      const delta = Math.round((asWhite ? g.white_rating_after - g.white_rating_before : g.black_rating_after - g.black_rating_before) || 0);
      return row(icon(g.mode === 'ai' ? 'cpu' : 'people', 18), `vs ${opp}`, null,
        h('span.result', { class: outcome.toLowerCase() }, outcome, h('small.num', ` ${delta >= 0 ? '+' : ''}${delta}`)));
    }));
  }).catch(() => hist.replaceChildren(h('p.empty', 'Could not load your games.')));
}

const row = (lead, title, sub, end) => h('div.row',
  h('span.row-icon', lead),
  h('span.row-main', h('b', title), sub ? h('small', sub) : null),
  end);

function countMoves(pgn) {
  try { const c = new Chess(); if (pgn) c.loadPgn(pgn); return Math.ceil(c.history().length / 2); } catch { return 0; }
}

// ---------- Board ----------

class BoardView {
  constructor({ orientation = 'w', onMove }) {
    this.el = h('div.board', { role: 'group', 'aria-label': 'Chess board' });
    this.orientation = orientation;
    this.onMove = onMove;
    this.selected = null;
    this.targets = [];
    this.lastMove = null;
    this.interactive = true;
    this.fen = new Chess().fen();
    this.cursor = orientation === 'w' ? 'e2' : 'e7'; // the square Tab goes to; arrow keys move it
    this.el.addEventListener('click', (e) => {
      const sq = e.target.closest('.sq');
      if (!sq) return;
      this.cursor = sq.dataset.sq;
      this.onSquare(this.cursor);
    });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && this.selected) { this.selected = null; this.targets = []; this.render(this.fen); return; }
    const step = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (!step) return; // Enter and Space press the square, as on any button
    e.preventDefault();
    const way = this.orientation === 'w' ? 1 : -1;
    const file = FILES.indexOf(this.cursor[0]) + step[0] * way;
    const rank = Number(this.cursor[1]) + step[1] * way;
    if (!FILES[file] || rank < 1 || rank > 8) return;
    this.square(this.cursor).tabIndex = -1;
    this.cursor = FILES[file] + rank;
    this.square(this.cursor).tabIndex = 0;
    this.square(this.cursor).focus();
  }

  square(name) { return this.el.querySelector(`[data-sq="${name}"]`); }

  render(fen, { lastMove, animate } = {}) {
    this.fen = fen;
    if (lastMove !== undefined) this.lastMove = lastMove;
    const chess = new Chess(fen);
    const grid = chess.board();
    const checkTurn = chess.inCheck() ? chess.turn() : null;
    const order = this.orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
    const squares = [];
    for (const r of order) {
      for (const c of order) {
        const piece = grid[r][c];
        const square = FILES[c] + (8 - r);
        const cls = ['sq', (r + c) % 2 === 0 ? 'light' : 'dark'];
        if (this.selected === square) cls.push('sel');
        if (this.targets.includes(square)) cls.push(piece ? 'capture' : 'target');
        if (this.lastMove && (this.lastMove.from === square || this.lastMove.to === square)) cls.push('last');
        if (piece && piece.type === 'k' && piece.color === checkTurn) cls.push('check');
        const el = h(`button.${cls.join('.')}`, {
          type: 'button', 'data-sq': square, tabindex: square === this.cursor ? '0' : '-1',
          'aria-label': `${square}${piece ? `, ${piece.color === 'w' ? 'white' : 'black'} ${pieceName(piece.type)}` : ''}${this.selected === square ? ', picked up' : this.targets.includes(square) ? ', can move here' : ''}`,
        });
        if (r === order[7]) el.append(h('span.coord.file', FILES[c]));
        if (c === order[0]) el.append(h('span.coord.rank', String(8 - r)));
        if (piece) el.append(h(`span.piece.${piece.color}`, glyph(piece.type)));
        squares.push(el);
      }
    }
    const focused = this.el.contains(document.activeElement);
    this.el.replaceChildren(...squares);
    if (focused) this.square(this.cursor).focus({ preventScroll: true });
    if (animate) this.animate(animate);
  }

  // Slide the opponent's piece across, so their move is easy to see.
  animate({ from, to }) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = this.el.querySelector(`[data-sq="${from}"]`);
    const b = this.el.querySelector(`[data-sq="${to}"]`);
    const piece = b?.querySelector('.piece');
    if (!a || !piece) return;
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    b.style.zIndex = '5';
    piece.animate([{ transform: `translate(${ra.left - rb.left}px, ${ra.top - rb.top}px)` }, { transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(.22,.61,.36,1)' }).finished.finally(() => { b.style.zIndex = ''; });
  }

  async onSquare(square) {
    if (!this.interactive) return;
    const chess = new Chess(this.fen);
    if (this.selected && this.targets.includes(square)) {
      const from = this.selected;
      const piece = chess.get(from);
      let promotion;
      if (piece?.type === 'p' && (square[1] === '8' || square[1] === '1')) {
        promotion = await choosePromotion(piece.color);
        if (!promotion) return;
      }
      this.selected = null;
      this.targets = [];
      this.onMove({ from, to: square, promotion });
      return;
    }
    const piece = chess.get(square);
    if (piece && piece.color === chess.turn() && square !== this.selected) {
      this.selected = square;
      this.targets = chess.moves({ square, verbose: true }).map((m) => m.to);
    } else {
      this.selected = null;
      this.targets = [];
    }
    this.render(this.fen);
  }
}

const pieceName = (t) => ({ k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }[t]);

function choosePromotion(color) {
  return sheet({
    title: 'Promote your pawn',
    className: 'promo-sheet',
    body: h('p.muted', 'Choose the piece your pawn becomes.'),
    actions: ['q', 'r', 'b', 'n'].map((t) => ({
      value: t, className: 'promo-opt',
      label: h('span.promo', h(`span.piece.${color}`, glyph(t)), h('span', PIECE_NAME[t])),
    })),
  });
}

function movesList(chess) {
  const hist = chess.history();
  if (!hist.length) return [h('p.empty', 'No moves yet.')];
  const out = [];
  for (let i = 0; i < hist.length; i += 2) {
    out.push(h('span.mn.num', `${i / 2 + 1}.`),
      h('span.mv', { class: i === hist.length - 1 ? 'hl' : '' }, hist[i]),
      h('span.mv', { class: i + 1 === hist.length - 1 ? 'hl' : '' }, hist[i + 1] || ''));
  }
  return out;
}

// The game screen, shared by both kinds of game.
function gameScreen({ top, bottom, board, extra = null, onResign }) {
  document.body.className = 'game-view';
  const status = h('div.status', { role: 'status' }, h('b.big'), h('span.sub'));
  const moves = h('div.moves');
  const resign = h('button.btn.danger', { type: 'button', onclick: onResign }, icon('flag', 18), 'Resign');
  app.replaceChildren(h('div.game',
    h('div.board-col', top, h('div.board-frame', board.el), bottom),
    h('div.side',
      h('div.card.status-card', status),
      extra,
      h('div.card.moves-card', h('h2.section-title', 'Moves'), moves),
      h('div.side-actions',
        h('button.btn', { type: 'button', onclick: () => { location.hash = ''; } }, icon('back', 18), 'Leave'),
        resign))));
  return {
    status(big, sub) { status.querySelector('.big').textContent = big; status.querySelector('.sub').textContent = sub; },
    moves(chess) { moves.replaceChildren(...movesList(chess)); moves.scrollTop = 1e9; },
    watching() { resign.remove(); }, // nothing to resign
  };
}

const seat = () => h('div.seat', h('span.dot'), h('span.seat-name'), h('span.seat-rating.num'), h('span.turn'));
function setSeat(el, { name, rating, on = true, turn = '' }) {
  el.querySelector('.dot').classList.toggle('on', on);
  el.querySelector('.seat-name').textContent = name;
  el.querySelector('.seat-rating').textContent = rating ? String(rating) : '';
  const t = el.querySelector('.turn');
  t.textContent = turn;
  t.hidden = !turn;
}

async function resultSheet({ title, lines, again }) {
  const choice = await sheet({
    title,
    body: h('div.result-body', lines.filter(Boolean).map((l) => h('p', l))),
    actions: [{ label: 'Home', value: 'home' }, { label: again, value: 'again', primary: true }],
  });
  return choice;
}

// ---------- Against the computer ----------

async function chooseSide() {
  const color = await sheet({
    title: 'Play the computer',
    body: h('p.muted', `The computer plays at your rating (${Math.round(player.rating)}). Which side would you like?`),
    className: 'side-sheet',
    actions: [
      { label: h('span.side-opt', h('span.piece.w', glyph('k')), 'White'), value: 'w', className: 'side-btn' },
      { label: h('span.side-opt', h('span.piece.b', glyph('k')), 'Black'), value: 'b', className: 'side-btn' },
      { label: h('span.side-opt', h('span.piece.r', '?'), 'Random'), value: 'r', className: 'side-btn' },
    ],
  });
  if (!color) return;
  const side = color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
  aiSave.claim();
  aiSave.save({ id: crypto.randomUUID(), color: side, pgn: '' });
  if (location.hash === '#computer') route(); else location.hash = 'computer';
}

class AiGame {
  constructor(color, saved) {
    this.id = saved.id;
    this.color = color;
    this.aiColor = color === 'w' ? 'b' : 'w';
    this.chess = new Chess();
    if (saved.pgn) { try { this.chess.loadPgn(saved.pgn); } catch { /* start fresh */ } }
    this.rating = player.rating;
    const savedLevel = Number(saved.depth);
    this.depth = Number.isFinite(savedLevel) && savedLevel > 0 ? savedLevel : ratingToAiDepth(this.rating);
    this.blunder = ratingToBlunderChance(this.rating);
    this.finished = false;
    this.thinking = false;
    // Server autosaves go one at a time so a stale one can never land last.
    this.pendingPgn = null;
    this.lastSavedPgn = null;
    this.saving = false;
    this.saveChain = Promise.resolve();

    this.worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onAiMove(e.data.move);
    this.board = new BoardView({ orientation: color, onMove: (m) => this.humanMove(m) });
    this.top = seat();
    this.bottom = seat();
    this.ui = gameScreen({ top: this.top, bottom: this.bottom, board: this.board, onResign: () => this.resign() });
    const last = this.chess.history({ verbose: true }).at(-1);
    this.board.render(this.chess.fen(), { lastMove: last || null });
    this.update();
    this.saveLocal();
    if (this.chess.isGameOver()) this.end();
    else if (this.chess.turn() === this.aiColor) this.think();
  }

  get held() { return aiSave; }
  get over() { return this.finished; }

  // False if another tab has the game: this one has then stepped aside.
  saveLocal() {
    if (aiSave.save({ id: this.id, color: this.color, depth: this.depth, pgn: this.chess.pgn() })) return true;
    stepAside();
    return false;
  }

  // Also keep the server copy (for the "continue" list on other visits).
  saveRemote() {
    if (this.finished || !online || !member) return;
    this.pendingPgn = this.chess.pgn();
    this.pendingPly = this.chess.history().length;
    if (!this.saving) this.saveChain = this.flush();
  }

  async flush() {
    this.saving = true;
    try {
      while (!this.finished && this.pendingPgn !== this.lastSavedPgn) {
        const pgn = this.pendingPgn;
        await api('/game/save', 'POST', {
          gameId: this.id, playerId: player.id,
          playerColor: this.color, aiLevel: this.depth, pgn, ply: this.pendingPly,
        });
        this.lastSavedPgn = pgn;
      }
    } catch { /* offline: the device copy is enough */ } finally { this.saving = false; }
  }

  humanMove(m) {
    if (this.finished || this.thinking || this.chess.turn() !== this.color) return;
    let res;
    try { res = this.chess.move(m); } catch { res = null; }
    if (!res) return;
    this.board.render(this.chess.fen(), { lastMove: res });
    if (this.afterMove() && !this.finished) this.think();
  }

  think() {
    this.thinking = true;
    this.board.interactive = false;
    this.update();
    setTimeout(() => this.worker.postMessage({ fen: this.chess.fen(), depth: this.depth, blunderChance: this.blunder }), 300);
  }

  onAiMove(move) {
    if (this.finished || !move) return;
    const res = this.chess.move(move);
    this.thinking = false;
    this.board.interactive = true;
    this.board.render(this.chess.fen(), { lastMove: res, animate: res });
    this.afterMove();
  }

  afterMove() {
    if (!this.saveLocal()) return false;
    this.update();
    if (this.chess.isGameOver()) this.end();
    else this.saveRemote();
    return true;
  }

  update() {
    const myName = player.display_name;
    const myTurn = this.chess.turn() === this.color;
    setSeat(this.top, { name: `Computer · level ${this.depth}`, turn: this.thinking ? 'Thinking…' : '' });
    setSeat(this.bottom, { name: myName, rating: Math.round(this.rating), turn: !this.finished && myTurn && !this.thinking ? 'Your move' : '' });
    this.ui.moves(this.chess);
    if (this.finished) return;
    if (this.thinking) this.ui.status('Computer is thinking…', 'It will move in a moment.');
    else this.ui.status(this.chess.inCheck() ? 'Check! Your move' : 'Your move', 'Tap a piece, then tap where it should go.');
  }

  async end(resigned = false) {
    if (this.finished) return;
    if (!aiSave.mine()) { stepAside(); return; }
    this.finished = true;
    this.board.interactive = false;
    const c = this.chess;
    const result = resigned
      ? (this.color === 'w' ? '0-1' : '1-0')
      : c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2';
    const outcome = result === '1/2-1/2' ? 'draw' : (result === '1-0') === (this.color === 'w') ? 'win' : 'loss';
    const why = resigned ? 'You resigned.'
      : c.isCheckmate() ? 'Checkmate.'
      : c.isStalemate() ? 'Stalemate: no legal moves, but not in check.'
      : c.isInsufficientMaterial() ? 'Neither side has enough pieces left to checkmate.'
      : c.isThreefoldRepetition() ? 'The same position came up three times.'
      : 'Fifty moves without a capture or pawn move.';
    this.ui.status(outcome === 'win' ? 'You won!' : outcome === 'loss' ? 'You lost' : 'Draw', why);
    aiSave.remove();

    await this.saveChain.catch(() => {});
    const body = {
      gameId: this.id, playerId: player.id,
      playerColor: this.color, result, aiLevel: this.depth, pgn: c.pgn(), ply: c.history().length,
    };
    const before = player.rating;
    let ratingLine;
    if (!member) {
      // A guest: the rating is kept on this device, so the computer keeps up.
      // The computer counts as an opponent of the player's own rating, as on the server.
      const score = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
      const upd = updateRating(player, player.rating, score);
      takePlayer({ rating: upd.rating, rd: upd.rd, games_played: (player.games_played || 0) + 1 });
      const d = Math.round(player.rating - before);
      ratingLine = `Rating ${d >= 0 ? '+' : ''}${d}, now ${Math.round(player.rating)} (on this device: sign in to put it on the leaderboard).`;
    } else {
      try {
        takePlayer((await api('/game/ai/finish', 'POST', body)).player);
        const d = Math.round(player.rating - before);
        ratingLine = `Rating ${d >= 0 ? '+' : ''}${d}, now ${Math.round(player.rating)}.`;
      } catch (err) {
        if (await sendLater(err)) {
          store.set('pending', [...pending().filter((b) => b.gameId !== this.id), body]);
          ratingLine = err.status ? 'Your rating couldn’t be updated just now. It will be next time you open Chess.' : 'You are offline: your rating will update when you are back online.';
        } else ratingLine = 'This game couldn’t be added to your rating.';
      }
    }
    const title = { win: 'You won!', loss: resigned ? 'You resigned' : 'Checkmate. You lost', draw: 'It’s a draw' }[outcome];
    const choice = await resultSheet({ title, lines: [resigned || outcome === 'win' ? null : why, ratingLine], again: 'Play again' });
    if (choice === 'again') chooseSide();
    else if (choice === 'home') location.hash = '';
  }

  async resign() {
    if (this.finished) return;
    const ok = await sheet({ title: 'Resign this game?', body: 'It counts as a loss.', actions: [{ label: 'Keep playing', value: false }, { label: 'Resign', value: true, primary: true, danger: true }] });
    if (ok) { this.worker.terminate(); this.thinking = false; this.end(true); }
  }

  dispose() { this.worker?.terminate(); }
}

// ---------- Against a friend ----------

async function startFriendGame() {
  if (!(await syncPlayer())) { toast('You need to be online to play a friend.'); return; }
  try {
    const { roomId } = await api('/room', 'POST', { playerId: player.id });
    location.hash = 'play/' + roomId;
  } catch {
    toast('Could not start a game. Check your connection and try again.');
  }
}

async function openFriendGame(roomId) {
  if (!(await syncPlayer())) {
    document.body.className = 'home-view';
    app.replaceChildren(h('div.page.home', h('p.offline-note', icon('wifiOff', 18), 'Games with friends need an internet connection.'),
      h('button.btn', { type: 'button', onclick: () => { location.hash = ''; } }, 'Back to Chess')));
    return;
  }
  if (location.hash.slice(1) === 'play/' + roomId) current = new PvpGame(roomId);
}

class PvpGame {
  constructor(roomId) {
    this.roomId = roomId;
    this.chess = new Chess();
    this.color = null;
    this.players = { w: null, b: null };
    this.connected = { w: false, b: false };
    this.started = false;
    this.finished = false;
    this.closed = false;
    this.board = new BoardView({ orientation: 'w', onMove: (m) => this.send(m) });
    this.top = seat();
    this.bottom = seat();
    const link = location.href;
    this.invite = h('div.card.invite',
      h('h2.section-title', 'Invite a friend'),
      h('p.muted', 'Send them this link. Whoever opens it first plays the other side.'),
      h('div.share',
        h('input.text-input', { readonly: true, value: link, 'aria-label': 'Game link', onclick: (e) => e.target.select() }),
        h('button.btn.primary', { type: 'button', onclick: () => this.share(link) }, icon('copy', 18), navigator.share ? 'Share' : 'Copy')));
    this.ui = gameScreen({ top: this.top, bottom: this.bottom, board: this.board, extra: this.invite, onResign: () => this.resign() });
    this.ui.status('Connecting…', 'Setting up the board.');
    this.board.render(this.chess.fen());
    this.seats();
    this.ui.moves(this.chess);
    this.connect();
  }

  async share(link) {
    if (navigator.share) {
      try { await navigator.share({ title: 'Play chess with me', url: link }); return; } catch { /* fall back to copying */ }
    }
    try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { toast('Copy the link from the box.'); }
  }

  connect() {
    const url = new URL('ws/' + encodeURIComponent(this.roomId), location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = `?playerId=${encodeURIComponent(player.id)}&name=${encodeURIComponent(player.display_name)}`;
    url.hash = '';
    this.ws = new WebSocket(url.href);
    this.ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    this.ws.onclose = () => {
      if (this.finished || this.closed) return;
      this.ui.status('Connection lost', 'Reconnecting…');
      setTimeout(() => { if (!this.finished && !this.closed) this.connect(); }, 1500);
    };
  }

  onMessage(msg) {
    if (msg.type === 'init') {
      this.color = msg.color;
      this.players = msg.players;
      this.started = msg.started;
      if (this.color === 'spectator') this.ui.watching();
      if (msg.pgn) this.chess.loadPgn(msg.pgn);
      this.board.orientation = this.color === 'b' ? 'b' : 'w';
      this.board.render(this.chess.fen(), { lastMove: this.chess.history({ verbose: true }).at(-1) || null });
      // It ended while this device was away.
      if (msg.finished) this.over(msg.outcome, { missed: true });
    } else if (msg.type === 'presence') {
      this.players = msg.players;
      this.connected = msg.connected;
      this.started = msg.started;
    } else if (msg.type === 'move') {
      this.chess.loadPgn(msg.pgn);
      const last = { from: msg.move.from, to: msg.move.to };
      this.board.render(this.chess.fen(), { lastMove: last, animate: msg.move.color !== this.color ? last : null });
    } else if (msg.type === 'gameover') {
      this.chess.loadPgn(msg.pgn);
      this.board.render(this.chess.fen());
      this.over(msg);
    } else if (msg.type === 'error') {
      toast(msg.message);
    }
    this.seats();
    this.ui.moves(this.chess);
    this.status();
  }

  send(m) {
    if (this.finished) return;
    if (!this.started) { toast('Waiting for your friend to join.'); this.board.render(this.board.fen); return; }
    if (this.color !== this.chess.turn()) { toast('It’s not your turn.'); this.board.render(this.board.fen); return; }
    const test = new Chess(this.chess.fen());
    try { if (!test.move(m)) return; } catch { return; }
    this.ws.send(JSON.stringify({ type: 'move', from: m.from, to: m.to, promotion: m.promotion }));
  }

  seats() {
    const mine = this.color === 'b' ? 'b' : 'w';
    const theirs = mine === 'w' ? 'b' : 'w';
    const myTurn = !this.finished && this.started && this.chess.turn() === this.color;
    const fill = (el, c) => {
      const isMe = c === this.color;
      const p = this.players[c];
      setSeat(el, {
        name: p ? `${p.name}${isMe ? ' (you)' : ''}` : 'Waiting for a friend…',
        rating: p?.rating ? Math.round(p.rating) : null,
        on: !!this.connected[c],
        turn: !this.finished && this.started && this.chess.turn() === c ? (isMe ? 'Your move' : 'Their move') : '',
      });
    };
    fill(this.top, theirs);
    fill(this.bottom, mine);
    this.invite.hidden = !!(this.players.w && this.players.b);
    this.board.interactive = myTurn;
  }

  status() {
    if (this.finished) return;
    if (!this.started || !this.players.w || !this.players.b) { this.ui.status('Waiting for your friend', 'Send them the link to start.'); return; }
    const myTurn = this.chess.turn() === this.color;
    if (this.chess.inCheck()) this.ui.status(myTurn ? 'Check! Your move' : 'You gave check', myTurn ? 'Get your king to safety.' : 'Waiting for their reply.');
    else this.ui.status(myTurn ? 'Your move' : 'Their move', myTurn ? 'Tap a piece, then tap where it should go.' : 'Waiting for your friend.');
  }

  // `outcome` is null for a game that ended before rooms kept their results.
  over(outcome, { missed = false } = {}) {
    if (this.finished) return;
    this.finished = true;
    this.board.interactive = false;
    if (missed) syncPlayer(); // the rating may have moved on since
    if (outcome) this.result(outcome, missed);
    else this.ui.status('This game has finished', 'Its result is in your recent games.');
  }

  async result(msg, missed = false) {
    if (this.color === 'spectator') { this.watchedResult(msg); return; }
    let outcome = 'draw';
    if (msg.result !== '1/2-1/2') outcome = (msg.result === '1-0') === (this.color === 'w') ? 'win' : 'loss';
    const why = msg.reason === 'resignation' ? (outcome === 'win' ? 'Your friend resigned.' : 'You resigned.') : msg.reason === 'checkmate' ? 'Checkmate.' : 'Draw.';
    let ratingLine = null;
    if (msg.ratingInfo) {
      const mine = msg.ratingInfo.white.id === player.id ? msg.ratingInfo.white : msg.ratingInfo.black;
      const d = Math.round(mine.after - mine.before);
      if (!missed) takePlayer({ rating: mine.after });
      ratingLine = `Rating ${d >= 0 ? '+' : ''}${d}, now ${Math.round(mine.after)}.`;
    }
    this.ui.status(outcome === 'win' ? 'You won!' : outcome === 'loss' ? 'You lost' : 'Draw', why);
    const title = { win: 'You won!', loss: 'You lost', draw: 'It’s a draw' }[outcome];
    const choice = await resultSheet({ title, lines: [why, ratingLine], again: 'New game' });
    if (choice === 'again') startFriendGame();
    else if (choice === 'home') location.hash = '';
  }

  // The result as someone watching sees it.
  async watchedResult(msg) {
    const title = { '1-0': 'White wins', '0-1': 'Black wins' }[msg.result] || 'It’s a draw';
    const why = msg.reason === 'resignation' ? `${msg.result === '1-0' ? 'Black' : 'White'} resigned.` : msg.reason === 'checkmate' ? 'Checkmate.' : 'Draw.';
    this.ui.status(title, why);
    const choice = await resultSheet({ title, lines: [why], again: 'New game' });
    if (choice === 'again') startFriendGame();
    else if (choice === 'home') location.hash = '';
  }

  async resign() {
    if (this.finished || !this.started) { location.hash = ''; return; }
    const ok = await sheet({ title: 'Resign this game?', body: 'Your friend wins.', actions: [{ label: 'Keep playing', value: false }, { label: 'Resign', value: true, primary: true, danger: true }] });
    if (ok) this.ws.send(JSON.stringify({ type: 'resign' }));
  }

  dispose() { this.closed = true; this.ws?.close(); }
}

// ---------- Start ----------

registerServiceWorker({ name: 'Chess' });
renderIdentity();
(async function boot() {
  route();
  if (await syncPlayer()) flushPending();
  if (!location.hash) renderHome();
  keepFresh();
})();
