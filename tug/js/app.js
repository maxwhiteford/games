// Screens and the flow of a game. The rules are in engine.js.

import { startOffline } from '../../shared/offline.js';
import { currentUser, users } from '../../account/household.js';
import { syncAtStart } from '../../account/sync.js';
import * as E from './engine.js';
import * as S from './store.js';
import { createSound } from './sound.js';
import { tug, ending } from './art.js';
import { h, icon, initial, possessive, confetti } from './ui.js';

const root = document.getElementById('app');
const me = currentUser();
// Signed in, first fetch the household's latest saves from their other
// devices. Each player's progress is read fresh when a game starts, so a
// change arriving mid-game needs no reload.
await syncAtStart('tug.v1', { watch: () => false });
const myBox = S.playerStore(me.id);
const GUEST = { id: null, name: 'Guest' };
const BUDDY = 'Buddy';
const STEP = 52 / E.WIN; // how far the rope moves for half a pull, in picture units
const HEAVE = 520; // ms between heaves

let settings = { sounds: true, ...myBox.get('settings') };
const sound = createSound(() => settings.sounds);

let screen = 'home';
let updateReady = null;
let solo = true;
// Who is playing, and the sums each has chosen: [{ user, setup }, { user, setup }]
let seats = [null, null];

// ---------- Timers that stop while the game is paused ----------

let timers = [];
function after(ms, fn) {
  const t = { left: ms, fn };
  timers.push(t);
  run(t);
}
function run(t) {
  t.since = performance.now();
  t.id = setTimeout(() => { timers = timers.filter((x) => x !== t); t.fn(); }, t.left);
}
function pauseTimers() {
  for (const t of timers) { clearTimeout(t.id); t.left = Math.max(0, t.left - (performance.now() - t.since)); }
}
const resumeTimers = () => timers.forEach(run);
function clearTimers() { timers.forEach((t) => clearTimeout(t.id)); timers = []; }

// ---------- Moving between screens ----------

function show(name, el, bg = '') {
  screen = name;
  root.replaceChildren(el);
  document.body.dataset.screen = name;
  document.body.style.background = bg;
  window.scrollTo(0, 0);
  wakeLock(name === 'game');
  (root.querySelector('[data-autofocus]') || root.querySelector('h1'))?.focus({ preventScroll: true });
}

const btn = (cls, onclick, ...children) => h(`button.btn${cls}`, { type: 'button', onclick }, ...children);
const iconBtn = (name, label, onclick) => h('button.icon-btn', { type: 'button', 'aria-label': label, onclick }, icon(name, 24));

function goHome() {
  clearTimers();
  game = null;
  show('home', h('div.screen.home',
    h('div.home-top',
      h('a.icon-btn', { href: '../', 'aria-label': 'Back to all games' }, icon('back', 26)),
      h('a.who-pill', { href: '../', 'aria-label': `${me.name} is playing. Change player` }, me.name),
      iconBtn('gear', 'Settings', settingsDialog)),
    h('h1.big-title', { tabindex: '-1' }, 'Tug of ', h('span', 'War')),
    h('p.tagline', 'Get it right, pull the rope!'),
    h('div.scene', { html: tug('blue', { flags: false }) }),
    h('div.home-actions',
      btn('.primary', () => startSetup(true), icon('person', 28), 'Play the computer'),
      btn('.grape', () => startSetup(false), icon('people', 30), 'Play a friend'),
      btn('.white', howTo, icon('help', 24), 'How to play')),
    updateReady && h('div.toast', { role: 'status' }, h('span', 'A new version of the game is ready.'),
      btn('.primary', () => updateReady(), 'Update'))));
}

function howTo() {
  const step = (n, colour, text) => h('div.card.step-card', h('span.step-num', { style: { background: colour } }, n), h('p', text));
  show('howto', h('div.screen.pad',
    h('div.screen-head', iconBtn('back', 'Back', goHome), h('h1.title', { tabindex: '-1' }, 'How to play')),
    step(1, 'var(--sun)', 'Pick the sums you want. Everyone can have different ones!'),
    step(2, 'var(--mint)', 'Take turns. Get your sum right first time, and your monster gives the rope a big pull.'),
    step(3, 'var(--coral)', 'Got it wrong? You get a hint and another go, for a little pull.'),
    step(4, 'var(--blue)', '3 right in a row is a super pull, twice as far.'),
    step(5, 'var(--pink)', `Pull the ribbon to your flag to win. Or be ahead after ${E.ROUNDS} turns each.`),
    btn('.primary.grow', goHome, 'Got it!')));
}

