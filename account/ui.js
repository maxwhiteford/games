// "Who's playing?" for the ages 10+ games and the home page: a chip showing
// the current player, and a sheet to switch. Built on shared/ui.js.

import { h, icon, sheet } from '../shared/ui.js';
import { users, currentUser, setCurrentUser, isSignedIn, username, refresh } from './household.js';
import { setConflictResolver } from './sync.js';

const ROOT = new URL('../', import.meta.url).pathname; // the site root

// Fills `button` with the current player's name (and `extra`, such as a
// rating) and makes it open the switcher.
export function userChip(button, { extra = null, label = '' } = {}) {
  const u = currentUser();
  button.classList.add('user-chip');
  button.replaceChildren(...[h('span.uc-dot', { 'data-i': String(users().indexOf(u) % 8) }), h('span.uc-name', u.name), extra].filter(Boolean));
  button.setAttribute('aria-label', `Playing as ${u.name}${label ? `, ${label}` : ''}. Switch player`);
  button.onclick = () => whoSheet();
  return button;
}

// Lets someone choose who is playing. Switching reloads the page, so each
// game starts again with that player's saved data.
export async function whoSheet({ reload = true } = {}) {
  const list = users();
  const me = currentUser();
  const body = h('div.who-sheet',
    h('div.who-list', list.map((u, i) => h('button.who-opt', {
      type: 'button', class: u.id === me.id ? 'on' : '', 'aria-pressed': String(u.id === me.id),
      onclick: (e) => { e.currentTarget.closest('dialog').close(); choose(u.id); },
    }, h('span.uc-dot', { 'data-i': String(i % 8) }), h('span', u.name), u.id === me.id ? icon('check', 18) : null))),
    h('p.who-account.muted', isSignedIn()
      ? ['Household: ', h('b', username()), '. ', h('a', { href: ROOT + 'account/' }, 'Manage players')]
      : ['Players are saved on this device only. ', h('a', { href: ROOT + 'account/' }, 'Sign in or create a household'), ' to keep them on every device.']));
  let chosen = null;
  const choose = (id) => { chosen = id; };
  const action = await sheet({ title: 'Who’s playing?', body, actions: [{ label: 'Add a player', value: 'add' }], className: 'who' });
  if (action === 'add') { location.href = ROOT + 'account/#add'; return null; }
  if (chosen && chosen !== me.id) {
    setCurrentUser(chosen);
    if (reload) location.reload();
    return chosen;
  }
  return null;
}

// Keeps the household up to date with the server in the background. If the
// players changed (renamed, removed, or signed out elsewhere), `onChange`
// runs; by default the page reloads when the current player is gone.
export function keepFresh(onChange) {
  const before = currentUser().id;
  refresh().then((r) => {
    if (r !== 'changed') return;
    if (onChange) onChange();
    else if (currentUser().id !== before) location.reload();
  });
}

// Two devices played the same game while out of step: ask which to keep.
setConflictResolver(async ({ name, player, updated }) => {
  const who = users().find((u) => u.id === player);
  const when = updated ? new Date(updated).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : null;
  const choice = await sheet({
    title: `Which ${name} game?`,
    body: h('div',
      h('p', `${who && who.id !== currentUser().id ? `${who.name} has` : 'You have'} a ${name} game in progress here, and a different one from another device${when ? ` (last played ${when})` : ''}.`),
      h('p.muted', 'Keep one of them. The other is lost.')),
    actions: [
      { label: 'Keep the other device’s', value: 'remote' },
      { label: 'Keep this device’s', value: 'local', primary: true },
    ],
    dismissible: false,
  });
  return choice || 'local';
});
