// Pass-and-play setup: who's playing, which way to play and how many rounds.

import { h, header, icon, avatar, modeIcon } from '../ui.js';
import { PLAYER_COLORS } from '../store.js';
import { defaultRounds } from '../modes.js';
import { users } from '../../../account/household.js';

const MIN = 2;
const MAX = 6;
const MAX_ROUNDS = 10;

const MODE_INFO = [
  { id: 'circle', label: 'Word Circle', rec: true, desc: 'Everyone writes a word for the next player. Everyone guesses every round.' },
  { id: 'boss', label: 'Word Boss', rec: false, desc: 'One player writes a word, everyone else tries it. Take turns being the boss.' },
];

const clean = (n) => String(n).trim().replace(/\s+/g, ' ').slice(0, 16);

/** The colour each row will get, worked out the same way the store assigns new players. */
function previewColors(rows, saved) {
  const used = new Set(saved.map((p) => p.color));
  let count = saved.length;
  return rows.map((r) => {
    const name = clean(r.name).toLowerCase();
    const found = name && saved.find((p) => p.name.toLowerCase() === name);
    if (found) return found.color;
    let c = PLAYER_COLORS.findIndex((_, i) => !used.has(i));
    if (c === -1) c = count % PLAYER_COLORS.length;
    used.add(c);
    count += 1;
    return c;
  });
}

export function friendsSetup(app, params) {
  const { store } = app;
  const saved = store.recentPlayers();
  const s = params;
  if (!s.ready) {
    const last = store.games().at(-1)?.players || store.current()?.players || [];
    const names = last.map((id) => saved.find((p) => p.id === id)?.name).filter(Boolean).slice(0, MAX);
    while (names.length < MIN) names.push('');
    Object.assign(s, { ready: true, rows: names.map((name) => ({ name })), mode: 'circle', rounds: null });
  }
  const n = s.rows.length;
  const rounds = s.rounds ?? defaultRounds(s.mode, n);
  const colors = previewColors(s.rows, saved);
  const err = h('p.form-error', { role: 'alert' });

  const rows = s.rows.map((r, i) => {
    const av = avatar({ name: r.name || String(i + 1), color: colors[i] }, 42);
    return h('div.name-field',
      av,
      h('label',
        h('span.label', `Player ${i + 1}`),
        h('input', {
          type: 'text', value: r.name, maxlength: 16, autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false',
          placeholder: 'Name', 'data-key': `name-${i}`, enterkeyhint: i === n - 1 ? 'done' : 'next',
          oninput: (e) => {
            r.name = e.target.value;
            av.textContent = (r.name.trim()[0] || String(i + 1)).toUpperCase();
          },
        })),
      n > MIN && h('button.remove-btn', {
        type: 'button', 'aria-label': `Remove ${r.name.trim() || `player ${i + 1}`}`,
        onclick: () => { s.rows.splice(i, 1); app.rerender(); },
      }, icon('close', 18)));
  });

  const inGame = new Set(s.rows.map((r) => clean(r.name).toLowerCase()).filter(Boolean));
  // People who played here before, then the household's other players.
  const known = new Set(saved.map((p) => p.name.toLowerCase()));
  const family = users().filter((u) => !known.has(u.name.toLowerCase())).map((u, i) => ({ name: clean(u.name), color: (saved.length + i) % PLAYER_COLORS.length }));
  const chips = [...saved, ...family].filter((p) => !inGame.has(p.name.toLowerCase())).slice(0, 8);
  const addSaved = (p) => {
    const empty = s.rows.find((r) => !r.name.trim());
    if (empty) empty.name = p.name;
    else if (s.rows.length < MAX) s.rows.push({ name: p.name });
    app.rerender();
  };

  function start() {
    const names = s.rows.map((r) => clean(r.name));
    if (names.some((x) => !x)) {
      err.textContent = 'Every player needs a name.';
      return;
    }
    const lower = names.map((x) => x.toLowerCase());
    if (new Set(lower).size !== lower.length) {
      err.textContent = 'Two players have the same name. Add a letter to one of them!';
      return;
    }
    const ids = names.map((x) => store.playerByName(x).id);
    app.startGame({ mode: s.mode, playerIds: ids, rounds });
  }

  return h('div.screen.setup',
    header('Play with friends', () => app.go('home')),
    h('h2.section-title', 'Who’s playing? ', h('small', `(${MIN} to ${MAX})`)),
    rows,
    n < MAX && h('button.add-btn', {
      type: 'button', 'data-key': 'add',
      onclick: () => { s.rows.push({ name: '' }); app.rerender(); queueMicrotask(() => document.querySelector(`[data-key="name-${n}"]`)?.focus()); },
    }, icon('plus', 20), 'Add a player'),
    chips.length > 0 && n <= MAX && h('div.before',
      h('span', 'Quick add:'),
      chips.map((p) => h('button.before-chip', {
        type: 'button', 'aria-label': `Add ${p.name}`, disabled: n >= MAX && !s.rows.some((r) => !r.name.trim()),
        onclick: () => addSaved(p),
      }, h('i', { style: { background: PLAYER_COLORS[p.color]?.bg } }), `${p.name} +`))),
    h('h2.section-title', 'How should we play?'),
    MODE_INFO.map((m) => h('button.choice.mode', {
      type: 'button', 'aria-pressed': String(s.mode === m.id), 'data-key': `mode-${m.id}`,
      onclick: () => { s.mode = m.id; s.rounds = null; app.rerender(); },
    },
    modeIcon(m.id),
    h('span.mode-text',
      h('span.mode-name', m.label, m.rec && h('span.badge', 'Best for 3+')),
      h('span.mode-desc', m.desc)))),
    h('div.stepper-row',
      h('span', { id: 'rounds-label' }, 'Rounds'),
      h('div.stepper', { role: 'group', 'aria-labelledby': 'rounds-label' },
        h('button', { type: 'button', 'aria-label': 'Fewer rounds', 'data-key': 'less', disabled: rounds <= 1, onclick: () => { s.rounds = Math.max(1, rounds - 1); app.rerender(); } }, '−'),
        h('output', { 'aria-live': 'polite' }, rounds),
        h('button', { type: 'button', 'aria-label': 'More rounds', 'data-key': 'more', disabled: rounds >= MAX_ROUNDS, onclick: () => { s.rounds = Math.min(MAX_ROUNDS, rounds + 1); app.rerender(); } }, '+'))),
    s.mode === 'boss' && h('p.note', `Everyone gets a turn as the boss in ${n} rounds. The boss doesn’t score that round.`),
    err,
    h('button.btn.primary.grow', { type: 'button', onclick: start }, 'Start the game'),
  );
}
friendsSetup.back = () => 'home';
