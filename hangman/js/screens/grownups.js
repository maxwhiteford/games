// The grown-ups' gate (press and hold) and settings.

import { h, header, icon, toggle } from '../ui.js';
import { figure } from '../art.js';

const HOLD_MS = 3000;

export function gate(app) {
  let timer = null;
  const label = h('span.lbl', 'Hold to unlock');
  const btn = h('button.hold', { type: 'button', 'aria-describedby': 'gate-help' }, h('span.fill'), label);
  const start = (e) => {
    e.preventDefault();
    if (timer) return;
    btn.classList.add('holding');
    label.textContent = 'Keep holding…';
    timer = setTimeout(() => {
      timer = null;
      if (app.screen?.name === 'gate') app.go('settings');
    }, HOLD_MS);
  };
  const stop = () => {
    clearTimeout(timer);
    timer = null;
    btn.classList.remove('holding');
    label.textContent = 'Hold to unlock';
  };
  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointerleave', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) start(e); });
  btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') stop(); });
  btn.addEventListener('blur', stop);

  return h('div.screen.gate',
    h('button.icon-btn', { type: 'button', 'aria-label': 'Back', onclick: () => app.go('home') }, icon('back', 22)),
    h('span.icon', { 'aria-hidden': 'true', style: { marginTop: '40px' }, html: '<svg width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#FFD23F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><circle cx="12" cy="16" r="1.2" fill="#FFD23F"/></svg>' }),
    h('h1', { tabindex: '-1' }, 'Grown-ups only'),
    h('p', { id: 'gate-help' }, 'Settings change how the game looks for everyone. Press and hold the button for 3 seconds.'),
    btn,
    h('p.foot', 'Not a grown-up? Tap back to keep playing.'),
  );
}
gate.back = () => 'home';

export function settings(app) {
  const { store } = app;
  const st = app.settings;
  const pic = (id, label, desc, art) => h('button.choice.pic', {
    type: 'button', 'aria-pressed': String(st.picture === id), 'data-key': `pic-${id}`,
    onclick: () => { app.saveSettings({ picture: id }); app.rerender(); },
  }, h('span.fig-mini', { html: art }), h('b', h('span.radio'), label), h('small', desc));

  const forget = () => app.confirm({
    title: 'Forget player names?',
    body: 'This removes every player’s name, the leaderboard and all score history on this device. This can’t be undone.',
    yes: 'Forget names', danger: true, iconName: 'person',
    onYes: () => { store.forgetPlayers(); app.rerender(); announce('Player names forgotten.'); },
  });
  const reset = () => app.confirm({
    title: 'Reset all scores?',
    body: [
      'This clears the leaderboard, everyone’s score history and solo streaks on this device. Player names are kept. ',
      h('strong', { style: { fontWeight: 900 } }, 'This can’t be undone.'),
    ],
    yes: 'Reset scores', danger: true, iconName: 'bin',
    onYes: () => { store.resetScores(); app.rerender(); announce('All scores reset.'); },
  });
  const status = h('p.note', { role: 'status', id: 'settings-status' });
  function announce(text) {
    queueMicrotask(() => { const el = document.getElementById('settings-status'); if (el) el.textContent = text; });
  }

  return h('div.screen.settings',
    header('Settings', () => app.go('home'), h('span.grownups', icon('lock', 14), 'Grown-ups')),
    h('h2.section-title', 'Game picture'),
    h('div.pic-grid', { role: 'group', 'aria-label': 'Game picture' },
      pic('balloons', 'Balloons', 'Buddy loses a balloon for each wrong letter', figure('balloons', 4)),
      pic('classic', 'Classic', 'The real gallows, drawn in a friendly style', figure('classic', 3))),
    st.picture === 'classic'
      ? toggle({
        label: 'Build the gallows too',
        sub: '10 tries: the gallows go up first, then the hangman. Stars still count his 6 body parts, so 6 is the most.',
        on: st.buildGallows,
        onchange: (v) => { app.saveSettings({ buildGallows: v }); app.rerender(); },
      })
      : null,
    h('p.note', st.picture === 'classic' && st.buildGallows
      ? 'Balloons always has 6 tries. Stars go up to 6 with either picture.'
      : 'Same rules and 6 tries either way. Only the picture and a few words change.'),
    h('h2.section-title', 'Playing'),
    toggle({ label: 'Sounds', sub: 'Pops, cheers and clicks', on: st.sounds, onchange: (v) => app.saveSettings({ sounds: v }) }),
    toggle({ label: 'Clues on to start with', sub: 'Players can still turn them off', on: st.clues, onchange: (v) => app.saveSettings({ clues: v }) }),
    h('h2.section-title', 'Saved on this device'),
    h('div.data-grid',
      h('button.data-btn', { type: 'button', onclick: forget }, 'Forget player names'),
      h('button.data-btn.danger', { type: 'button', onclick: reset }, 'Reset all scores')),
    h('p.note', { style: { fontSize: '13px' } }, 'No accounts, nothing sent anywhere. Both ask “Are you sure?” first.'),
    status,
  );
}
settings.back = () => 'home';
