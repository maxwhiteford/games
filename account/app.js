// The household page: the players, and the household account.
//
// Signed out, the players live on this device; you can sign in to a
// household or create one (which takes this device's players with it).
// Signed in, you manage the household's players and its password.

import { h, icon, sheet, toast, confirm, registerServiceWorker } from '../shared/ui.js';
import {
  household, users, currentUser, setCurrentUser, isSignedIn, username, api, applyServer, signOutHere, refresh,
  addLocalUser, renameLocalUser, removeLocalUser, moveUserData, hasData,
} from './household.js';
import { startSync, sync } from './sync.js';
import { ruleFor } from './sync-rules.js';
import './ui.js'; // asks which game to keep when two devices played the same one

const app = document.getElementById('app');
const field = (label, input, hint) => h('label.field', h('span.field-label', label), input, hint ? h('span.field-hint', hint) : null);
const input = (attrs) => h('input.text-input', attrs);
const busy = async (button, work) => {
  button.disabled = true;
  try { return await work(); } finally { button.disabled = false; }
};

function render() {
  const signedIn = isSignedIn();
  app.replaceChildren(...[
    signedIn ? h('section.card.acct-head',
      h('span.acct-icon', icon('people', 24)),
      h('div', h('h2', username()), h('p.muted', 'Signed in. Every device signed in to this household shares these players, their ratings and their saved games.')))
      : h('section.card.acct-head',
        h('span.acct-icon', icon('people', 24)),
        h('div', h('h2', 'Players on this device'), h('p.muted', 'Signed out: these players and their games are saved on this device only.'))),
    playersCard(),
    signedIn ? null : signInCard(),
    signedIn ? null : createCard(),
    signedIn ? accountCard() : null].filter(Boolean));
  if (location.hash === '#add') { location.hash = ''; app.querySelector('.add-row input')?.focus(); }
}

// ---------- Players ----------

function playersCard() {
  const me = currentUser();
  const signedIn = isSignedIn();
  const addInput = input({ maxlength: 24, placeholder: 'Name', 'aria-label': 'New player’s name' });
  const addBtn = h('button.btn.primary', { type: 'submit' }, icon('check', 18), 'Add');
  return h('section',
    h('h2.section-title', 'Players'),
    h('div.card.list',
      users().map((u, i) => h('div.row.player-row',
        h('span.uc-dot', { 'data-i': String(i % 8) }),
        h('span.row-main', h('b', u.name), u.id === me.id ? h('small', 'Playing now') : null),
        u.id === me.id ? null : h('button.btn.sm', { type: 'button', onclick: () => { setCurrentUser(u.id); render(); toast(`${u.name} is playing now.`); } }, 'Play as'),
        h('button.icon-btn', { type: 'button', 'aria-label': `Rename ${u.name}`, onclick: () => renameUser(u) }, icon('pencil', 18)),
        users().length > 1 ? h('button.icon-btn', { type: 'button', 'aria-label': `Remove ${u.name}`, onclick: () => removeUser(u) }, icon('x', 18)) : null)),
      h('form.row.add-row', {
        onsubmit: (e) => {
          e.preventDefault();
          const name = addInput.value.trim();
          if (!name) { addInput.focus(); return; }
          busy(addBtn, async () => {
            try {
              if (signedIn) applyServer(await api('users', 'POST', { name }));
              else addLocalUser(name);
              render();
              toast(`${name} added.`);
            } catch (err) { toast(err.message); }
          });
        },
      }, addInput, addBtn)));
}

async function renameUser(u) {
  const name = input({ maxlength: 24, value: u.name, 'aria-label': 'Name' });
  setTimeout(() => { name.focus(); name.select(); }, 30);
  const ok = await sheet({ title: `Rename ${u.name}`, body: name, actions: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true }] });
  if (!ok || !name.value.trim()) return;
  try {
    if (isSignedIn()) applyServer(await api(`users/${u.id}`, 'PATCH', { name: name.value }));
    else renameLocalUser(u.id, name.value);
    render();
  } catch (err) { toast(err.message); }
}

