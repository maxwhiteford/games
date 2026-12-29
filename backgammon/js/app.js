// Backgammon: the screens.
//
// Three ways to play:
//  - against the computer, which plays at your rating (works offline, and
//    the result waits until the server can be reached)
//  - two people on one device (not rated: the device can't tell who the
//    second person is, so these games stay on this device, with a
//    head-to-head record)
//  - against a friend on their own device, through a link (the server rolls
//    the dice and checks every move)
//
// The player is the household's current player (see account/), with a
// backgammon rating of their own. Signed in, it is kept on the server and
// games with friends are rated. Signed out, they play as a guest: the rating
// is kept on this device, so the computer still plays at their level.

import { h, icon, sheet, toast, registerServiceWorker } from '../../shared/ui.js';
import { keepAwake } from '../../shared/awake.js';
import { userStorage, currentUser, isSignedIn, users } from '../../account/household.js';
import { userChip, keepFresh, playerSlot, nextPlayer } from '../../account/ui.js';
import { sendLater } from '../../account/results.js';
import { syncAtStart } from '../../account/sync.js';
import { oneTab, elsewhere, closeSheets } from '../../account/tabs.js';
import { updateRating } from '../../chess/js/shared/rating.js';
import { BoardView } from './board.js';
import * as E from './engine.js';
import { chooseTurn, shouldDouble, shouldTake, strengthFromRating, BEST } from './ai.js';
import { renderGuide } from './guide.js';

const store = userStorage('backgammon.v1');
// Signed in: first fetch this player's latest saves from their other devices.
await syncAtStart('backgammon.v1');
const aiSave = oneTab(store, 'ai');
const localSave = oneTab(store, 'local');
const app = document.getElementById('app');
const DEFAULT_RATING = 800;
const COLOUR = ['White', 'Black'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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

// Rated results waiting to be sent: games against the computer,
// and games between two household players on one device (`path` says which).
const pending = () => (member ? store.get('pending', []) : []);
// Takes this device's player's new rating from a result's reply.
const takeResult = (r) => takePlayer(r.player || r.players?.find((p) => p?.id === me.id));
async function flushPending() {
  const queue = pending();
  if (!queue.length) return;
  let sent = 0;
  for (const body of queue) {
    try {
      takeResult(await api(body.path || '/game/ai/finish', 'POST', body));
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
  const rating = Math.round(player.rating);
  userChip(identity, { extra: h('span.uc-extra.num', String(rating)), label: `backgammon rating ${rating}` });
}

// ---------- Routing ----------

let current = null; // the game on screen

function route() {
  if (current) { current.dispose(); current = null; }
  const hash = location.hash.slice(1);
  if (hash === 'guide' || hash.startsWith('guide/')) return showGuide(hash.split('/')[1]);
  if (hash.startsWith('play/')) return openFriendGame(hash.slice(5));
  if (hash === 'computer') {
    const saved = store.get('ai');
    if (saved && E.isGame(saved.game)) { aiSave.claim(); current = new AiGame(saved); return; }
    location.hash = '';
    return;
  }
  if (hash === 'local') {
    const saved = store.get('local');
    if (saved && E.isGame(saved.game)) { localSave.claim(); current = new LocalGame(saved); return; }
    location.hash = '';
    return;
  }
  renderHome();
}
window.addEventListener('hashchange', route);
keepAwake(() => current && current.game.phase !== 'over');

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

function showGuide(section) {
  document.body.className = 'guide-view';
  app.replaceChildren(renderGuide({
    onPlay: (where) => { if (where === 'computer') startComputerGame(); else location.hash = ''; },
  }));
  if (section) document.getElementById('g-' + section)?.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, 0);
}

// ---------- Home ----------

const row = (lead, title, sub, end) => h('div.row', h('span.row-icon', lead), h('span.row-main', h('b', title), sub ? h('small', sub) : null), end);
const turnsPlayed = (game) => game.log.filter((e) => e.type === 'move').length;
const checker = (side) => h('span.chip-ck', { class: side ? 'dark' : 'light', 'aria-hidden': 'true' });

function renderHome() {
  document.body.className = 'home-view';
  const rating = Math.round(player.rating);
  const newcomer = !player.games_played && !store.get('played');
  const learn = h('a.learn.card', { href: '#guide' },
    h('span.mode-icon', icon('help', 26)),
    h('span.mode-text', h('h2', newcomer ? 'New to backgammon? Start here' : 'How to play'),
      h('p', 'The rules in five minutes, with pictures. Moves, hitting, bearing off and the doubling cube.')),
    icon('back', 18));
  const modes = h('div.modes',
    h('button.mode.card', { type: 'button', onclick: startComputerGame },
      h('span.mode-icon', icon('cpu', 26)),
      h('span.mode-text', h('h2', 'Play the computer'), h('p', `It plays at your rating (${rating}). Win and it gets stronger. Works offline.`))),
    h('button.mode.card', { type: 'button', onclick: startLocalGame },
      h('span.mode-icon', icon('people', 26)),
      h('span.mode-text', h('h2', 'Two players, this device'), h('p', 'Take turns on one phone or tablet. Not rated. Works offline.'))),
    h('button.mode.card', { type: 'button', onclick: startFriendGame, disabled: !online },
      h('span.mode-icon', icon('copy', 26)),
      h('span.mode-text', h('h2', 'Play a friend online'), h('p', !online ? 'Needs an internet connection.' : `Send a link. You each play on your own device, live.${member ? ' Rated.' : ''}`))));

  const cont = h('div.list.card');
  const contWrap = h('section', { hidden: true }, h('h2.section-title', 'Continue playing'), cont);
  const hist = h('div.list.card', h('p.empty', 'Loading…'));
  const board = h('div.list.card', h('p.empty', 'Loading…'));
  const queued = pending().length;
  const records = store.get('records', []);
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
    !online ? h('p.offline-note', icon('wifiOff', 18), `You are offline. You can play the computer or a friend on this device${member ? '; your rating will update when you are back online' : ''}.`) : null,
    online && !member ? h('p.offline-note', icon('people', 18), h('span', 'Playing as a guest: your rating is kept on this device and games with friends are unrated. ', h('a', { href: '../account/' }, 'Sign in to your household'), ' to join the leaderboard.')) : null,
    queued && online ? h('p.offline-note', icon('clock', 18), `${plural(queued, 'finished game')} waiting to be added to your rating.`) : null,
    newcomer ? learn : null,
    modes,
    contWrap,
    records.length ? h('section', h('h2.section-title', 'On this device'), h('div.list.card', records.slice(0, 6).map((r) =>
      row(icon('people', 18), `${r.names[0]} v ${r.names[1]}`, `Last played ${new Date(r.at).toLocaleDateString()}`,
        h('span.score.num', `${r.wins[0]} – ${r.wins[1]}`))))) : null,
    h('div.columns',
      h('section', h('h2.section-title', 'Your recent games'), hist),
      h('section', h('div.lb-head', h('h2.section-title', 'Leaderboard'), lbTabs), board)),
    newcomer ? null : learn));

  const rows = [];
  const ai = store.get('ai');
  if (ai && E.isGame(ai.game)) {
    rows.push(row(icon('cpu', 18), 'v Computer', plural(turnsPlayed(ai.game), 'turn') + ' played',
      h('button.btn.sm.primary', { type: 'button', onclick: () => { location.hash = 'computer'; } }, 'Resume')));
  }
  const local = store.get('local');
  if (local && E.isGame(local.game)) {
    rows.push(row(icon('people', 18), `${local.names[0]} v ${local.names[1]}`, 'On this device · ' + plural(turnsPlayed(local.game), 'turn') + ' played',
      h('button.btn.sm', { type: 'button', onclick: () => { location.hash = 'local'; } }, 'Resume')));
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
        h('span.row-main', h('b', p.display_name), h('small', `${p.wins} won · ${p.losses} lost`)),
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
      const opp = (g.p0_id === player.id ? g.p1_name : g.p0_name) || 'a friend';
      rows.push(row(icon('copy', 18), `v ${opp}`, 'Online · ' + plural(g.turns || 0, 'turn') + ' played',
        h('button.btn.sm', { type: 'button', onclick: () => { location.hash = 'play/' + g.id; } }, 'Open')));
    }
    showCont();
  }).catch(() => {});
  api('/games/' + player.id).then(({ games }) => {
    if (!games?.length) { hist.replaceChildren(h('p.empty', 'No rated games yet.')); return; }
    hist.replaceChildren(...games.map((g) => {
      const side = g.p0_id === player.id ? 0 : 1;
      const opp = (side === 0 ? g.p1_name : g.p0_name) || 'Computer';
      const won = g.winner === side;
      const delta = Math.round(((side === 0 ? g.p0_after - g.p0_before : g.p1_after - g.p1_before)) || 0);
      const how = { gammon: 'gammon', backgammon: 'backgammon', drop: 'double dropped', resign: 'resigned' }[g.kind];
      return row(icon({ ai: 'cpu', local: 'people' }[g.mode] || 'copy', 18), `v ${opp}`, `${plural(g.points || 1, 'point')}${how ? ' · ' + how : ''}`,
        h('span.result', { class: won ? 'won' : 'lost' }, won ? 'Won' : 'Lost', h('small.num', ` ${delta >= 0 ? '+' : ''}${delta}`)));
    }));
  }).catch(() => hist.replaceChildren(h('p.empty', 'Could not load your games.')));
}

