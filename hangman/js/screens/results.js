// After a guess, after a round and at the end of a pass-and-play game.

import { h, icon, avatar, stars, possessive, listNames, plural, confetti, TROPHY } from '../ui.js';
import { figure } from '../art.js';
import * as E from '../engine.js';
import * as M from '../modes.js';
import { gamePlayers } from './pass.js';

/** Players with their scores, best first. Equal scores share a place. */
export function ranked(players, scores) {
  const list = players.map((p) => ({ p, score: scores[p.id] || 0 })).sort((a, b) => b.score - a.score);
  list.forEach((r, i) => { r.rank = i > 0 && r.score === list[i - 1].score ? list[i - 1].rank : i + 1; });
  return list;
}

function redirect(app) {
  queueMicrotask(() => app.resumeGame());
  return h('div.screen');
}

function showScores(app, game) {
  const rows = ranked(gamePlayers(app, game), game.scores);
  app.dialog((close) => [
    h('h2.dialog-title', { id: 'dlg-title' }, 'Scores so far'),
    h('div.lb-list', rows.map((r) => h('div.score-row', { class: r.rank === 1 ? 'top' : '' },
      h('span.rank', r.rank), avatar(r.p, 40), h('span.who-big', r.p.name),
      h('span.score-num', r.score, icon('star', 26))))),
    h('button.btn.primary', { type: 'button', onclick: close }, 'Back'),
  ]);
}

export function result(app) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode === 'solo') return redirect(app);
  const step = M.currentStep(game);
  if (step.type !== 'guess' || !game.turn || !E.isDone(game.turn)) return redirect(app);

  const players = gamePlayers(app, game);
  const guesser = players[step.guesser];
  const setter = players[step.setter];
  const turn = game.turn;
  const won = E.isSolved(turn);
  const got = E.stars(turn);
  const lives = E.livesLeft(turn);
  const found = [...turn.word].filter((l) => turn.guessed.includes(l)).length;
  const w = app.words;
  const nextStep = game.steps[game.stepIndex + 1];
  const nextIsGuess = nextStep?.type === 'guess';

  return h('div.screen.result',
    won && confetti(),
    h('span.pill', `Round ${game.round} · ${guesser.name} guessed ${possessive(setter.name)} word`),
    h('h1', { tabindex: '-1', style: { marginTop: '6px' } }, won ? `You got it, ${guesser.name}!` : `So close, ${guesser.name}!`),
    !won && h('p', `${w.lost} The word was:`),
    h('div', { class: `tiles${turn.word.length > 8 ? ' long' : ''}`, role: 'img', 'aria-label': `The word was ${turn.word}` },
      [...turn.word].map((l, i) => h('span.tile', { class: won || turn.guessed.includes(l) ? '' : 'missed', style: { animationDelay: `${i * 0.05}s` } }, l))),
    !won && h('div.legend', h('span', h('i'), 'You found'), h('span', h('i.missed'), 'Still hiding')),
    h('div.fig-small', { html: figure(app.settings.picture, lives, { cheer: won, max: E.maxWrong(turn) }) }),
    won
      ? h('div.card.big.stars-card', h('b', `+${plural(got, 'star', 'stars')}`), stars(got, 6, 34), h('span', w.starsLine))
      : h('div.card.big.comfort-card', icon('starEmpty', 44),
        h('span', found
          ? `No stars this time — but you found ${found} of the ${turn.word.length} letters. You’ll get the next one!`
          : 'No stars this time. You’ll get the next one!')),
    h('button.btn.primary.next', { type: 'button', 'data-autofocus': '', onclick: () => app.nextStep() },
      nextIsGuess ? [`Next up: ${players[nextStep.guesser].name}`, icon('next', 22)] : 'See the scores'),
    nextIsGuess && h('button.link-btn', { type: 'button', onclick: () => showScores(app, game) }, 'See the scores'),
  );
}