async function removeUser(u) {
  const ok = await confirm(`Remove ${u.name}?`, isSignedIn()
    ? `${u.name} leaves this household, on every device. Their past games stay in other players’ history.`
    : `${u.name} and everything they have saved on this device will be deleted.`, { ok: 'Remove', danger: true });
  if (!ok) return;
  try {
    if (isSignedIn()) applyServer(await api(`users/${u.id}`, 'DELETE'));
    else removeLocalUser(u.id);
    render();
  } catch (err) { toast(err.message); }
}

// ---------- Signing in ----------

function signInCard() {
  const name = input({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', 'aria-label': 'Household username' });
  const pass = input({ type: 'password', autocomplete: 'current-password', 'aria-label': 'Password' });
  const err = h('p.form-error', { role: 'alert' });
  const btn = h('button.btn.primary', { type: 'submit' }, 'Sign in');
  return h('section',
    h('h2.section-title', 'Sign in to your household'),
    h('form.card.form', {
      onsubmit: (e) => {
        e.preventDefault();
        err.textContent = '';
        busy(btn, async () => {
          const before = household();
          try {
            const data = await api('login', 'POST', { username: name.value, password: pass.value });
            await afterSignIn(before, data);
          } catch (e2) { err.textContent = e2.message; }
        });
      },
    }, field('Username', name), field('Password', pass), err, h('div.form-actions', btn)));
}

function createCard() {
  const name = input({ autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30, 'aria-label': 'Choose a household username' });
  const pass = input({ type: 'password', autocomplete: 'new-password', 'aria-label': 'Choose a password' });
  const again = input({ type: 'password', autocomplete: 'new-password', 'aria-label': 'Password again' });
  const err = h('p.form-error', { role: 'alert' });
  const btn = h('button.btn.primary', { type: 'submit' }, 'Create household');
  const list = users().map((u) => u.name).join(', ');
  return h('section',
    h('h2.section-title', 'New here? Create a household'),
    h('form.card.form', {
      onsubmit: (e) => {
        e.preventDefault();
        err.textContent = '';
        if (pass.value !== again.value) { err.textContent = 'The two passwords don’t match.'; return; }
        busy(btn, async () => {
          try {
            const local = users();
            const data = await api('signup', 'POST', { username: name.value, password: pass.value, users: local });
            // A player whose id was already taken got a new one: move their data.
            for (const u of local) if (data.ids?.[u.id] && data.ids[u.id] !== u.id) moveUserData(u.id, data.ids[u.id]);
            const current = data.ids?.[currentUser().id];
            applyServer(data);
            if (current) setCurrentUser(current);
            render();
            toast('Household created. You’re signed in.');
            sync();
          } catch (e2) { err.textContent = e2.message; }
        });
      },
    },
    h('p.muted', `One username and password for your whole household. This device’s players (${list}) join it, with their ratings and saved games.`),
    field('Username', name, '3 to 30 letters or numbers. Not case-sensitive.'),
    field('Password', pass, 'At least 8 characters.'),
    field('Password again', again),
    err, h('div.form-actions', btn)));
}

// Two players turned out to be the same person: combine their saves the way
// two devices' copies are combined (games played add up, best times are kept).
function mergeSamePlayer(key, fromText, toText) {
  const m = key.match(/^([a-z]+\.v\d+)\.(.+)$/);
  const rule = m && ruleFor(m[1], m[2]);
  if (!rule) return null;
  try {
    const r = rule(null, JSON.parse(fromText), JSON.parse(toText));
    return r.conflict ? null : JSON.stringify(r.value);
  } catch { return null; }
}

// After signing in on a device that already had players of its own, asks
// what to do with each: add them to the household, treat them as one of the
// household's players (their saved games move across), or leave them.
async function afterSignIn(before, data) {
  const local = before.signedIn ? [] : before.users.filter((u) => hasData(u.id) && !data.users.some((x) => x.id === u.id));
  applyServer(data);
  if (local.length) {
    const choices = local.map((u) => {
      const match = data.users.find((x) => x.name.toLowerCase() === u.name.toLowerCase());
      const select = h('select.text-input', { 'aria-label': `What to do with ${u.name}` },
        h('option', { value: 'add' }, 'Add to the household'),
        data.users.map((x) => h('option', { value: x.id, selected: match?.id === x.id }, `Same person as ${x.name}`)),
        h('option', { value: 'leave' }, 'Leave on this device'));
      return { u, select };
    });
    await sheet({
      title: 'Players on this device',
      body: h('div.merge',
        h('p.muted', 'This device has players of its own. What should happen to them and their saved games?'),
        choices.map(({ u, select }) => h('label.field', h('span.field-label', u.name), select))),
      actions: [{ label: 'Done', value: true, primary: true }],
      dismissible: false,
    });
    for (const { u, select } of choices) {
      try {
        if (select.value === 'add') {
          const r = await api('users', 'POST', { id: u.id, name: u.name });
          moveUserData(u.id, r.id);
          applyServer(r);
        } else if (select.value !== 'leave') {
          moveUserData(u.id, select.value, { onlyMissing: true, merge: mergeSamePlayer });
        }
      } catch (err) { toast(`${u.name}: ${err.message}`); }
    }
  }
  render();
  toast(`Signed in to ${username()}.`);
  sync(); // fetch the household's saved games, and send this device's
  if (household().mustChange) changePassword({ forced: true });
}

// ---------- The account ----------

function accountCard() {
  return h('section',
    h('h2.section-title', 'Household account'),
    h('div.card.list',
      h('button.row.row-btn', { type: 'button', onclick: () => changePassword() }, h('span.row-icon', icon('settings', 18)), h('span.row-main', h('b', 'Change password'), h('small', 'Signs out every other device.'))),
      h('button.row.row-btn', { type: 'button', onclick: signOut }, h('span.row-icon', icon('back', 18)), h('span.row-main', h('b', 'Sign out on this device'), h('small', 'The household’s players stay safe on the server.'))),
      h('button.row.row-btn.danger-row', { type: 'button', onclick: deleteHousehold }, h('span.row-icon', icon('x', 18)), h('span.row-main', h('b', 'Delete this household'), h('small', 'Removes the account and its players for good.')))));
}

async function changePassword({ forced = false } = {}) {
  const current = input({ type: 'password', autocomplete: 'current-password', 'aria-label': 'Current password' });
  const next = input({ type: 'password', autocomplete: 'new-password', 'aria-label': 'New password' });
  const again = input({ type: 'password', autocomplete: 'new-password', 'aria-label': 'New password again' });
  const err = h('p.form-error', { role: 'alert' });
  for (;;) {
    const ok = await sheet({
      title: forced ? 'Choose a new password' : 'Change password',
      body: h('div.form', forced ? h('p.muted', 'Your password was reset. Please choose a new one.') : null,
        field(forced ? 'The password you were given' : 'Current password', current), field('New password', next, 'At least 8 characters.'), field('New password again', again), err),
      actions: [{ label: forced ? 'Later' : 'Cancel', value: false }, { label: 'Save', value: true, primary: true }],
    });
    if (!ok) return;
    if (next.value !== again.value) { err.textContent = 'The new passwords don’t match.'; continue; }
    try {
      applyServer(await api('password', 'POST', { current: current.value, next: next.value }));
      toast('Password changed.');
      return;
    } catch (e) { err.textContent = e.message; }
  }
}

async function signOut() {
  if (!(await confirm('Sign out on this device?', 'You can sign in again any time. Until then, this device starts with a new player of its own.', { ok: 'Sign out' }))) return;
  try { await api('logout', 'POST', {}); } catch { /* signed out here anyway */ }
  signOutHere();
  render();
}

async function deleteHousehold() {
  const pass = input({ type: 'password', autocomplete: 'current-password', 'aria-label': 'Password' });
  const err = h('p.form-error', { role: 'alert' });
  for (;;) {
    const ok = await sheet({
      title: `Delete ${username()}?`,
      body: h('div.form', h('p', 'This deletes the household account and its players, with their ratings, for good. It can’t be undone.'), field('Type the household’s password to confirm', pass), err),
      actions: [{ label: 'Cancel', value: false }, { label: 'Delete household', value: true, danger: true }],
    });
    if (!ok) return;
    try {
      await api('delete', 'POST', { password: pass.value });
      signOutHere();
      render();
      toast('The household has been deleted.');
      return;
    } catch (e) { err.textContent = e.message; }
  }
}

render();
startSync();
refresh().then((r) => { if (r === 'changed') render(); if (household().mustChange) changePassword({ forced: true }); });
registerServiceWorker({ name: 'Games' });
