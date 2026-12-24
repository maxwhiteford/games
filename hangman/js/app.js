// App start-up, screen switching, pop-ups and the pass-and-play game flow.

import { createStore, newId } from './store.js';
import { createSound } from './sound.js';
import { h, icon, tabletQuery } from './ui.js';
import * as M from './modes.js';
import * as E from './engine.js';
import { SCREENS } from './screens/index.js';

const root = document.getElementById('app');
const store = createStore();
let settings = store.settings();

/** Screens where the back button pauses instead of leaving. */
const IN_GAME = new Set(['pass', 'secret', 'game', 'result', 'scoreboard']);

export const app = {
  store,
  sound: createSound(() => settings.sounds),
  screen: null,
  updateReady: null,

  get settings() { return settings; },
  saveSettings(next) {
    settings = { ...settings, ...next };
    store.saveSettings(settings);
    applyTitle();
  },

  /** Tries a new word starts with: 10 when Classic builds the gallows too, else 6. */
  get maxWrong() {
    return settings.picture === 'classic' && settings.buildGallows ? E.BUILD_WRONG : E.MAX_WRONG;
  },

  /** Words that change with the picture setting. */
  get words() {
    const classic = settings.picture === 'classic';
    const build = classic && settings.buildGallows;
    return {
      title: classic ? 'Hangman' : 'Hang On!',
      lives: (n) => (classic ? (n === 1 ? 'try' : 'tries') : (n === 1 ? 'balloon' : 'balloons')),
      livesLeft: (n) => (classic ? (n === 1 ? 'try left' : 'tries left') : (n === 1 ? 'balloon left' : 'balloons left')),
      ouch: classic ? 'Uh-oh!' : 'Pop!',
      lost: classic ? 'The hangman got finished.' : 'All the balloons popped.',
      lostShort: classic ? 'Oh no — the hangman is finished!' : 'Oh no — all the balloons popped!',
      starsLine: build
        ? 'You saved him! One star for every body part not drawn'
        : classic ? 'You saved him! One star for every try left' : 'One star for every balloon Buddy kept',
      wrongRule: build
        ? 'The next piece of the gallows or the hangman gets drawn.'
        : classic ? 'Another piece of the hangman gets drawn.' : 'Buddy loses a balloon.',
      goal: build
        ? 'Guess the whole word before the hangman is finished. You get 10 tries: the gallows go up first, then him. Every body part not drawn is a star for you!'
        : classic
          ? 'Guess the whole word before the hangman is finished — you get 6 tries. Every try left is a star for you!'
          : 'Guess the whole word before all 6 balloons pop. Every balloon left is a star for you!',
    };
  },

  go(name, params = {}) {
    const changed = !app.screen || app.screen.name !== name;
    app.screen = { name, params };
    render(changed);
  },

  rerender() { render(false); },

  // ----- Pop-ups -----
  dialog,
  confirm({ title, body, yes, no = 'Cancel', danger = false, iconName = 'exit', onYes }) {
    return dialog((close) => [
      h('div.dialog-icon', { class: danger ? 'danger' : 'warn' }, icon(iconName, 36)),
      h('h2.dialog-title', { id: 'dlg-title' }, title),
      h('p.dialog-body', body),
      h('div.dialog-actions',
        danger
          ? [h('button.btn.white', { type: 'button', onclick: close }, no),
            h('button.btn.danger', { type: 'button', onclick: () => { close(); onYes(); } }, yes)]
          : [h('button.btn.primary', { type: 'button', onclick: close }, no),
            h('button.btn.white.danger-text', { type: 'button', onclick: () => { close(); onYes(); } }, yes)]),
    ], { centered: true, alert: true });
  },

  pause() {
    if (document.querySelector('.dialog-backdrop')) return;
    const game = store.current();
    dialog((close) => SCREENS.pauseDialog(app, close, game), { blur: true });
  },

  // ----- Pass-and-play flow -----
  startGame({ mode, playerIds, rounds }) {
    const old = store.current();
    // Starting over leaves an unfinished game behind: like quitting, its stars don't count.
    if (old && old.mode !== 'solo' && !old.finished) store.removeGameLog(old.id);
    store.touchPlayers(playerIds);
    requestPersistence();
    const game = M.createGame({ id: newId(), mode, players: playerIds, rounds, now: Date.now() });
    store.saveCurrent(game);
    app.go('pass');
  },

  /** Show whatever the saved game needs next. */
  resumeGame() {
    const game = store.current();
    if (!game) return app.go('home');
    if (game.mode === 'solo') return app.go('game');
    const step = M.currentStep(game);
    if (step.type === 'scores') return app.go('scoreboard');
    if (step.type === 'final') return app.go('champion');
    if (step.type === 'guess' && game.turn && E.isDone(game.turn)) return app.go('result');
    app.go('pass');
  },

  lockWord(word, clue) {
    let game = store.current();
    const step = M.currentStep(game);
    game = M.advance(M.recordWord(game, step.setter, step.guesser, word, clue));
    store.saveCurrent(game);
    app.resumeGame();
  },

  /** Called once a multiplayer turn is solved or lost. */
  finishTurn(turn) {
    let game = store.current();
    const step = M.currentStep(game);
    game = M.scoreTurn(game, step, turn);
    store.saveCurrent(game);
    store.addLog([{
      t: Date.now(), gameId: game.id, mode: game.mode,
      guesser: game.players[step.guesser], setter: game.players[step.setter],
      word: turn.word, clue: turn.clue, wrong: E.wrongCount(turn), stars: E.stars(turn), solved: E.isSolved(turn),
    }]);
  },

  nextStep() {
    const game = M.advance(store.current());
    store.saveCurrent(game);
    if (game.finished) finishGame(game);
    app.resumeGame();
  },

  endGameNow() {
    const game = { ...store.current(), finished: true };
    store.saveCurrent(game);
    finishGame(game);
    app.go('champion');
  },

  quitGame() {
    const game = store.current();
    if (game && game.mode !== 'solo') {
      // Stars from an unfinished game don't count.
      store.removeGameLog(game.id);
    }
    store.saveCurrent(null);
    app.go('home');
  },

  playAgain() {
    const last = store.current() || {};
    store.saveCurrent(null);
    if (last.players) app.startGame({ mode: last.mode, playerIds: last.players, rounds: last.rounds });
    else app.go('friendsSetup');
  },
};