// ---------- Choosing players and sums ----------

const setupOf = (user) => (user.id && S.loadSetup(S.playerStore(user.id))) || E.cleanSetup(null);
const seatFor = (user) => ({ user, setup: setupOf(user) });

function startSetup(againstComputer) {
  solo = againstComputer;
  seats[0] ||= seatFor(me);
  showSetup(0);
}

function showSetup(slot, keepScroll = false) {
  const others = users();
  if (slot === 1 && (!seats[1] || seats[1].user.id === seats[0].user.id)) {
    seats[1] = seatFor(others.find((u) => u.id !== seats[0].user.id) || GUEST);
  }
  const seat = seats[slot];
  const { setup } = seat;
  const again = (change) => { if (change) seat.setup = E.cleanSetup({ ...setup, ...change }); sound.play('tap'); showSetup(slot, true); };
  // Turn one choice on or off, but always leave at least one on.
  const flip = (key, v) => {
    const next = setup[key].includes(v) ? setup[key].filter((x) => x !== v) : [...setup[key], v];
    again(next.length ? { [key]: next } : null);
  };
  const choice = (key, on, onclick, ...text) => h('button.choice', { type: 'button', 'data-key': key, 'aria-pressed': String(on), onclick }, ...text);
  const person = (u) => {
    const taken = slot === 1 && u.id && u.id === seats[0].user.id;
    return h('button.choice.person', {
      type: 'button', 'data-key': `who-${u.id}`, disabled: taken, 'aria-pressed': String(u.id === seat.user.id),
      onclick: () => { seats[slot] = seatFor(u); sound.play('tap'); showSetup(slot, true); },
    }, h('span.avatar', { 'aria-hidden': 'true' }, initial(u.name)), h('span.person-name', u.name));
  };
  const last = solo || slot === 1;
  const el = h(`form.screen.pad.setup.seat${slot}`, {
    onsubmit: (e) => { e.preventDefault(); if (last) startGame(); else showSetup(1); },
  },
  h('div.screen-head', iconBtn('back', 'Back', () => setupBack(slot)),
    h('div', h('p.step-of', solo ? 'You against the computer' : `Player ${slot + 1} of 2`), h('h1.title', { tabindex: '-1' }, 'Who’s pulling?'))),
  h('div.people', { role: 'group', 'aria-label': 'Who’s pulling?' },
    others.map(person), slot === 1 && person(GUEST),
    slot === 1 && others.length < 2 && h('a.choice.person.add', { href: '../account/#add' }, h('span.avatar', { 'aria-hidden': 'true' }, icon('plus', 22)), h('span.person-name', 'Add'))),
  h('h2.section-title', { id: 'l-kinds' }, 'What sums would you like?'),
  h('div.grid2', { role: 'group', 'aria-labelledby': 'l-kinds' }, E.KINDS.map((k) => choice(k.id, setup.kinds.includes(k.id), () => flip('kinds', k.id), k.name))),
  E.usesTables(setup) && [h('h2.section-title', { id: 'l-tables' }, 'Which tables?'),
    h('div.grid6', { role: 'group', 'aria-labelledby': 'l-tables' }, E.TABLES.map((n) => choice(`t${n}`, setup.tables.includes(n), () => flip('tables', n), n)))],
  E.usesSize(setup) && [h('h2.section-title', { id: 'l-size' }, 'How big?'),
    h('div.grid3', { role: 'group', 'aria-labelledby': 'l-size' }, E.SIZES.map((n) => choice(`s${n}`, setup.size === n, () => again({ size: n }), `Up to ${n}`)))],
  h('button.btn.primary.grow', { type: 'submit', 'data-key': 'go' }, last ? 'Start pulling!' : 'Next player'));

  const y = window.scrollY;
  const focused = document.activeElement?.dataset?.key;
  show(`setup${slot}`, el, slot ? 'var(--blue-soft)' : 'var(--coral-soft)');
  if (keepScroll) {
    window.scrollTo(0, y);
    if (focused) el.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
}

const setupBack = (slot) => (slot === 1 ? showSetup(0) : goHome());

// ---------- The game ----------

let game = null;
let view = null; // the parts of the game screen that change
let typed = '';
let ready = 0; // when the sum appeared, to ignore a double tap on the button before it

const nameOf = (i) => (solo && i === 1 ? BUDDY : seats[i].user.name);
const boxOf = (i) => (seats[i].user.id ? S.playerStore(seats[i].user.id) : null);

function startGame() {
  clearTimers();
  const playing = solo ? [seats[0]] : seats;
  for (const s of playing) if (s.user.id) S.playerStore(s.user.id).set('setup', s.setup);
  game = E.createGame({ solo, players: playing.map((s) => S.loadPlayer(s.user.id ? S.playerStore(s.user.id) : null, s.setup)) });

  const other = solo ? 'buddy' : 'blue';
  const chip = (i) => h(`div.chip.look-${i ? other : 'coral'}`, h('span.avatar', { 'aria-hidden': 'true' }, initial(nameOf(i))), h('span.chip-name', nameOf(i)));
  view = { chips: [chip(0), chip(1)], turn: h('span.turn-no'), scene: h('div.scene', { html: tug(other) }), panel: h('div.panel') };
  show('game', h('div.screen.game',
    h('h1.visually-hidden', { tabindex: '-1' }, `${nameOf(0)} against ${nameOf(1)}`),
    h('div.game-top', view.chips[0], h('div.game-mid', iconBtn('pause', 'Pause', pause), view.turn), view.chips[1]),
    view.scene, view.panel));
  moveRope(0);
  handOver();
}

function moveRope(pos) {
  view.scene.querySelector('.rope').style.transform = `translateX(${pos * STEP}px)`;
}

/** Puts something in the panel under the rope, in the colour of whoever's turn it is. */
function panel(look, ...children) {
  view.panel.className = `panel look-${look}`;
  view.panel.replaceChildren(...children.flat().filter(Boolean));
  view.chips.forEach((c, i) => c.classList.toggle('on', game.winner === null && i === game.who));
  view.turn.textContent = game.winner !== null ? '' : E.round(game) > E.ROUNDS ? 'Next pull wins!' : `Turn ${E.round(game)} of ${E.ROUNDS}`;
  view.panel.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
}
const look = () => (game.who === 0 ? 'coral' : solo ? 'buddy' : 'blue');

/** "Theo, your turn!", so nobody answers someone else's sum by mistake. */
function handOver() {
  const name = nameOf(game.who);
  panel(look(),
    h('div.middle', h('span.avatar.huge', { 'aria-hidden': 'true' }, initial(name)),
      h('h2.your-turn', `${name}, your turn!`), h('p.lead', E.setupText(game.players[game.who].setup))),
    btn('.primary', () => { sound.play('tap'); ask(); }, 'I’m ready'));
  view.panel.querySelector('.btn').focus({ preventScroll: true });
}

function ask() {
  game = E.nextSum(game);
  showSum();
}

function showSum({ missed = false } = {}) {
  typed = '';
  ready = performance.now();
  const { sum, tries } = game;
  const p = game.runs[game.who];
  const answerBox = h('output.answer', { 'aria-label': 'Your answer' }, missed ? sum.answer : sum.pick ? '?' : '');
  view.answer = answerBox;
  const rows = E.picture(sum);
  const withPicture = missed || tries > 0 || sum.pick;
  const say = missed ? ['So close!', `${sum.text} = ${sum.answer}`] : tries ? E.clue(sum) : [sum.kind === 'sub' ? `${sum.b} taken away` : 'Count them if you like'];
  const grid = sum.kind === 'mul' || sum.kind === 'div';
  const hint = withPicture && h(`div.hint${grid ? '.grid' : ''}`,
    rows.length > 0 && h(`div.cells${grid ? '' : '.dots'}`, { 'aria-hidden': 'true', style: { '--rows': rows.length, '--cols': rows[0].length } },
      rows.map((r) => h('div.cell-row', r.map((c, i) => h(`span.cell.${c}${i && c !== r[i - 1] ? '.gap' : ''}`))))),
    h('p', { role: 'status' }, say.map((t) => h('span', t))));

  let controls;
  if (missed) controls = btn('.primary', () => { if (settled()) finishTurn(); }, 'OK');
  else if (sum.pick) {
    controls = h('div.picks', { role: 'group', 'aria-label': 'Pick the answer' }, sum.choices.map((n) =>
      h('button.key.pick', { type: 'button', disabled: game.wrong.includes(n), onclick: () => submit(n) }, n)));
  } else {
    const key = (n) => h('button.key', { type: 'button', onclick: () => type(n) }, n);
    controls = h('div.pad-keys', { role: 'group', 'aria-label': 'Number pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(key),
      h('button.key', { type: 'button', 'aria-label': 'Rub out', onclick: rub }, icon('rub', 26)), key(0),
      h('button.key.go', { type: 'button', 'aria-label': 'Check my answer', onclick: check }, icon('check', 28)));
  }
  panel(look(),
    h('div.sum-head', h('h2', `${possessive(nameOf(game.who))} turn`),
      h('span', p === 2 ? 'Get this for a super pull!' : p === 1 ? '1 in a row' : '')),
    h('div.sum', { role: 'group', tabindex: '-1', 'data-autofocus': '', 'aria-label': `${sum.text} equals` }, h('span', `${sum.text} =`), answerBox),
    hint, h('div.grow', controls));
}

const answering = () => screen === 'game' && game?.sum && !!view.answer?.isConnected && !document.querySelector('.dialog-backdrop');
const settled = () => performance.now() - ready > 350;

function type(n) {
  if (!answering() || !settled() || typed.length >= 3) return;
  typed += n;
  view.answer.textContent = typed;
}
function rub() {
  typed = typed.slice(0, -1);
  if (view.answer) view.answer.textContent = typed;
}
function check() { if (typed !== '') submit(Number(typed)); }

function submit(value) {
  if (!answering() || !settled() || game.wrong.includes(value)) return;
  const { sum } = game;
  const r = E.answer(game, value);
  game = r.game;
  S.savePlayer(boxOf(game.who), game.players[game.who]);
  if (r.result === 'right') heave(sum, r.units, r.units === 4 ? ['Super pull!', '3 in a row, so that’s a double.'] : r.units === 1 ? ['Got it!', 'A little pull that time.'] : ['Heave!', 'Right first time.']);
  else { sound.play('wrong'); showSum({ missed: r.result === 'miss' }); }
}

/** The rope moves over in three or four heaves, then it's the next turn. */
function heave(sum, units, [shout, why]) {
  const to = game.pos;
  const from = view.pos ?? 0;
  const n = units === 4 ? 4 : 3;
  sound.play(units === 4 ? 'super' : 'right');
  view.scene.classList.add(`pull${game.who}`);
  panel(look(), h('div.middle', { role: 'status' }, h('h2.shout', shout), h('p.sum-done', `${sum.text} = ${sum.answer}`), h('p.lead', why)));
  for (let i = 1; i <= n; i++) after(250 + (i - 1) * HEAVE, () => { sound.play('heave'); moveRope(from + (to - from) * i / n); });
  after(750 + n * HEAVE, () => { view.pos = to; view.scene.classList.remove('pull0', 'pull1'); finishTurn(); });
}

function finishTurn() {
  game = E.endTurn(game);
  if (game.winner !== null) finish();
  else if (!solo) handOver();
  else if (E.isBuddy(game)) buddyTurn();
  else ask();
}

function buddyTurn() {
  game = E.nextSum(game);
  const { sum } = game;
  const tell = (head, text, why) => panel('buddy', h('div.middle', { role: 'status' }, h('h2.your-turn', head), h('p.sum-done.plain', text), h('p.lead', why)));
  tell('Buddy’s turn', `${sum.text} = ?`, 'Hmm, let me think…');
  after(1700, () => {
    const r = E.buddyAnswer(game);
    game = r.game;
    if (r.result === 'right') heave(sum, r.units, r.units === 4 ? ['Super pull!', '3 in a row for Buddy.'] : ['Heave!', 'Buddy got that one.']);
    else {
      sound.play('slip');
      tell('Buddy got muddled!', `${sum.text} = ${sum.answer}`, 'No pull that time.');
      after(2000, finishTurn);
    }
  });
}

function finish() {
  const w = game.winner;
  view.scene.innerHTML = ending(w, solo ? 'buddy' : 'blue');
  const childWon = !solo || w === 0;
  sound.play(childWon ? 'win' : 'lose');
  if (childWon) view.scene.append(confetti());
  panel('win',
    h('h2.win-title', { tabindex: '-1', 'data-autofocus': '' }, `${nameOf(w)} wins!`),
    game.players.map((p, i) => h('div.card.result',
      h('div.result-top', h('b', nameOf(i)), h('span', `${p.right} of ${p.turns} right`)),
      p.practise
        ? h('p.practise', h('span', 'One to practise'), h('b', `${p.practise.text} = ${p.practise.answer}`))
        : h('p.practise', h('span', 'Every one'), h('b', 'first time!')),
      E.readyForHarder(p) && h('p.harder', 'These are easy for you now. Fancy harder sums?'))),
    h('div.grow.stack', btn('.primary', startGame, 'Pull again!'), btn('.white', () => showSetup(0), solo ? 'Change my sums' : 'Change our sums')));
}

// ---------- Pop-ups ----------

function dialog(build, onClose) {
  const opener = document.activeElement;
  const box = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' });
  const backdrop = h('div.dialog-backdrop', box);
  const close = (then) => {
    backdrop.remove();
    root.inert = false;
    document.removeEventListener('keydown', onKey, true);
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    (typeof then === 'function' ? then : onClose)?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const items = [...box.querySelectorAll('button')];
      const edge = e.shiftKey ? items[0] : items.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? items.at(-1) : items[0]).focus(); }
    }
  };
  box.append(...build(close));
  document.body.append(backdrop);
  root.inert = true;
  document.addEventListener('keydown', onKey, true);
  box.querySelector('button').focus();
}

