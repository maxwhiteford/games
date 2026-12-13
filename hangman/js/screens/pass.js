// Handing the device over, and writing a secret word.

import { h, icon, avatar, possessive, listNames, tabletQuery } from '../ui.js';
import { PLAYER_COLORS } from '../store.js';
import * as M from '../modes.js';
import * as E from '../engine.js';
import { surpriseWord } from '../words.js';

export function gamePlayers(app, game) {
  const all = app.store.players();
  return game.players.map((id) => all.find((p) => p.id === id) || { id, name: 'Player', color: 0 });
}

function roundLabel(game) {
  return `Round ${game.round} of ${game.rounds}`;
}

const BUBBLES = '<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice"><g fill="#fff" opacity="0.18"><circle cx="40" cy="120" r="60"/><circle cx="360" cy="260" r="90"/><circle cx="30" cy="640" r="70"/><circle cx="350" cy="760" r="40"/></g></svg>';

export function pass(app) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode === 'solo') return redirect(app);
  const step = M.currentStep(game);
  if (step.type !== 'write' && step.type !== 'guess') return redirect(app);

  const players = gamePlayers(app, game);
  const writing = step.type === 'write';
  const who = writing ? players[step.setter] : players[step.guesser];
  const others = players.filter((p) => p !== who).map((p) => p.name);
  const color = PLAYER_COLORS[who.color] || PLAYER_COLORS[0];
  const prog = M.stepProgress(game);
  const device = tabletQuery.matches ? 'tablet' : 'phone';

  let pillText;
  let job;
  let extra;
  if (writing) {
    pillText = game.mode === 'boss' ? `${roundLabel(game)} · Boss’s word` : `${roundLabel(game)} · Secret word ${prog.index} of ${prog.total}`;
    job = [icon('pencil', 26), game.mode === 'boss'
      ? 'You’re the Word Boss! Write a word for everyone to guess.'
      : `You’ll write a secret word for ${players[step.guesser].name}`];
    extra = [h('span', icon('eyesClosed', 30), `${listNames(others)}: eyes closed!`)];
  } else {
    const w = M.wordFor(game, step);
    pillText = `${roundLabel(game)} · Guess ${prog.index} of ${prog.total}`;
    job = [icon('search', 26), `Time to guess ${possessive(players[step.setter].name)} word!`];
    const tries = game.turn ? E.maxWrong(game.turn) : app.maxWrong;
    extra = [
      h('span', icon('star', 22), `${tries} ${app.words.lives(tries)}`),
      w?.clue && h('span', `Clue: ${w.clue}`),
    ];
  }

  const go = () => {
    if (writing) return app.go('secret');
    let g = store.current();
    if (!g.turn) g = M.startTurn(g, step, app.maxWrong);
    store.saveCurrent(g);
    app.go('game');
  };

  return h('div.screen.pass', { style: { '--pc': color.bg, '--pi': color.ink } },
    h('div.pass-bubbles', { 'aria-hidden': 'true', html: BUBBLES }),
    h('div.pass-top',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Pause', onclick: () => app.pause() }, icon('pause', 20)),
      h('span.pill', pillText)),
    h('div.pass-avatar', { 'aria-hidden': 'true' }, (who.name.trim()[0] || '?').toUpperCase()),
    h('div.pass-text',
      h('p.pass-to', `Pass the ${device} to`),
      h('h1.pass-name', { tabindex: '-1' }, who.name),
      h('div.pass-job', job),
      h('div.pass-extra', extra),
      h('div.pass-go',
        h('button', { type: 'button', class: `btn ${writing ? 'white' : 'primary'}`, style: { minHeight: '68px', fontSize: '24px' }, onclick: go },
          `I’m ${who.name} — let’s go!`))),
  );
}

const HIDE_SUPPORTED = typeof CSS !== 'undefined' && CSS.supports?.('-webkit-text-security', 'disc');
const BASE_CLUES = ['Animal', 'Food', 'Place', 'Thing'];