// ---------- Starting games ----------

function cubeSwitch() {
  const input = h('input.switch', { type: 'checkbox', checked: !!store.get('cube', false), 'aria-describedby': 'cube-hint' });
  const el = h('label.switch-row',
    h('span', h('span.label', 'Doubling cube'), h('span.hint#cube-hint', 'Lets a player double the stakes before rolling. Off is simpler.')),
    input);
  return { el, value: () => { store.set('cube', input.checked); return input.checked; } };
}

async function startComputerGame() {
  const cube = cubeSwitch();
  const rating = Math.round(player.rating);
  const s = strengthFromRating(rating);
  const ok = await sheet({
    title: 'Play the computer',
    body: h('div', h('p.muted', `The computer plays at your rating (${rating}), level ${s.level} of 6. You play White, the light checkers.`), cube.el),
    actions: [{ label: 'Cancel', value: false }, { label: 'Start', value: true, primary: true }],
  });
  if (!ok) return;
  aiSave.claim();
  aiSave.save({ id: crypto.randomUUID(), rating, game: E.newGame({ cube: cube.value() }) });
  if (location.hash === '#computer') route(); else location.hash = 'computer';
}

// Both seats are household players (two different ones), on a signed-in
// device: the game counts towards both their ratings.
const ratedSeats = (ids) => member && !!ids && !!ids[0] && !!ids[1] && ids[0] !== ids[1];

async function startLocalGame() {
  const cube = cubeSwitch();
  // Who sat down last time (household players by id, anyone else by name).
  const last = store.get('localSeats', null)
    || (store.get('localNames', null) || []).map((name) => ({ id: users().find((u) => u.name === name)?.id || null, name }));
  const first = last[0] || { id: me.id, name: me.name };
  const second = last[1] || (nextPlayer([first.id]) || { id: null, name: 'Guest' });
  const seats = [playerSlot({ ...first, label: 'White' }), playerSlot({ ...second, label: 'Black' })];
  const body = h('div.local-form',
    h('p.muted', member
      ? 'Take turns on this device. A game between two of your household’s players counts towards both their ratings. With anyone else, it isn’t rated.'
      : 'Take turns on this device. These games aren’t rated: sign in to your household to rate games between its players.'),
    h('div.field', checker(0), h('span', 'White'), seats[0].el),
    h('div.field', checker(1), h('span', 'Black'), seats[1].el),
    cube.el);
  const ok = await sheet({ title: 'Two players, this device', body, actions: [{ label: 'Cancel', value: false }, { label: 'Start', value: true, primary: true }] });
  if (!ok) return;
  const chosen = seats.map((s) => s.value());
  if (chosen[0].id && chosen[0].id === chosen[1].id) chosen[1] = { id: null, name: chosen[1].name };
  const names = chosen.map((c, i) => c.name || (i ? 'Black' : 'White'));
  if (names[0].toLowerCase() === names[1].toLowerCase()) names[1] += ' 2';
  const ids = chosen.map((c) => c.id);
  store.set('localSeats', chosen.map((c, i) => ({ id: c.id, name: names[i] })));
  store.set('localNames', names);
  localSave.claim();
  localSave.save({ id: crypto.randomUUID(), names, ids, game: E.newGame({ cube: cube.value() }) });
  if (location.hash === '#local') route(); else location.hash = 'local';
}

