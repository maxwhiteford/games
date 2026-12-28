// The home page: who is playing, and starting offline support and syncing.
// (In a file of its own because `_headers` doesn't allow scripts in a page.)

import { registerServiceWorker, h } from './shared/ui.js';
import { users, currentUser, setCurrentUser, isSignedIn, username } from './account/household.js';
import { keepFresh } from './account/ui.js';
import { startSync } from './account/sync.js';

// Who's playing: everyone in the household, to pick before choosing a game.
function showPlayers() {
  const me = currentUser();
  document.getElementById('who-people').replaceChildren(...users().map((u, i) => h('button.who-opt', {
    type: 'button', class: u.id === me.id ? 'on' : '', 'aria-pressed': String(u.id === me.id),
    onclick: () => { setCurrentUser(u.id); showPlayers(); },
  }, h('span.uc-dot', { 'data-i': String(i % 8) }), h('span', u.name))),
  h('a.who-opt.who-add', { href: './account/#add' }, h('span', '+'), h('span', 'Add a player')));
  document.getElementById('who-note').replaceChildren(...(isSignedIn()
    ? ['Signed in as the ', h('b', username()), ' household. Each player’s games and ratings follow them to every device.']
    : ['Each player’s games are saved on this device. ', h('a', { href: './account/' }, 'Sign in or create a household'), ' to rate online games and use more than one device.']));
}
showPlayers();
keepFresh(showPlayers);
startSync(); // so switching player shows their latest games
registerServiceWorker({ name: 'Games' });
