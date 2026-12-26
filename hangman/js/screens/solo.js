// Playing on your own: choose who, a topic and how tricky; then the result.

import { h, header, icon, avatar, toggle, tiles, topicIcon, plural, confetti } from '../ui.js';
import { TOPICS, LEVELS, pickWord } from '../words.js';
import { newId } from '../store.js';
import * as E from '../engine.js';
import { soloStreaks } from '../stats.js';
import { currentUser } from '../../../account/household.js';

const TOPIC_CHOICES = [...TOPICS, { id: 'surprise', label: 'Surprise me' }];

export function soloSetup(app, params) {
  const { store } = app;
  const recent = store.recentPlayers();
  // Whoever is playing on this device, even before their first word here
  // (unless they still have a made-up name, like "Player 1").
  const me = currentUser().name.trim().replace(/\s+/g, ' ').slice(0, 16);
  if (me && !/^Player \d+$/.test(me) && !recent.some((p) => p.name.toLowerCase() === me.toLowerCase())) recent.unshift({ id: 'me', name: me, color: recent.length % 6 });
  const s = params;
  if (!s.ready) {
    Object.assign(s, {
      ready: true,
      who: recent[0]?.id || 'new',
      name: '',
      topic: 'surprise',
      level: 'medium',
      clue: app.settings.clues,
    });
  }
  const picked = recent.find((p) => p.id === s.who);
  const err = h('p.form-error', { role: 'alert' });

  const who = [...recent.slice(0, 8), { id: 'new', name: 'New', color: 0 }].map((p) => {
    const isNew = p.id === 'new';
    return h('button.who', {
      type: 'button', 'aria-pressed': String(s.who === p.id), 'data-key': `who-${p.id}`,
      'aria-label': isNew ? 'Someone new' : p.name,
      onclick: () => { s.who = p.id; app.rerender(); },
    },
    isNew ? h('span.avatar.new', { 'aria-hidden': 'true', style: { width: '42px', height: '42px', fontSize: '22px' } }, '+') : avatar(p, 42),
    h('span.who-name', p.name));
  });

  const nameInput = s.who === 'new' && h('div.name-field',
    h('label',
      h('span.label', 'Your name'),
      h('input', {
        type: 'text', value: s.name, maxlength: 16, autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false',
        placeholder: 'Type your name', 'data-key': 'solo-name', enterkeyhint: 'go',
        oninput: (e) => { s.name = e.target.value; },
        onkeydown: (e) => { if (e.key === 'Enter') go(); },
      })));

  function go() {
    let player = picked;
    if (s.who === 'me') player = store.playerByName(me);
    if (s.who === 'new') {
      const name = s.name.trim();
      if (!name) {
        err.textContent = 'Type your name first.';
        return;
      }
      player = store.playerByName(name);
    }
    store.touchPlayers([player.id]);
    startSoloWord(app, { player: player.id, topic: s.topic, level: s.level, clue: s.clue });
  }

  return h('div.screen.setup',
    header('Play on my own', () => app.go('home')),
    h('h2.section-title', 'Who’s playing?'),
    h('div.who-row', who),
    nameInput,
    h('h2.section-title', 'Pick a topic'),
    h('div.topic-grid', TOPIC_CHOICES.map((t) => h('button.choice.topic', {
      type: 'button', 'aria-pressed': String(s.topic === t.id), 'data-key': `topic-${t.id}`,
      onclick: () => { s.topic = t.id; app.rerender(); },
    }, topicIcon(t.id), t.label))),
    h('h2.section-title', 'How tricky?'),
    h('div.level-grid', LEVELS.map((l) => h('button.choice.mint.level', {
      type: 'button', 'aria-pressed': String(s.level === l.id), 'data-key': `level-${l.id}`,
      onclick: () => { s.level = l.id; app.rerender(); },
    }, h('b', l.label), h('span', l.sub)))),
    toggle({ label: 'Show a clue', sub: 'Tells you the topic while you guess', on: s.clue, onchange: (v) => { s.clue = v; } }),
    err,
    h('button.btn.primary.grow', { type: 'button', onclick: go }, picked ? `Let’s go, ${picked.name}!` : 'Let’s go!'),
  );
}
soloSetup.back = () => 'home';

/** Pick a fresh word and start (or continue) a solo game. */
export function startSoloWord(app, { player, topic, level, clue }) {
  const { store } = app;
  const recentWords = store.log().filter((e) => e.mode === 'solo' && e.guesser === player).slice(-80).map((e) => e.word);
  const pick = pickWord(topic, level, recentWords);
  const label = TOPICS.find((t) => t.id === pick.topic);
  store.saveCurrent({
    id: newId(), mode: 'solo', player, topic, level, clue, wordTopic: pick.topic,
    turn: E.newTurn(pick.word, clue ? label.clue : null, app.maxWrong),
  });
  app.go('game');
}