async function startFriendGame() {
  const cube = cubeSwitch();
  const ok = await sheet({
    title: 'Play a friend online',
    body: h('div', h('p.muted', 'You’ll get a link to send. Whoever opens it plays you live, on their own device. The game counts towards both your ratings.'), cube.el),
    actions: [{ label: 'Cancel', value: false }, { label: 'Get a link', value: true, primary: true }],
  });
  if (!ok) return;
  const useCube = cube.value();
  if (!(await syncPlayer())) { toast('You need to be online to play a friend.'); return; }
  try {
    const { roomId } = await api('/room', 'POST', { playerId: player.id });
    sessionStorage.setItem('bg.cube.' + roomId, useCube ? '1' : '0');
    location.hash = 'play/' + roomId;
  } catch {
    toast('Could not start a game. Check your connection and try again.');
  }
}

async function openFriendGame(roomId) {
  if (!(await syncPlayer())) {
    document.body.className = 'home-view';
    app.replaceChildren(h('div.page.home', h('p.offline-note', icon('wifiOff', 18), 'Games with friends online need an internet connection.'),
      h('button.btn', { type: 'button', onclick: () => { location.hash = ''; } }, 'Back to Backgammon')));
    return;
  }
  if (location.hash.slice(1) === 'play/' + roomId) current = new OnlineGame(roomId);
}

// ---------- The game screen ----------

const seat = () => h('div.seat', h('span.chip-ck'), h('span.dot'), h('span.seat-name'), h('span.seat-pips.num'), h('span.turn'));
function setSeat(el, { side, name, pips, turn = '', connected = null }) {
  el.querySelector('.chip-ck').className = 'chip-ck ' + (side ? 'dark' : 'light');
  const dot = el.querySelector('.dot');
  dot.hidden = connected === null;
  dot.classList.toggle('on', !!connected);
  el.querySelector('.seat-name').textContent = name;
  el.querySelector('.seat-pips').textContent = pips != null ? `${pips} pips` : '';
  const t = el.querySelector('.turn');
  t.textContent = turn;
  t.hidden = !turn;
}

const KIND_TEXT = { 1: 'a single game', 2: 'a gammon', 3: 'a backgammon', drop: 'the game (double dropped)', resign: 'the game (resigned)' };
const kindCode = (k) => (typeof k === 'number' ? ['', 'single', 'gammon', 'backgammon'][k] : k);

// One way of choosing where a checker goes: the fewest checker moves, and
// then the fewest hits on the way.
function pathsFrom(pos, p, dice, from) {
  const paths = new Map();
  let frontier = [{ pos, dice, at: from, steps: [] }];
  while (frontier.length) {
    const next = [];
    for (const f of frontier) {
      for (const m of E.legalSteps(f.pos, p, f.dice)) {
        if (m.from !== f.at) continue;
        const steps = [...f.steps, m];
        const prev = paths.get(m.to);
        const hits = (s) => s.filter((x) => x.hit).length;
        if (!prev || prev.length > steps.length || (prev.length === steps.length && hits(prev) > hits(steps))) paths.set(m.to, steps);
        if (m.to !== E.OFF) {
          const rest = f.dice.slice();
          rest.splice(rest.indexOf(m.die), 1);
          next.push({ pos: E.step(f.pos, p, m.from, m.die).pos, dice: rest, at: m.to, steps });
        }
      }
    }
    frontier = next;
  }
  return paths;
}

// Shared by all three kinds of game: the board, the seats, the controls and
// the turn being played on this device.
class Table {
  constructor({ game, names, humans, viewer = 0, hints = true }) {
    this.game = game;
    this.names = names;
    this.humans = humans; // which sides are played on this device
    this.viewer = viewer;
    this.hints = hints;
    this.work = null; // the turn being played: { pos, dice, steps, groups }
    this.selected = null;
    this.paths = null;
    this.busy = false; // the other side is moving
    this.display = null; // { pos, used, side } while showing someone's move
    this.alive = true;

    document.body.className = 'game-view';
    this.board = new BoardView({ onPoint: (pt) => this.tap(pt) });
    this.top = seat();
    this.bottom = seat();
    this.undoBtn = h('button.tool', { type: 'button', 'aria-label': 'Undo', title: 'Undo', onclick: () => this.undo() }, icon('undo', 22));
    this.hintBtn = h('button.tool', { type: 'button', 'aria-label': 'Play the best move for me', title: 'Best move', onclick: () => this.hint() }, icon('hint', 22));
    this.doubleBtn = h('button.btn', { type: 'button', onclick: () => this.doubleAction() }, 'Double');
    this.mainBtn = h('button.btn.primary.main', { type: 'button', onclick: () => this.mainAction() }, 'Roll');
    this.statusEl = h('div.status', h('b.big'), h('span.sub'));
    this.movesEl = h('div.moves');
    this.extra = h('div.extra');
    app.replaceChildren(h('div.game',
      h('div.board-col',
        this.top,
        h('div.board-frame', this.board.el),
        this.bottom,
        h('div.controls', this.undoBtn, this.hints ? this.hintBtn : null, h('span.grow'), this.doubleBtn, this.mainBtn)),
      h('div.side',
        h('div.card.status-card', this.statusEl),
        this.extra,
        h('div.card.moves-card', h('h2.section-title', 'Moves'), this.movesEl),
        h('div.side-actions',
          h('button.btn', { type: 'button', onclick: () => { location.hash = ''; } }, icon('back', 18), 'Leave'),
          h('button.btn', { type: 'button', onclick: () => { location.hash = 'guide'; } }, icon('help', 18), 'Rules'),
          h('button.btn.danger', { type: 'button', onclick: () => this.resignAction() }, icon('flag', 18), 'Resign')))));
  }

  name(side) { return this.names[side]; }
  // "You" in games with one person on this device, otherwise the name.
  who(side) { return this.humans.filter(Boolean).length === 1 && this.humans[side] ? 'You' : this.name(side); }

  // The turn on this device starts when its player has rolled.
  startWork() {
    const g = this.game;
    if (g.phase === 'move' && this.humans[g.turn] && !this.busy) {
      if (!this.work) {
        this.work = { pos: g.pos, dice: E.diceList(g.dice), steps: [], groups: [] };
        this.autoSelect();
      }
    } else {
      this.work = null;
      this.selected = null;
    }
  }

  // With a checker on the bar there is only one thing to move.
  autoSelect() {
    const w = this.work;
    const p = this.game.turn;
    this.selected = null;
    if (w && w.pos[p][E.BAR] && E.legalSteps(w.pos, p, w.dice).length) this.select(E.BAR);
  }