const isOpen = () => !!document.querySelector('.dialog-backdrop');

function pause() {
  if (isOpen() || screen !== 'game') return;
  if (game.winner !== null) { goHome(); return; }
  pauseTimers();
  root.classList.add('paused');
  const on = () => root.classList.remove('paused');
  dialog((close) => [
    h('h2.dialog-title', { id: 'dlg-title' }, 'Having a rest'),
    btn('.primary', close, icon('play', 24), 'Carry on'),
    soundSwitch(),
    btn('.white', () => close(() => { on(); goHome(); }), 'Stop playing'),
  ], () => { on(); resumeTimers(); });
}

function settingsDialog() {
  dialog((close) => [h('h2.dialog-title', { id: 'dlg-title' }, 'Settings'), soundSwitch(), btn('.primary', close, 'Done')]);
}

function soundSwitch() {
  const b = h('button.toggle-row', { type: 'button', role: 'switch', 'aria-checked': String(settings.sounds) }, h('span', 'Sounds'), h('span.switch', h('span.knob')));
  b.addEventListener('click', () => {
    settings = { ...settings, sounds: !settings.sounds };
    myBox.set('settings', settings);
    b.setAttribute('aria-checked', String(settings.sounds));
    sound.play('tap');
  });
  return b;
}

// ---------- Keyboard, back button, screen lock ----------

document.addEventListener('keydown', (e) => {
  if (!answering() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { pause(); return; }
  if (game.sum.pick || view.panel.querySelector('.pad-keys') === null) return;
  if (/^\d$/.test(e.key)) { e.preventDefault(); type(e.key); }
  else if (e.key === 'Backspace') { e.preventDefault(); rub(); }
  else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); check(); }
});

const trapBack = () => history.pushState({ tug: true }, '');
window.addEventListener('popstate', () => {
  if (isOpen()) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  else if (screen === 'game') pause();
  else if (screen === 'setup1') showSetup(0);
  else if (screen !== 'home') goHome();
  else { history.back(); return; } // on Home, the back button leaves the game
  trapBack();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'game' && game?.winner === null) pause();
  if (!document.hidden) wakeLock(screen === 'game');
});

let lock = null;
async function wakeLock(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator && !document.hidden) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { await lock.release(); lock = null; }
  } catch { lock = null; }
}

// ---------- Start ----------

document.addEventListener('pointerdown', () => sound.unlock(), { once: true });
startOffline({ onUpdate: (apply) => { updateReady = apply; if (screen === 'home') goHome(); } });
trapBack();
goHome();
