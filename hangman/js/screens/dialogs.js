// The pause pop-up and the "carry on your game?" pop-up.

import { h, icon, avatar, toggle, possessive, whenText } from '../ui.js';
import { TOPICS, LEVELS } from '../words.js';
import * as M from '../modes.js';
import * as E from '../engine.js';
import { soloStreaks } from '../stats.js';
import { gamePlayers } from './pass.js';
import { ranked } from './results.js';

function soloInfo(app, game) {
  const player = app.store.players().find((p) => p.id === game.player) || { name: 'You', color: 0 };
  const topic = game.topic === 'surprise' ? 'Surprise' : TOPICS.find((t) => t.id === game.topic)?.label;
  const level = LEVELS.find((l) => l.id === game.level)?.label;
  return { player, topic, level };
}

/** Pause: the game behind is blurred so nobody can peek at the word. */
export function pauseDialog(app, close, game) {
  let sub = '';
  const solo = game?.mode === 'solo';
  if (solo) {
    const { player, topic, level } = soloInfo(app, game);
    sub = `${player.name} · ${topic} · ${level}`;
  } else if (game) {
    const step = M.currentStep(game);
    const players = gamePlayers(app, game);
    const who = step.type === 'guess' ? players[step.guesser] : step.type === 'write' ? players[step.setter] : null;
    sub = `${who ? `${possessive(who.name)} turn · ` : ''}Round ${game.round} of ${game.rounds}`;
  }
  const from = app.screen?.name;

  const quit = () => {
    close();
    app.confirm({
      title: 'Quit this game?',
      body: solo
        ? 'This word won’t count. Your stars and streak so far stay safe.'
        : 'Stars from this game won’t count. Everyone’s older scores stay safe.',
      yes: 'Yes, quit', no: 'No, keep playing', iconName: 'exit',
      onYes: () => app.quitGame(),
    });
  };

  const note = h('p.backdrop-note', 'The board is hidden while paused, so nobody can peek at the word.');
  queueMicrotask(() => document.querySelector('.dialog-backdrop')?.append(note));

  return [
    h('div.dialog-head',
      h('span.box', icon('pause', 26)),
      h('div', { style: { display: 'flex', flexDirection: 'column' } },
        h('h2', { id: 'dlg-title' }, 'Paused'),
        sub && h('span', sub))),
    h('button.btn.primary', { type: 'button', 'data-autofocus': '', onclick: close }, icon('play', 22), 'Keep playing'),
    h('button.btn.white', { type: 'button', onclick: () => { close(); app.go('howto', { back: from }); } }, 'How to play'),
    toggle({ label: [icon('sound', 24), 'Sounds'], on: app.settings.sounds, onchange: (v) => app.saveSettings({ sounds: v }) }),
    game && h('button.btn.white.danger-text', { type: 'button', onclick: quit }, icon('exit', 22), 'Quit game'),
  ];
}

/** Shown on start-up when a game was left part-way through. */
export function resumeDialog(app) {
  const { store } = app;
  const game = store.current();
  if (!game) return;
  const solo = game.mode === 'solo';
  if (solo && game.turn && E.isDone(game.turn)) {
    store.saveCurrent(null);
    return;
  }

  let body;
  if (solo) {
    const { player, topic, level } = soloInfo(app, game);
    const streak = soloStreaks(store.log().filter((e) => e.mode === 'solo' && e.guesser === game.player)).current;
    const t = game.turn;
    const progress = !t || !t.guessed.length
      ? 'A new word is waiting for you'
      : `Part-way through a word, ${E.livesLeft(t)} ${app.words.livesLeft(E.livesLeft(t))}`;
    body = h('div.summary.solo-sum',
      avatar(player, 48),
      h('span.txt',
        h('b', `${player.name} · on my own`),
        h('span', `${topic} · ${level}${streak ? ` · streak of ${streak} so far` : ''}`),
        h('span', progress)));
  } else {
    const players = gamePlayers(app, game);
    const step = M.currentStep(game);
    let next = 'Next up: the scores';
    let nextWho = null;
    if (step.type === 'guess') {
      nextWho = players[step.guesser];
      next = game.turn && E.isDone(game.turn)
        ? `${nextWho.name} just finished guessing ${possessive(players[step.setter].name)} word`
        : `Next up: ${nextWho.name}, guessing ${possessive(players[step.setter].name)} word`;
    } else if (step.type === 'write') {
      nextWho = players[step.setter];
      next = step.guesser === null
        ? `Next up: ${nextWho.name}, writing the Boss’s word`
        : `Next up: ${nextWho.name}, writing a word for ${players[step.guesser].name}`;
    }
    body = h('div.summary',
      h('div.summary-top',
        h('span.stack', players.map((p) => avatar(p, 40))),
        h('span', `${game.mode === 'boss' ? 'Word Boss' : 'Word Circle'} · Round ${game.round} of ${game.rounds}`)),
      h('div.summary-scores', ranked(players, game.scores).map((r) => h('span', h('span', r.p.name), h('b', `${r.score} ${r.score === 1 ? 'star' : 'stars'}`)))),
      h('div.next-up', nextWho && avatar(nextWho, 30, 'thin'), next));
  }

  app.dialog((close) => [
    h('div.dialog-head',
      h('span.box.mint', icon('restore', 28)),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
        h('h2', { id: 'dlg-title', style: { fontSize: '30px' } }, 'Carry on your game?'),
        game.savedAt && h('span', `Saved ${whenText(game.savedAt)}`))),
    body,
    h('button.btn.primary', { type: 'button', 'data-autofocus': '', onclick: () => { close(); app.resumeGame(); } }, icon('play', 22), 'Carry on'),
    h('button.btn.white', { type: 'button', onclick: () => { close(); app.quitGame(); } }, 'Start something new'),
    h('p', { style: { textAlign: 'center', fontSize: '13px', lineHeight: 1.4 } }, solo
      ? 'Starting something new skips this word. Your stars and streak stay safe.'
      : 'Starting something new ends this game, and its stars won’t count. Older scores stay safe.'),
  ]);
}