  select(pt) {
    this.selected = pt;
    this.paths = pt == null ? null : pathsFrom(this.work.pos, this.game.turn, this.work.dice, pt);
  }

  tap(pt) {
    const w = this.work;
    if (!w || this.busy) return;
    const p = this.game.turn;
    const steps = E.legalSteps(w.pos, p, w.dice);
    if (!steps.length) { toast('Tap Done to finish your turn.'); return; }
    if (this.selected != null && this.paths?.has(pt) && pt !== this.selected) { this.play(this.paths.get(pt)); return; }
    if (steps.some((s) => s.from === pt)) this.select(this.selected === pt ? null : pt);
    else if (w.pos[p][E.BAR] && pt !== E.BAR) toast('Bring your checker in from the bar first.');
    else this.select(null);
    this.refresh();
  }

  play(path) {
    this.hintText = null;
    const w = this.work;
    const p = this.game.turn;
    for (const m of path) {
      w.pos = E.step(w.pos, p, m.from, m.die).pos;
      w.dice.splice(w.dice.indexOf(m.die), 1);
      w.steps.push(m);
    }
    w.groups.push(path.length);
    this.autoSelect();
    this.refresh();
  }

  undo() {
    const w = this.work;
    if (!w || !w.groups.length || this.busy) return;
    this.hintText = null;
    const n = w.groups.pop();
    w.steps.splice(w.steps.length - n, n);
    const p = this.game.turn;
    w.pos = this.game.pos;
    w.dice = E.diceList(this.game.dice);
    for (const m of w.steps) {
      w.pos = E.step(w.pos, p, m.from, m.die).pos;
      w.dice.splice(w.dice.indexOf(m.die), 1);
    }
    this.autoSelect();
    this.refresh();
  }

  hint() {
    const w = this.work;
    if (!w || this.busy) return;
    const t = chooseTurn(w.pos, this.game.turn, w.dice, BEST);
    if (!t) return;
    this.play(t.steps);
    this.hintText = `Played the best move for you: ${E.turnText(t.steps)}. Undo to change it.`;
    this.refresh();
  }

  turnComplete() {
    const w = this.work;
    return !!w && (w.pos[this.game.turn][E.OFF] === E.CHECKERS || !E.legalSteps(w.pos, this.game.turn, w.dice).length);
  }

  mainAction() {
    if (this.busy) return;
    const g = this.game;
    if (this.work) {
      if (!this.turnComplete()) { toast('You still have a move to play.'); return; }
      const { steps, pos } = this.work;
      this.work = null;
      this.selected = null;
      this.commit(steps, pos);
    } else if ((g.phase === 'roll' || g.phase === 'opening') && this.humans[g.turn]) {
      this.rollAction();
    } else if (g.phase === 'opening' && this.canStart()) {
      this.rollAction();
    }
  }

  canStart() { return false; }

  // The dice to draw, and whose they are.
  diceView() {
    const g = this.game;
    const mark = (all, usedList) => {
      const left = usedList.slice();
      return all.map((v) => { const k = left.indexOf(v); if (k >= 0) { left.splice(k, 1); return { value: v, used: true }; } return { value: v, used: false }; });
    };
    if (this.display) {
      const all = E.diceList(this.display.dice);
      return { dice: mark(all, this.display.used).map((d) => ({ ...d, side: this.display.side })), side: this.display.side };
    }
    if (g.phase === 'move') {
      const all = E.diceList(g.dice);
      const used = this.work ? this.work.steps.map((s) => s.die) : [];
      return { dice: mark(all, used).map((d) => ({ ...d, side: g.turn })), side: g.turn };
    }
    // Between turns: the last roll, faded, so you can see what was rolled.
    for (let i = g.log.length - 1; i >= 0; i--) {
      const e = g.log[i];
      if (e.type === 'opening') return { dice: [{ value: e.white, side: 0 }, { value: e.black, side: 1 }], side: e.player, faded: true };
      if (e.type === 'move' || e.type === 'roll') return { dice: e.dice.map((v) => ({ value: v, side: e.player })), side: e.player, faded: true };
    }
    return { dice: [] };
  }

  lastMove() {
    const g = this.game;
    for (let i = g.log.length - 1; i >= 0; i--) {
      const e = g.log[i];
      if (e.type === 'move') return { side: e.player, steps: e.steps };
      if (e.type === 'opening') return null;
    }
    return null;
  }

  refresh() {
    if (!this.alive) return;
    this.startWork();
    const g = this.game;
    const w = this.work;
    const p = g.turn;
    const dv = this.diceView();
    const steps = w ? E.legalSteps(w.pos, p, w.dice) : [];
    const movable = w && this.selected == null ? [...new Set(steps.map((s) => s.from))] : [];
    const targets = w && this.paths ? [...this.paths.keys()] : [];
    const pos = this.display?.pos || w?.pos || this.sentPos || g.pos;
    this.board.render({
      pos, viewer: this.viewer, mover: this.display ? this.display.side : p,
      dice: dv.dice, diceSide: dv.side, diceFaded: dv.faded,
      cube: g.cube, selected: w ? this.selected : null, targets, movable,
      last: w?.steps.length ? { side: p, steps: w.steps } : (this.display ? null : this.lastMove()),
      flash: this.display?.flash,
    });

    // Seats: the viewer at the bottom.
    const bottomSide = this.viewer;
    const topSide = 1 - bottomSide;
    for (const [el, side] of [[this.bottom, bottomSide], [this.top, topSide]]) {
      let turn = '';
      if (g.phase !== 'over' && g.phase !== 'opening') {
        if (g.phase === 'doubled') turn = side === p ? 'Doubled' : 'Deciding…';
        else if (side === p) turn = this.humans[side] ? (this.who(side) === 'You' ? 'Your turn' : 'Turn') : this.thinkingLabel();
      }
      setSeat(el, { side, name: this.seatName(side), pips: E.pips(pos[side]), turn, connected: this.connection(side) });
    }

    // Controls.
    const myTurn = this.humans[p] && !this.busy && g.phase !== 'over';
    const rolling = myTurn && (g.phase === 'roll' || g.phase === 'opening') || (g.phase === 'opening' && this.canStart());
    this.mainBtn.hidden = !(rolling || w);
    this.mainBtn.textContent = w ? 'Done' : g.phase === 'opening' ? 'Roll to start' : 'Roll';
    this.mainBtn.classList.toggle('ready', !!w && this.turnComplete());
    this.mainBtn.disabled = !!w && !this.turnComplete();
    this.doubleBtn.hidden = !(myTurn && E.canDouble(g) && this.mayDouble());
    if (!this.doubleBtn.hidden) this.doubleBtn.textContent = `Double to ${g.cube.value * 2}`;
    this.undoBtn.disabled = !w || !w.groups.length;
    this.hintBtn.disabled = !w || !steps.length;
    this.undoBtn.hidden = !w;
    this.hintBtn.hidden = !w;

    this.status(this.statusText());
    this.renderMoves();
  }

