// The guessing board: picture, word slots and the letter keys.

import { h, icon, avatar, possessive } from '../ui.js';
import { figure } from '../art.js';
import * as E from '../engine.js';
import * as M from '../modes.js';
import { soloStreaks } from '../stats.js';
import { gamePlayers } from './pass.js';

let live = null; // the app, while the game screen is showing (for the physical keyboard)

document.addEventListener('keydown', (e) => {
  if (!live || live.screen?.name !== 'game' || document.querySelector('.dialog-backdrop')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const turn = live.store.current()?.turn;
  if (!turn) return;
  if (/^[a-z]$/i.test(e.key) && !E.isDone(turn)) {
    e.preventDefault();
    guessLetter(live, e.key.toUpperCase());
  } else if (e.key === 'Enter' && E.isDone(turn) && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    seeResult(live);
  } else if (e.key === 'Escape') {
    live.pause();
  }
});

function seeResult(app) {
  app.go(app.store.current().mode === 'solo' ? 'soloResult' : 'result');
}

function guessLetter(app, letter) {
  const { store } = app;
  const cur = store.current();
  const before = cur.turn;
  if (E.isDone(before) || before.guessed.includes(letter)) return;
  const turn = E.guess(before, letter);
  store.saveCurrent({ ...cur, turn });

  const classic = app.settings.picture === 'classic';
  const n = E.countOf(turn, letter);
  const lives = E.livesLeft(turn);
  const w = app.words;
  let msg;
  if (n === 1) msg = `Yes! There’s one ${letter}!`;
  else if (n > 1) msg = `Wow! ${n} ${letter}’s!`;
  else msg = `${w.ouch} No ${letter} in this word.${lives === 1 ? ` Last ${classic ? 'try' : 'balloon'}!` : ''}`;

  if (E.isSolved(turn)) {
    msg = `You found it! ${lives} ${w.livesLeft(lives)}.`;
    app.sound.play('win');
  } else if (E.isLost(turn)) {
    msg = w.lostShort;
    app.sound.play('lose');
  } else {
    app.sound.play(n ? 'right' : classic ? 'wrongClassic' : 'wrongBalloons');
  }

  if (E.isDone(turn)) {
    if (cur.mode === 'solo') {
      store.addLog([{
        t: Date.now(), gameId: cur.id, mode: 'solo', guesser: cur.player, setter: null,
        word: turn.word, clue: turn.clue, wrong: E.wrongCount(turn), stars: E.stars(turn), solved: E.isSolved(turn),
      }]);
    } else {
      app.finishTurn(turn);
    }
  }
  app.go('game', { last: letter, wrong: n === 0, msg });
}

export function game(app, params = {}) {
  const { store } = app;
  const g = store.current();
  if (!g || !g.turn) {
    queueMicrotask(() => app.resumeGame());
    return h('div.screen');
  }
  live = app;
  const solo = g.mode === 'solo';
  const turn = g.turn;
  const w = app.words;
  const lives = E.livesLeft(turn);
  const solved = E.isSolved(turn);
  const lost = E.isLost(turn);
  const done = solved || lost;
  const picture = app.settings.picture;

  let who;
  let chip;
  let box;
  let wordInfo;
  if (solo) {
    who = store.players().find((p) => p.id === g.player) || { name: 'You', color: 0 };
    const streak = soloStreaks(store.log().filter((e) => e.mode === 'solo' && e.guesser === g.player && e.gameId !== g.id)).current;
    chip = [avatar(who, 34, 'thin'), h('span', who.name)];
    box = h('div.round-box', { 'aria-label': `Streak: ${streak} in a row` }, icon('flame', 20), streak);
    wordInfo = `${turn.word.length} letters`;
  } else {
    const step = M.currentStep(g);
    const players = gamePlayers(app, g);
    who = players[step.guesser];
    const setter = players[step.setter];
    chip = [avatar(who, 34, 'thin'), h('span', `${possessive(who.name)} turn`), h('span.extra', `· guessing ${possessive(setter.name)} word`)];
    box = h('div.round-box', { 'aria-label': `Round ${g.round} of ${g.rounds}` }, `Round ${g.round}/${g.rounds}`);
    wordInfo = `${possessive(setter.name)} word · ${turn.word.length} letters`;
  }

  const len = turn.word.length;
  const slots = h('div', {
    class: `slots${len > 9 ? ' long' : len > 7 ? ' mid' : ''}`,
    role: 'img',
    'aria-label': `Word: ${[...turn.word].map((l) => (turn.guessed.includes(l) ? l : 'blank')).join(', ')}`,
  }, [...turn.word].map((l) => {
    const shown = turn.guessed.includes(l);
    return h('span.slot', {
      class: shown && l === params.last ? 'shown' : !shown && lost ? 'revealed shown' : '',
    }, shown || lost ? l : '');
  }));

  const status = h('p.status', { role: 'status', class: params.wrong && !done ? 'bad' : '' },
    params.msg || (turn.guessed.length ? '' : 'Pick a letter!'));

  const keys = E.ALPHABET.map((l) => {
    const state = E.letterState(turn, l);
    return h('button.key', {
      type: 'button', 'data-key': `key-${l}`,
      class: state === 'ready' ? '' : state,
      disabled: state !== 'ready' || done,
      'aria-label': state === 'right' ? `${l}, in the word` : state === 'wrong' ? `${l}, not in the word` : l,
      onclick: () => guessLetter(app, l),
    }, l);
  });

  const board = done
    ? h('div.card.big.done-card',
      h('h2', solved ? (solo ? 'You got it!' : `You got it, ${who.name}!`) : 'So close!'),
      h('button.btn.primary', { type: 'button', 'data-autofocus': '', 'data-key': 'see-result', onclick: () => seeResult(app) }, 'See how you did'))
    : h('div.keyboard', { role: 'group', 'aria-label': 'Letters' }, keys);

  const el = h('div.screen.game',
    h('div.game-top',
      h('button.icon-btn', { type: 'button', 'aria-label': 'Pause', 'data-key': 'pause', onclick: () => app.pause() }, icon('pause', 20)),
      h('div.turn-chip', chip),
      box),
    h('div.game-body',
      h('div.game-side',
        h('div.game-chips',
          turn.clue && h('span.pill.sun', `Clue: ${turn.clue}`),
          h('span.pill', wordInfo)),
        h('div.fig-wrap',
          h('div.fig', { html: figure(picture, lives, { fresh: params.wrong && params.last, cheer: solved, max: E.maxWrong(turn) }) }),
          h('div.lives', { 'aria-hidden': 'true' }, h('b', lives), h('span', w.lives(lives))))),
      h('div.game-board', slots, status, board)),
  );
  if (done && !params.last) queueMicrotask(() => el.querySelector('[data-autofocus]')?.focus());
  return el;
}