function finishGame(game) {
  if (game.summarised) return;
  store.addGame({
    id: game.id, t: Date.now(), mode: game.mode, players: game.players, rounds: game.rounds,
    scores: game.scores, winners: M.winners(game.scores),
  });
  store.saveCurrent({ ...game, summarised: true });
}

// ----- Rendering -----

function render(changed) {
  const { name, params } = app.screen;
  const el = SCREENS[name](app, params);
  const focusKey = !changed && document.activeElement?.dataset?.key;
  root.replaceChildren(el);
  root.dataset.screen = name;
  document.body.dataset.screen = name;
  if (changed) {
    window.scrollTo(0, 0);
    (root.querySelector('[data-autofocus]') || root.querySelector('h1'))?.focus({ preventScroll: true });
  } else if (focusKey) {
    const same = root.querySelector(`[data-key="${focusKey}"]`);
    (same && !same.disabled ? same : root.querySelector('.key:not(:disabled), [data-autofocus]'))?.focus({ preventScroll: true });
  }
  wakeLock(IN_GAME.has(name));
}

function applyTitle() {
  document.title = app.words.title;
}

// ----- Pop-ups -----

function dialog(build, { blur = false, centered = false, alert = false, onClose } = {}) {
  const opener = document.activeElement;
  const backdrop = h('div.dialog-backdrop', { class: blur ? 'blur' : '' });
  const box = h('div.dialog', {
    role: alert ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title',
    class: centered ? 'centered' : '',
  });
  const close = () => {
    backdrop.remove();
    root.inert = false;
    root.classList.remove('blurred');
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') trapFocus(e, box);
  };
  box.append(...[build(close)].flat(Infinity).filter(Boolean));
  backdrop.append(box);
  document.body.append(backdrop);
  root.inert = true;
  if (blur) root.classList.add('blurred');
  document.addEventListener('keydown', onKey, true);
  (box.querySelector('[data-autofocus]') || box.querySelector('button, a, input'))?.focus();
  return close;
}

function trapFocus(e, box) {
  const items = [...box.querySelectorAll('button, a[href], input')].filter((x) => !x.disabled);
  if (!items.length) return;
  const first = items[0];
  const last = items.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// ----- Back button, hiding the app, screen wake -----

function trapBack() {
  history.pushState({ hangman: true }, '');
}

window.addEventListener('popstate', () => {
  const open = document.querySelector('.dialog-backdrop');
  const name = app.screen?.name;
  if (open) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    trapBack();
  } else if (IN_GAME.has(name)) {
    app.pause();
    trapBack();
  } else if (name && name !== 'home') {
    const back = SCREENS[name].back?.(app, app.screen.params) || 'home';
    app.go(back);
    trapBack();
  } else {
    // On Home, the back button leaves the game.
    history.back();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && app.screen?.name === 'game') app.pause();
  if (!document.hidden && IN_GAME.has(app.screen?.name)) wakeLock(true);
});

let lock = null;
async function wakeLock(on) {
  try {
    if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch { lock = null; }
}

async function requestPersistence() {
  try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
}

// ----- Offline support and updates -----

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      const offer = (worker) => {
        app.updateReady = () => worker.postMessage({ type: 'SKIP_WAITING' });
        if (app.screen?.name === 'home') app.rerender();
      };
      // Only a worker replacing an older version of this game is an update.
      if (reg.waiting && reg.active) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        const replacing = !!reg.active;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && replacing) offer(w);
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded || !app.updateReady) return;
        reloaded = true;
        location.reload();
      });
      reg.update().catch(() => {});
      // Save every other game on the site for offline play too. A dynamic
      // import, so this game never depends on the shared folder.
      import('../../shared/offline.js').then((m) => m.saveAllGames(reg)).catch(() => {});
    } catch { /* offline support unavailable; the game still works online */ }
  });
}

// ----- Start -----

document.addEventListener('pointerdown', () => app.sound.unlock(), { once: true });
applyTitle();
trapBack();
registerServiceWorker();
tabletQuery.addEventListener('change', () => { if (app.screen) app.rerender(); });
app.go('home');
if (store.current()?.finished) store.saveCurrent(null);
if (store.current()) SCREENS.resumeDialog(app);