  mayDouble() { return true; }
  connection() { return null; }
  seatName(side) { return this.name(side); }
  thinkingLabel() { return 'Turn'; }

  statusText() {
    const g = this.game;
    const p = g.turn;
    if (g.phase === 'over') return this.overText();
    if (g.phase === 'opening') return ['Roll to see who starts', 'Each side rolls one die. The higher number goes first and plays both.'];
    const who = this.who(p);
    const you = who === 'You';
    if (g.phase === 'doubled') return [`${who} offered to double to ${g.cube.value * 2}`, `Waiting for ${this.who(1 - p) === 'You' ? 'you' : this.name(1 - p)} to take or drop.`];
    if (!this.humans[p] || this.busy) return this.waitingText();
    if (g.phase === 'roll') {
      const sub = E.canDouble(g) && this.mayDouble() ? `Roll the dice, or double the stakes to ${g.cube.value * 2} first.` : 'Tap Roll.';
      return [you ? 'Your turn' : `${who}’s turn (${COLOUR[p]})`, sub];
    }
    const w = this.work;
    if (!w) return ['', ''];
    if (this.turnComplete()) return [w.steps.length ? 'Tap Done to finish your turn' : 'No moves possible', w.steps.length ? (this.hintText || 'Or Undo to change your move.') : 'Tap Done to pass.'];
    const left = w.dice.join(' and ');
    if (this.selected === E.BAR) return [`Bring your checker in (${left} to play)`, 'Tap a highlighted point in the top right.'];
    if (this.selected != null) return [`${left} to play`, 'Tap a highlighted point to move there, or another checker.'];
    return [`${you ? 'You' : who} rolled ${E.diceList(g.dice).length === 4 ? `double ${g.dice[0]}` : g.dice.join(' and ')}`, `Tap a checker to move it. ${left} to play.`];
  }

  waitingText() { return [`${this.name(this.game.turn)}’s turn`, 'Waiting…']; }

  overText() {
    const g = this.game;
    return [`${this.who(g.winner) === 'You' ? 'You win' : `${this.name(g.winner)} wins`} ${plural(g.points, 'point')}`, `Won ${KIND_TEXT[g.kind] || 'the game'}.`];
  }

  status([big, sub]) {
    this.statusEl.querySelector('.big').textContent = big;
    this.statusEl.querySelector('.sub').textContent = sub;
  }

  renderMoves() {
    const g = this.game;
    const n = (side) => this.who(side);
    const lines = [];
    for (const e of g.log) {
      if (e.type === 'opening') lines.push(h('div.mv', `${this.name(0)} rolled ${e.white}, ${this.name(1)} rolled ${e.black}${e.ties.length ? ' (after a tie)' : ''}. ${n(e.player)} ${n(e.player) === 'You' ? 'go' : 'goes'} first.`));
      else if (e.type === 'move') lines.push(h('div.mv', h('span.who', { class: e.player ? 'dark' : 'light' }), h('b.num', [...e.dice].sort((x, y) => y - x).join('-')), ' ', e.steps.length ? E.turnText(e.steps) : 'can’t move'));
      else if (e.type === 'double') lines.push(h('div.mv.cube-ev', `${n(e.player)} doubled to ${e.value}.`));
      else if (e.type === 'take') lines.push(h('div.mv.cube-ev', `${n(e.player)} took. The game is worth ${e.value}.`));
      else if (e.type === 'drop') lines.push(h('div.mv.cube-ev', `${n(e.player)} dropped.`));
      else if (e.type === 'resign') lines.push(h('div.mv.cube-ev', `${n(e.player)} resigned.`));
    }
    if (!lines.length) lines.push(h('p.empty', 'No moves yet.'));
    this.movesEl.replaceChildren(...lines);
    this.movesEl.scrollTop = 1e9;
  }

  // Shows a turn one checker at a time.
  async animate(side, steps, fromPos, dice) {
    if (!steps.length) return;
    this.busy = true;
    let pos = fromPos;
    const used = [];
    const pause = reducedMotion() ? 120 : 450;
    this.display = { pos, used, side, dice };
    this.refresh();
    await wait(pause / 2);
    for (const m of steps) {
      if (!this.alive) return;
      pos = E.step(pos, side, m.from, m.die).pos;
      used.push(m.die);
      this.display = { pos, used: used.slice(), side, dice, flash: m.to !== E.OFF ? { side, point: m.to } : null };
      this.refresh();
      await wait(pause);
    }
    this.display = null;
    this.busy = false;
  }

  // Asks a person on this device whether to take a double.
  async askTake(responder) {
    const g = this.game;
    const value = g.cube.value;
    const you = this.who(responder) === 'You';
    const choice = await sheet({
      title: you ? `${this.name(g.turn)} doubles` : `${this.name(responder)}: ${this.name(g.turn)} doubles`,
      dismissible: false,
      body: h('div.result-body',
        h('p', `${this.who(g.turn) === 'You' ? 'You offer' : `${this.name(g.turn)} offers`} to play on for ${plural(value * 2, 'point')}.`),
        h('p.muted', `Take: keep playing for ${value * 2}, and you get the cube (only you can double next). Drop: lose ${plural(value, 'point')} now.`)),
      actions: [{ label: `Drop (lose ${value})`, value: 'drop' }, { label: `Take (play for ${value * 2})`, value: 'take', primary: true }],
    });
    return choice === 'drop' ? 'drop' : 'take';
  }

  async resultSheet({ title, lines, again }) {
    return sheet({
      title,
      body: h('div.result-body', lines.filter(Boolean).map((l) => h('p', l))),
      actions: [{ label: 'Home', value: 'home' }, { label: again, value: 'again', primary: true }],
    });
  }

  dispose() { this.alive = false; }
}

// ---------- Against the computer ----------

const COMPUTER = 1;
const YOU = 0;

