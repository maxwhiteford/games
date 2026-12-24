// Start-up, switching screens, the back button and offline updates.

import { openStore, loadTools, saveTools } from './store.js';
import { openSheet } from './ui.js';
import { home } from './screens/home.js';
import { draw } from './screens/draw.js';

const SCREENS = { home, draw };
const root = document.getElementById('app');
let screen = null; // { name, params, leave }
let queue = Promise.resolve();
let askedToKeep = false;

export const app = {
  store: null,
  tools: loadTools(),
  updateReady: null,

  saveTools(tools) {
    app.tools = tools;
    saveTools(tools);
  },

  /** Show a screen. The one being left finishes saving first. */
  go(name, params = {}) {
    queue = queue.then(() => show(name, params)).catch(() => {});
    return queue;
  },

  /** Show Home again with fresh data, if Home is showing. */
  refresh() {
    if (screen?.name === 'home') app.go('home');
  },

  /** Ask the browser not to clear saved drawings when space runs low. */
  askToKeep() {
    if (askedToKeep) return;
    askedToKeep = true;
    navigator.storage?.persist?.().catch(() => {});
  },
};

async function show(name, params) {
  if (openSheet()) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  const changed = screen?.name !== name;
  if (screen?.leave) await screen.leave();
  const out = SCREENS[name](app, params);
  screen = { name, params, leave: out.leave };
  root.replaceChildren(out.el);
  root.dataset.screen = name;
  document.body.dataset.screen = name;
  if (changed) {
    window.scrollTo(0, 0);
    (root.querySelector('[data-autofocus]') || root.querySelector('h1'))?.focus({ preventScroll: true });
  }
}

// ----- The phone's back button -----

function trapBack() {
  history.pushState({ drawing: true }, '');
}

window.addEventListener('popstate', () => {
  if (openSheet()) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    trapBack();
  } else if (screen && screen.name !== 'home') {
    app.go('home');
    trapBack();
  } else {
    // On Home, the back button leaves.
    history.back();
  }
});

// ----- Offline support and updates -----

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      const offer = (worker) => {
        app.updateReady = () => worker.postMessage({ type: 'SKIP_WAITING' });
        app.refresh();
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

trapBack();
registerServiceWorker();
app.store = await openStore();
app.go('home');
