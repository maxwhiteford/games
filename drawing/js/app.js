// Start-up, switching screens, the back button and offline updates.

import { startOffline } from '../../shared/offline.js';
import { keepAwake } from '../../shared/awake.js';
import { openStore, loadTools, saveTools } from './store.js';
import { drawingsDb, userLocalStorage, currentUser } from '../../account/household.js';
import { keepPicturesInStep } from '../../account/pictures.js';

// Each player in the household has their own drawings and tools.
const mine = userLocalStorage();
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
  tools: loadTools(mine),
  player: currentUser().name,
  updateReady: null,

  saveTools(tools) {
    app.tools = tools;
    saveTools(tools, mine);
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
  // The site's one service worker saves every game, this one included.
  startOffline({
    onUpdate: (apply) => {
      app.updateReady = apply;
      app.refresh();
    },
  });
}

// ----- Start -----

trapBack();
registerServiceWorker();
keepAwake(() => screen?.name === 'draw');
// Signed in, pictures also follow each player to their other devices.
app.store = await keepPicturesInStep(await openStore(drawingsDb()), { onChange: () => app.refresh() });
app.go('home');