class AiGame extends Table {
  constructor(saved) {
    super({ game: saved.game, names: [player.display_name, 'Computer'], humans: [true, false], viewer: YOU });
    this.id = saved.id;
    this.rating = saved.rating ?? Math.round(player.rating);
    this.strength = strengthFromRating(this.rating);
    this.worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    this.requests = new Map();
    this.worker.onmessage = (e) => { const r = this.requests.get(e.data.id); this.requests.delete(e.data.id); r?.(e.data.steps); };
    this.driving = false;
    this.save();
    this.refresh();
    this.drive();
  }

  seatName(side) { return side === COMPUTER ? `Computer · level ${this.strength.level}` : this.name(side); }
  thinkingLabel() { return 'Thinking…'; }
  waitingText() { return ['Computer’s turn', this.game.phase === 'move' ? 'It is moving…' : 'It is about to roll.']; }

  get held() { return aiSave; }
  get over() { return !!this.ended; }
  save() { if (this.alive && this.game.phase !== 'over' && !aiSave.save({ id: this.id, rating: this.rating, game: this.game })) stepAside(); }

  think() {
    const id = Math.random();
    return new Promise((resolve) => {
      this.requests.set(id, resolve);
      this.worker.postMessage({ id, pos: this.game.pos, player: COMPUTER, dice: E.diceList(this.game.dice), rating: this.rating });
    });
  }

  // Plays the computer's side until it is your turn again.
  async drive() {
    if (this.driving || !this.alive) return;
    this.driving = true;
    // You can leave or resign while it thinks and moves.
    const stopped = () => !this.alive || this.game.phase === 'over';
    try {
      while (this.alive) {
        const g = this.game;
        if (g.phase === 'over') { this.end(); return; }
        if (g.phase === 'doubled' && g.turn === YOU) {
          await wait(800);
          if (stopped()) return;
          if (shouldTake(g.pos, YOU, this.strength)) { E.takeDouble(g); toast(`The computer takes. The game is now worth ${g.cube.value}.`); } else E.dropDouble(g);
        } else if (g.phase === 'doubled' && g.turn === COMPUTER) {
          this.refresh();
          const a = await this.askTake(YOU);
          if (stopped()) return;
          if (a === 'take') E.takeDouble(g); else E.dropDouble(g);
        } else if (g.turn === COMPUTER && g.phase === 'roll') {
          this.busy = true;
          this.refresh();
          await wait(600);
          if (stopped()) return;
          if (E.canDouble(g) && shouldDouble(g.pos, COMPUTER, this.strength)) {
            E.offerDouble(g);
            this.busy = false;
          } else {
            const r = E.roll(g);
            this.busy = false;
            if (r.blocked) { const d = g.log.at(-1).dice; toast(`The computer rolled ${d.join(' and ')} and can’t move.`); }
          }
        } else if (g.turn === COMPUTER && g.phase === 'move') {
          this.busy = true;
          this.refresh();
          const [steps] = await Promise.all([this.think(), wait(500)]);
          if (stopped()) return;
          await this.animate(COMPUTER, steps, g.pos, g.dice);
          if (stopped()) return;
          E.playTurn(g, steps);
          this.busy = false;
        } else break;
        this.save();
        this.refresh();
      }
    } finally {
      this.driving = false;
      this.busy = false;
      if (this.alive && this.game.phase === 'over') this.refresh(); // it may have been part way through a move
    }
    this.refresh();
  }

  canStart() { return true; }

  rollAction() {
    const g = this.game;
    if (g.phase === 'opening') {
      E.rollOpening(g);
      const e = g.log.at(-1);
      toast(e.player === YOU ? `You rolled ${e.white}, the computer ${e.black}. You go first.` : `The computer rolled ${e.black}, you ${e.white}. It goes first.`, { duration: 3500 });
    } else {
      const r = E.roll(g);
      if (r.blocked) { const d = g.log.at(-1).dice; toast(`You rolled ${d.join(' and ')} but can’t move.`, { duration: 3200 }); }
    }
    this.save();
    this.refresh();
    this.drive();
  }

  commit(steps) {
    E.playTurn(this.game, steps);
    this.save();
    this.refresh();
    this.drive();
  }

  doubleAction() {
    E.offerDouble(this.game);
    this.save();
    this.refresh();
    this.drive();
  }

  async resignAction() {
    if (this.game.phase === 'over') return;
    const ok = await sheet({ title: 'Resign this game?', body: `It counts as a loss of ${plural(this.game.cube.value, 'point')}.`, actions: [{ label: 'Keep playing', value: false }, { label: 'Resign', value: true, primary: true, danger: true }] });
    if (!ok || !this.alive) return;
    if (this.game.phase === 'over') return; // it ended while this was being asked
    E.resign(this.game, YOU);
    this.end();
  }

  async end() {
    if (this.ended || !this.alive) return;
    if (!this.held.mine()) { stepAside(); return; }
    this.ended = true;
    this.refresh();
    aiSave.remove();
    store.set('played', true);
    const g = this.game;
    const won = g.winner === YOU;
    const body = {
      gameId: this.id, playerId: player.id, playerSide: YOU, cube: g.cube.enabled, level: this.strength.level,
      log: g.log, // the server plays it through again to see who won
    };
    const before = player.rating;
    let ratingLine;
    if (!member) {
      // A guest: the rating is kept on this device, so the computer keeps up.
      // The computer counts as an opponent of the player's own rating, as on the server.
      const upd = updateRating(player, player.rating, won ? 1 : 0);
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
          ratingLine = err.status ? 'Your rating couldn’t be updated just now. It will be next time you open Backgammon.' : 'You are offline: your rating will update when you are back online.';
        } else ratingLine = 'This game couldn’t be added to your rating.';
      }
    }
    if (!this.alive) return;
    const how = { 2: 'a gammon', 3: 'a backgammon' }[g.kind];
    const title = won ? (how ? `You won ${how}!` : 'You won!') : g.kind === 'resign' ? 'You resigned' : g.kind === 'drop' ? 'You dropped the double' : how ? `The computer won ${how}` : 'The computer won';
    const choice = await this.resultSheet({ title, lines: [`${won ? 'You win' : 'The computer wins'} ${plural(g.points, 'point')}.`, ratingLine], again: 'Play again' });
    if (choice === 'again') startComputerGame();
    else if (choice === 'home') location.hash = '';
  }

  dispose() { super.dispose(); this.worker.terminate(); }
}

// ---------- Two players on this device ----------

class LocalGame extends Table {
  constructor(saved) {
    super({ game: saved.game, names: saved.names, humans: [true, true], viewer: 0 });
    this.id = saved.id;
    this.ids = saved.ids || [null, null];
    this.save();
    this.refresh();
    this.check();
  }