const STICKERS = [
  { at: 1, bg: 'var(--sun)', draw: () => icon('star', 24) },
  { at: 5, bg: 'var(--mint)', draw: () => topicIcon('animals', 24) },
  { at: 10, bg: 'var(--blue)', draw: () => topicIcon('space', 24) },
  { at: 25, bg: 'var(--orange)', draw: () => icon('flame', 24) },
  { at: 50, bg: 'var(--pink)', draw: () => icon('trophy', 24) },
];

export function soloResult(app) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode !== 'solo' || !game.turn) return home(app);
  const turn = game.turn;
  const player = store.players().find((p) => p.id === game.player);
  const mine = store.log().filter((e) => e.mode === 'solo' && e.guesser === game.player);
  const { current, best } = soloStreaks(mine);
  const solvedCount = mine.filter((e) => e.solved).length;
  const won = E.isSolved(turn);
  const starsWon = E.stars(turn);
  const topic = TOPICS.find((t) => t.id === game.wordTopic);
  const level = LEVELS.find((l) => l.id === game.level);

  let title = 'So close!';
  if (won) title = starsWon === 6 ? 'Perfect!' : starsWon >= 4 ? 'Brilliant!' : starsWon >= 2 ? 'Nice one!' : 'Phew, just in time!';

  let streakTitle;
  let streakSub;
  if (!won) {
    streakTitle = 'Streak back to 0';
    streakSub = best > 0 ? `Your best is ${best} in a row. You can beat it!` : 'Solve the next word to start a streak!';
  } else if (current === 1) {
    streakTitle = '1 in a row!';
    streakSub = best > 1 ? `Your best is ${best}. Keep going!` : 'Solve another to start a streak!';
  } else {
    streakTitle = `${current} in a row!`;
    streakSub = current >= best ? 'Your best streak ever!' : `${best - current + 1} more to beat your best streak`;
  }

  const next = () => startSoloWord(app, { player: game.player, topic: game.topic, level: game.level, clue: game.clue });
  const toHome = () => { store.saveCurrent(null); app.go('home'); };

  return h('div.screen.result',
    won && confetti(),
    h('span.pill', `${topic?.label || 'Words'} · ${level?.label || ''}`),
    h('h1', { tabindex: '-1', style: { fontSize: '44px', marginTop: '6px' } }, title),
    !won && h('p', app.words.lost, ' The word was:'),
    h('div', { class: `tiles${turn.word.length > 8 ? ' long' : ''}`, role: 'img', 'aria-label': `The word was ${turn.word}` },
      [...turn.word].map((l, i) => h('span.tile', {
        class: won || turn.guessed.includes(l) ? '' : 'missed', style: { animationDelay: `${i * 0.05}s` },
      }, l))),
    !won && h('div.legend', h('span', h('i'), 'You found'), h('span', h('i.missed'), 'Still hiding')),
    h('div.card.big.streak-card', { style: { marginTop: '6px' } },
      h('span.streak-num', won ? current : 0),
      h('div', h('b', streakTitle), h('span', streakSub))),
    h('div.mini-stats',
      h('div.mini-stat', h('b', `+${starsWon}`), h('span', starsWon === 1 ? 'star' : 'stars')),
      h('div.mini-stat', h('b', solvedCount), h('span', 'words solved')),
      h('div.mini-stat', h('b', best), h('span', 'best streak'))),
    h('div.card.flat.stickers',
      h('h2', 'Stickers you’ve won'),
      h('div.sticker-row', STICKERS.map((st) => (solvedCount >= st.at
        ? h('span.sticker', { style: { background: st.bg }, title: `Solved ${plural(st.at, 'word', 'words')}`, role: 'img', 'aria-label': `Sticker for solving ${plural(st.at, 'word', 'words')}` }, st.draw())
        : h('span.sticker.locked', { title: `Solve ${plural(st.at, 'word', 'words')} to win this`, role: 'img', 'aria-label': `Locked: solve ${plural(st.at, 'word', 'words')}` }, '?'))))),
    h('span.small-note', icon('phone', 16), player ? `Saved for ${player.name} on this device only` : 'Saved on this device only'),
    h('button.btn.primary.next', { type: 'button', onclick: next, 'data-autofocus': '' }, 'Next word'),
    h('button.btn.white', { type: 'button', onclick: toHome }, 'Back to home'),
  );
}
soloResult.back = (app) => { app.store.saveCurrent(null); return 'home'; };

function home(app) {
  queueMicrotask(() => app.go('home'));
  return h('div.screen');
}