export function scoreboard(app) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode === 'solo' || M.currentStep(game).type !== 'scores') return redirect(app);
  const players = gamePlayers(app, game);
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  const rows = ranked(players, game.scores);
  const last = game.round >= game.rounds;
  const missLabel = app.settings.picture === 'classic' ? 'Not found' : 'Popped';
  const boss = game.mode === 'boss';
  const bossName = boss ? players[M.bossFor(game.round, players.length)].name : '';

  return h('div.screen.scores',
    h('span.pill', { style: { alignSelf: 'flex-start' } }, `After round ${game.round} of ${game.rounds}`),
    h('h1', { class: 'title', tabindex: '-1', style: { fontSize: '40px' } }, last ? 'Final scores' : 'Scores so far'),
    rows.map((r) => h('div.score-row', { class: r.rank === 1 && r.score > 0 ? 'top' : '' },
      h('span.rank', r.rank), avatar(r.p, 46), h('span.who-big', r.p.name),
      h('span.score-num', r.score, icon('star', 28)))),
    game.roundResults.length > 0 && h('div.card.flat.words-card',
      h('h2', boss ? `${possessive(bossName)} word as Boss` : 'This round’s words'),
      game.roundResults.map((x) => h('div.word-line',
        h('span.from', boss ? byId[x.guesser]?.name : `${byId[x.setter]?.name} → ${byId[x.guesser]?.name}`),
        h('span.w', x.word),
        h('span.result-pill', { class: x.solved ? '' : 'miss' }, x.solved ? `+${x.stars}` : missLabel)))),
    h('button.btn.primary.grow', { type: 'button', 'data-autofocus': '', onclick: () => app.nextStep() },
      last ? 'See who won' : `Start round ${game.round + 1}`),
    !last && h('button.btn.white', { type: 'button', onclick: () => app.endGameNow() }, 'Finish the game now'),
  );
}

export function champion(app) {
  const { store } = app;
  const game = store.current();
  if (!game || game.mode === 'solo' || !game.finished) {
    queueMicrotask(() => app.go('home'));
    return h('div.screen');
  }
  const players = gamePlayers(app, game);
  const rows = ranked(players, game.scores);
  const winIds = M.winners(game.scores);
  const winners = rows.filter((r) => winIds.includes(r.p.id));
  const top = winners[0]?.score || 0;
  let title;
  let sub;
  if (winners.length === players.length) {
    title = 'It’s a tie!';
    sub = top ? `Everyone got ${plural(top, 'star', 'stars')}` : 'Nobody got any stars this time';
  } else if (winners.length === 1) {
    const words = store.log().filter((e) => e.gameId === game.id && e.guesser === winners[0].p.id).length;
    title = `${winners[0].p.name} wins!`;
    sub = `${plural(top, 'star', 'stars')} from ${plural(words, 'word', 'words')}`;
  } else {
    title = `${listNames(winners.map((r) => r.p.name))} win!`;
    sub = `${plural(top, 'star', 'stars')} each`;
  }

  const podium = rows.slice(0, 3);
  const order = podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium.length === 2 ? [podium[1], podium[0]] : podium;
  const heights = { 1: 124, 2: 88, 3: 64 };

  const toHome = () => { store.saveCurrent(null); app.go('home'); };

  return h('div.screen.champion',
    confetti(),
    h('span.pill.lined', `Game over · ${plural(game.round, 'round', 'rounds')}`),
    h('div.trophy', { html: TROPHY }),
    h('h1', { tabindex: '-1' }, title),
    h('p.sub', sub),
    h('div.podium', { role: 'list', 'aria-label': 'Final places' }, order.map((r) => h('div.podium-spot', { role: 'listitem' },
      avatar(r.p, r.rank === 1 ? 66 : 54),
      h('span.nm', `${r.p.name} · ${r.score}`),
      h('div.podium-block', { style: { height: `${heights[r.rank] || 56}px`, fontSize: r.rank === 1 ? '40px' : '30px' }, 'aria-label': `Place ${r.rank}` }, r.rank)))),
    rows.length > 3 && h('div.others', rows.slice(3).map((r) => h('div.word-line',
      h('span.rank', { style: { width: '28px', height: '28px', fontSize: '15px' } }, r.rank), h('span.w', { style: { letterSpacing: 0 } }, r.p.name),
      h('span.score-num', { style: { fontSize: '20px' } }, r.score, icon('star', 20))))),
    h('button.btn.grape.grow', { type: 'button', 'data-autofocus': '', onclick: () => app.playAgain() }, 'Play again'),
    h('button.btn.white', { type: 'button', style: { marginTop: '10px' }, onclick: toHome }, 'Back to home'),
  );
}
champion.back = (app) => { app.store.saveCurrent(null); return 'home'; };