  get held() { return localSave; }
  get over() { return !!this.ended; }
  save() { if (this.alive && this.game.phase !== 'over' && !localSave.save({ id: this.id, names: this.names, ids: this.ids, game: this.game })) stepAside(); }
  canStart() { return true; }

  async check() {
    const g = this.game;
    if (g.phase === 'doubled') {
      const a = await this.askTake(1 - g.turn);
      if (!this.alive) return;
      if (a === 'take') E.takeDouble(g); else E.dropDouble(g);
      this.save();
      this.refresh();
    }
    if (g.phase === 'over') this.end();
  }

  rollAction() {
    const g = this.game;
    if (g.phase === 'opening') {
      E.rollOpening(g);
      const e = g.log.at(-1);
      toast(`${this.name(0)} rolled ${e.white}, ${this.name(1)} rolled ${e.black}. ${this.name(e.player)} goes first.`, { duration: 3500 });
    } else {
      const p = g.turn;
      const r = E.roll(g);
      if (r.blocked) { const d = g.log.at(-1).dice; toast(`${this.name(p)} rolled ${d.join(' and ')} and can’t move. ${this.name(1 - p)}’s turn.`, { duration: 3500 }); }
    }
    this.save();
    this.refresh();
  }

  commit(steps) {
    E.playTurn(this.game, steps);
    this.save();
    this.refresh();
    this.check();
  }

  doubleAction() {
    E.offerDouble(this.game);
    this.save();
    this.refresh();
    this.check();
  }

  async resignAction() {
    const g = this.game;
    if (g.phase === 'over') return;
    const p = g.phase === 'opening' ? 0 : g.turn;
    const ok = await sheet({ title: `${this.name(p)}, resign?`, body: `${this.name(1 - p)} wins ${plural(g.cube.value, 'point')}.`, actions: [{ label: 'Keep playing', value: false }, { label: 'Resign', value: true, primary: true, danger: true }] });
    if (!ok || !this.alive) return;
    E.resign(g, p);
    this.refresh();
    this.end();
  }

  // Keeps a running score for each pair of names on this device.
  record() {
    const g = this.game;
    const key = this.names.map((n) => n.toLowerCase()).sort().join('|');
    const records = store.get('records', []);
    let r = records.find((x) => x.key === key);
    if (!r) { r = { key, names: this.names.slice(), wins: [0, 0] }; records.push(r); }
    const k = r.names[0].toLowerCase() === this.names[g.winner].toLowerCase() ? 0 : 1;
    r.wins[k] += g.points;
    r.at = Date.now();
    records.sort((a, b) => b.at - a.at);
    store.set('records', records.slice(0, 20));
    return r;
  }

  async end() {
    if (this.ended || !this.alive) return;
    if (!this.held.mine()) { stepAside(); return; }
    this.ended = true;
    this.refresh();
    localSave.remove();
    store.set('played', true);
    const g = this.game;
    const r = this.record();
    const ratingLine = ratedSeats(this.ids) ? await this.rate() : null;
    if (!this.alive) return;
    const how = { 2: ' a gammon', 3: ' a backgammon' }[g.kind] || '';
    const choice = await this.resultSheet({
      title: `${this.name(g.winner)} wins${how}!`,
      lines: [`${plural(g.points, 'point')} to ${this.name(g.winner)}.`, ratingLine, `Running score on this device: ${r.names[0]} ${r.wins[0]}, ${r.names[1]} ${r.wins[1]}.`],
      again: 'Play again',
    });
    if (choice === 'again') startLocalGame();
    else if (choice === 'home') location.hash = '';
  }
}

// Two household players: send the result, which changes both ratings.
LocalGame.prototype.rate = async function rate() {
  const g = this.game;
  const body = {
    path: '/game/local/finish', gameId: this.id, players: this.ids, winner: g.winner, points: g.points,
    kind: kindCode(g.kind), cube: g.cube.enabled, turns: turnsPlayed(g),
  };
  try {
    const r = await api(body.path, 'POST', body);
    takeResult(r);
    return (r.players || []).map((p, i) => {
      const d = Math.round(p.rating - p.before);
      return `${this.names[i]} ${d >= 0 ? '+' : ''}${d}, now ${Math.round(p.rating)}`;
    }).join(' · ').replace(/^/, 'Ratings: ') + '.';
  } catch (err) {
    if (!(await sendLater(err))) return null;
    store.set('pending', [...pending().filter((b) => b.gameId !== this.id), body]);
    if (err.status) return 'The ratings couldn’t be updated just now. They will be next time you open Backgammon.';
    return 'You are offline: both ratings will update when you are back online.';
  }
};

// ---------- Against a friend online ----------

class OnlineGame extends Table {
  constructor(roomId) {
    super({ game: E.newGame(), names: ['White', 'Black'], humans: [false, false], viewer: 0, hints: false });
    this.roomId = roomId;
    this.side = null;
    this.players = [null, null];
    this.connected = [false, false];
    this.closed = false;
    this.loaded = false;
    const link = location.href;
    this.extra.append(this.invite = h('div.card.invite',
      h('h2.section-title', 'Invite a friend'),
      h('p.muted', 'Send them this link. Whoever opens it first plays you.'),
      h('div.share',
        h('input.text-input', { readonly: true, value: link, 'aria-label': 'Game link', onclick: (e) => e.target.select() }),
        h('button.btn.primary', { type: 'button', onclick: () => this.share(link) }, icon('copy', 18), navigator.share ? 'Share' : 'Copy'))));
    this.status(['Connecting…', 'Setting up the board.']);
    this.refresh();
    this.connect();
  }

  async share(link) {
    if (navigator.share) {
      try { await navigator.share({ title: 'Play backgammon with me', url: link }); return; } catch { /* fall back to copying */ }
    }
    try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { toast('Copy the link from the box.'); }
  }