export function secret(app, params) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode === 'solo') return redirect(app);
  const step = M.currentStep(game);
  if (step.type !== 'write') return redirect(app);
  const s = params;
  if (!s.ready) Object.assign(s, { ready: true, word: '', clue: 'No clue', show: true });

  const players = gamePlayers(app, game);
  const setter = players[step.setter];
  const guesser = step.guesser === null ? null : players[step.guesser];
  const forName = guesser ? guesser.name : 'everyone';
  const prog = M.stepProgress(game);
  const cluesOn = app.settings.clues;
  const err = h('p.form-error', { role: 'alert' });

  const input = h('input', {
    type: !s.show && !HIDE_SUPPORTED ? 'password' : 'text',
    value: s.word, maxlength: E.MAX_LEN, autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters',
    spellcheck: 'false', enterkeyhint: 'done', 'data-key': 'secret-word', 'aria-describedby': 'word-rules',
    placeholder: 'Type a word', 'data-autofocus': '',
    style: !s.show && HIDE_SUPPORTED ? { webkitTextSecurity: 'disc' } : null,
    oninput: (e) => {
      const raw = e.target.value;
      const v = raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, E.MAX_LEN);
      if (v !== raw.toUpperCase()) err.textContent = raw.length > E.MAX_LEN ? '12 letters at most.' : 'Letters only — no spaces, numbers or dots.';
      else err.textContent = '';
      if (v !== raw) e.target.value = v;
      s.word = v;
      refresh();
    },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); lock(); } },
  });

  const lenRule = h('span');
  const slots = h('div.preview-slots', { 'aria-hidden': 'true' });
  const slotNote = h('span.visually-hidden', { 'aria-live': 'polite' });
  function refresh() {
    const n = s.word.length;
    const good = n >= E.MIN_LEN;
    lenRule.className = good ? 'ok' : '';
    lenRule.replaceChildren(good ? icon('check', 18) : h('span.dot'), `${E.MIN_LEN} to ${E.MAX_LEN} letters`);
    slots.replaceChildren(...Array.from({ length: Math.max(n, 0) }, () => h('span')));
    slotNote.textContent = n ? `${n} letters` : '';
  }
  refresh();

  function lock() {
    const v = E.validateWord(s.word);
    if (!v.ok) {
      err.textContent = v.reason === 'empty' ? 'Type a secret word first.' : v.reason === 'short' ? 'Make it at least 3 letters long.' : 'Letters only, up to 12 of them.';
      input.focus();
      return;
    }
    const clue = cluesOn && s.clue !== 'No clue' ? s.clue : null;
    app.lockWord(v.word, clue);
  }

  const clueList = [...new Set([...BASE_CLUES, ...(s.clue && s.clue !== 'No clue' ? [s.clue] : [])]), 'No clue'];

  return h('div.screen.secret',
    h('div.pair',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Pause', onclick: () => app.pause() }, icon('pause', 20)),
      avatar(setter, 44),
      h('span.icon', { 'aria-hidden': 'true', html: '<svg width="34" height="20" viewBox="0 0 34 20" fill="none" stroke="#1D2B53" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h26M22 3l7 7-7 7"/></svg>' }),
      guesser ? avatar(guesser, 44) : h('span.stack', players.filter((p) => p !== setter).slice(0, 4).map((p) => avatar(p, 36))),
      h('span.pill', game.mode === 'boss' ? `Round ${game.round} of ${game.rounds}` : `${prog.index} of ${prog.total}`)),
    h('h1.title', { tabindex: '-1' }, `${setter.name}, write a secret word for ${forName}`),
    h('label', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('span', { style: { fontWeight: 900, fontSize: '15px' } }, 'Secret word'),
      h('span.word-box',
        input,
        h('button.peek-btn', {
          type: 'button', 'aria-pressed': String(!s.show), 'aria-label': s.show ? 'Hide the word' : 'Show the word',
          onclick: (e) => { e.preventDefault(); s.show = !s.show; app.rerender(); },
        }, icon(s.show ? 'eyesClosed' : 'eye', 22), s.show ? 'Hide' : 'Show'))),
    h('div.rules', { id: 'word-rules' }, h('span.ok', icon('check', 18), 'Letters only'), lenRule),
    err,
    h('div.card.flat.preview',
      h('span', { style: { fontWeight: 900, fontSize: '14px' } }, `${guesser ? guesser.name : 'Everyone'} will see`),
      slots, slotNote),
    cluesOn && h('span', { style: { fontFamily: 'var(--display)', fontWeight: 600, fontSize: '20px', marginTop: '4px' } }, `Give ${forName} a clue?`),
    cluesOn && h('div.clue-chips', { role: 'group', 'aria-label': 'Clue' }, clueList.map((c) => h('button.chip', {
      type: 'button', 'aria-pressed': String(s.clue === c), 'data-key': `clue-${c}`,
      onclick: () => { s.clue = c; app.rerender(); },
    }, c))),
    h('button.link-btn', {
      type: 'button', style: { alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: '8px' },
      onclick: () => {
        const pick = surpriseWord();
        s.word = pick.word;
        s.clue = cluesOn ? pick.clue : 'No clue';
        s.show = true;
        app.rerender();
      },
    }, icon('dice', 22), 'Stuck? Let the game pick a word'),
    h('button.btn.primary.grow', { type: 'button', onclick: lock }, icon('lock', 24), 'Lock it in'),
  );
}

function redirect(app) {
  queueMicrotask(() => app.resumeGame());
  return h('div.screen');
}
