// One tab at a time for a game saved on this device (Chess, Backgammon and
// Word Tiles against the computer, or between people on one device).
//
// A tab holds the whole game in memory, so with the same game in two tabs,
// each would save over the other's moves, and both would play the computer's
// turn. So the last tab to open a game holds it; any other showing it steps
// aside, and offers to carry on there instead (`elsewhere`).
//
// The holder's name is saved beside the game, as `tab.<key>`. It isn't in
// sync-rules.js, so it stays on this device.

import { h } from '../shared/ui.js';

const TAB = crypto.randomUUID();

// `key` is where the game is saved in `store` (a userStorage).
export function oneTab(store, key) {
  let text = null; // the game as this tab last saw it saved, or null if it couldn't be
  const now = () => JSON.stringify(store.get(key));
  const mine = () => { const t = store.get(`tab.${key}`); return t == null || t === TAB; };
  return {
    // Call before showing a game, and before saving a new one.
    claim() { store.set(`tab.${key}`, TAB); text = now(); },
    mine,
    // Saves the game. False, saving nothing, if another tab has it now.
    save(value) {
      if (!mine()) return false;
      text = store.set(key, value) ? JSON.stringify(value) : null;
      return true;
    },
    remove() { store.remove(key); text = null; },
    // Has it been changed under this tab (by a sync in another one)?
    changed: () => text != null && now() !== text,
  };
}

// Closes any open sheet, except the one asking which of two games to keep.
export function closeSheets() {
  for (const d of document.querySelectorAll('dialog[open]:not(.which-game)')) d.close();
}

// What a tab shows once another has its game.
export const elsewhere = (playHere) => h('div.page.home',
  h('section.card.pad', { role: 'status', style: { display: 'grid', gap: '12px' } },
    h('h2', { style: { margin: '0', fontSize: '18px' } }, 'This game is open in another tab'),
    h('p.muted', { style: { margin: '0' } }, 'You can carry on there, or play it here instead.'),
    h('div', { style: { display: 'flex', gap: '8px' } },
      h('button.btn.primary', { type: 'button', onclick: playHere }, 'Play here'),
      h('button.btn', { type: 'button', onclick: () => { location.hash = ''; } }, 'Home'))));