  connect() {
    const url = new URL('ws/' + encodeURIComponent(this.roomId), location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const cube = sessionStorage.getItem('bg.cube.' + this.roomId) === '1' ? '1' : '0';
    url.search = `?playerId=${encodeURIComponent(player.id)}&name=${encodeURIComponent(player.display_name)}&cube=${cube}`;
    url.hash = '';
    this.ws = new WebSocket(url.href);
    this.ws.onmessage = (e) => { this.queue = (this.queue || Promise.resolve()).then(() => this.onMessage(JSON.parse(e.data))); };
    this.ws.onclose = () => {
      if (this.closed || this.game.phase === 'over') return;
      this.status(['Connection lost', 'Reconnecting…']);
      setTimeout(() => { if (!this.closed) this.connect(); }, 1500);
    };
  }

  send(obj) {
    try { this.ws.send(JSON.stringify(obj)); } catch { toast('Not connected. Trying again…'); }
  }

  seatName(side) {
    const p = this.players[side];
    if (!p) return 'Waiting for a friend…';
    return `${p.name}${side === this.side ? ' (you)' : ''}${p.rating ? ` · ${p.rating}` : ''}`;
  }

  who(side) { return side === this.side ? 'You' : this.name(side); }
  connection(side) { return this.players[side] ? !!this.connected[side] : null; }
  waitingText() {
    if (!this.players[0] || !this.players[1]) return ['Waiting for your friend', 'Send them the link to start.'];
    return [`${this.name(this.game.turn)}’s turn`, this.connected[this.game.turn] ? 'Waiting for their move.' : 'They have left the game. It will carry on when they come back.'];
  }

  statusText() {
    if (!this.loaded) return ['Connecting…', 'Setting up the board.'];
    if (!this.players[0] || !this.players[1]) return ['Waiting for your friend', 'Send them the link. The game starts when they open it.'];
    return super.statusText();
  }

  async onMessage(msg) {
    if (!this.alive) return;
    if (msg.type === 'hello') {
      this.side = msg.side;
      this.viewer = msg.side === 1 ? 1 : 0;
      this.humans = [msg.side === 0, msg.side === 1];
      return;
    }
    if (msg.type === 'error') { toast(msg.message); this.work = null; this.sentPos = null; this.busy = false; this.refresh(); return; }
    if (msg.type !== 'state' || !E.isGame(msg.game)) return;
    const before = this.game;
    const fresh = msg.game;
    this.players = msg.players;
    this.connected = msg.connected;
    this.names = msg.players.map((p, i) => p?.name || COLOUR[i]);
    this.invite.hidden = !!(msg.players[0] && msg.players[1]);
    // Show the other player's moves, one checker at a time.
    if (this.loaded && fresh.log.length > before.log.length) {
      let pos = before.pos;
      for (const e of fresh.log.slice(before.log.length)) {
        if (e.type === 'move' && e.player !== this.side && e.steps.length) {
          this.game = { ...before, phase: 'move', turn: e.player, dice: e.dice };
          await this.animate(e.player, e.steps, pos, e.dice);
          if (!this.alive) return;
        }
        if (e.type === 'move') for (const s of e.steps) pos = E.step(pos, e.player, s.from, s.die).pos;
      }
    }
    const myRollBlocked = msg.event?.type === 'blocked';
    const opening = fresh.log.slice(this.loaded ? before.log.length : fresh.log.length).find((e) => e.type === 'opening');
    this.game = fresh;
    this.sentPos = null;
    this.busy = false;
    if (opening) toast(`${this.who(0)} rolled ${opening.white}, ${this.who(1)} rolled ${opening.black}. ${this.who(opening.player) === 'You' ? 'You go' : `${this.name(opening.player)} goes`} first.`, { duration: 3500 });
    this.ratings = msg.ratings;
    this.loaded = true;
    if (fresh.phase !== 'move' || fresh.turn !== this.side) this.work = null;
    this.refresh();
    if (myRollBlocked) {
      const d = fresh.log.filter((e) => e.type === 'roll').at(-1)?.dice || [];
      toast(`${msg.event.side === this.side ? 'You' : this.name(msg.event.side)} rolled ${d.join(' and ')} and can’t move.`, { duration: 3200 });
    }
    if (fresh.phase === 'doubled' && fresh.turn !== this.side && this.side >= 0 && !this.asking) {
      this.asking = true;
      const a = await this.askTake(this.side);
      this.asking = false;
      if (this.alive && this.game.phase === 'doubled') this.send({ type: a });
    }
    if (fresh.phase === 'over') this.result();
  }

  rollAction() { this.busy = true; this.send({ type: 'roll' }); setTimeout(() => { this.busy = false; }, 400); }
  // Keeps showing the move just sent until the server confirms it.
  commit(steps, pos) {
    this.sentPos = pos;
    this.busy = true;
    this.send({ type: 'move', steps: steps.map((s) => ({ from: s.from, die: s.die })) });
    this.refresh();
  }
  doubleAction() { this.send({ type: 'double' }); }

  async resignAction() {
    if (this.game.phase === 'over' || this.side < 0 || !this.players[0] || !this.players[1]) { location.hash = ''; return; }
    const ok = await sheet({ title: 'Resign this game?', body: `Your friend wins ${plural(this.game.cube.value, 'point')}.`, actions: [{ label: 'Keep playing', value: false }, { label: 'Resign', value: true, primary: true, danger: true }] });
    if (ok) this.send({ type: 'resign' });
  }

  async result() {
    if (this.shown) return;
    this.shown = true;
    const g = this.game;
    const won = g.winner === this.side;
    let ratingLine = null;
    if (this.ratings && this.side >= 0) {
      const mine = this.ratings[this.side];
      const d = Math.round(mine.after - mine.before);
      takePlayer({ rating: mine.after });
      ratingLine = `Rating ${d >= 0 ? '+' : ''}${d}, now ${Math.round(mine.after)}.`;
    }
    store.set('played', true);
    const how = { 2: ' a gammon', 3: ' a backgammon' }[g.kind] || '';
    const why = g.kind === 'resign' ? (won ? 'Your friend resigned.' : 'You resigned.') : g.kind === 'drop' ? (won ? 'Your friend dropped your double.' : 'You dropped the double.') : null;
    const title = this.side < 0 ? `${this.name(g.winner)} wins${how}` : won ? `You won${how}!` : `You lost${how}`;
    const choice = await this.resultSheet({ title, lines: [why, `${plural(g.points, 'point')} to ${this.who(g.winner) === 'You' ? 'you' : this.name(g.winner)}.`, ratingLine], again: 'New game' });
    if (choice === 'again') startFriendGame();
    else if (choice === 'home') location.hash = '';
  }

  dispose() { super.dispose(); this.closed = true; this.ws?.close(); }
}

// ---------- Start ----------

registerServiceWorker({ name: 'Backgammon' });
renderIdentity();
(async function boot() {
  route();
  if (await syncPlayer()) flushPending();
  if (!location.hash) renderHome();
  keepFresh();
})();
