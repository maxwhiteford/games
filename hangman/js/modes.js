// Turn order for pass-and-play games. Pure functions only.
//
// A game holds players by position (0..n-1) in `game.players` (player ids).
// Each round is a list of steps:
//   { type: 'write', setter, guesser }   guesser is null in Word Boss (everyone guesses)
//   { type: 'guess', guesser, setter }
//   { type: 'scores' }
// After the last round comes { type: 'final' }.

import { newTurn, stars } from './engine.js';

export const MODES = ['circle', 'boss'];

export function defaultRounds(mode, n) {
  return mode === 'boss' ? n : 3;
}

/** Word Circle: who you write for moves along one place each round (never yourself). */
export function circleOffset(round, n) {
  if (n < 2) return 0;
  return ((round - 1) % (n - 1)) + 1;
}

export function bossFor(round, n) {
  return (round - 1) % n;
}

export function roundSteps(mode, round, n) {
  const steps = [];
  if (mode === 'boss') {
    const boss = bossFor(round, n);
    steps.push({ type: 'write', setter: boss, guesser: null });
    for (let i = 1; i < n; i++) steps.push({ type: 'guess', guesser: (boss + i) % n, setter: boss });
  } else {
    const k = circleOffset(round, n);
    for (let s = 0; s < n; s++) steps.push({ type: 'write', setter: s, guesser: (s + k) % n });
    for (let g = 0; g < n; g++) steps.push({ type: 'guess', guesser: g, setter: (g - k + n) % n });
  }
  steps.push({ type: 'scores' });
  return steps;
}

export function wordKey(setter, guesser) {
  return `${setter}>${guesser === null ? '*' : guesser}`;
}

export function createGame({ id, mode, players, rounds, now }) {
  const n = players.length;
  const scores = {};
  for (const p of players) scores[p] = 0;
  return {
    id, mode, players: [...players],
    rounds: rounds ?? defaultRounds(mode, n),
    round: 1, stepIndex: 0,
    steps: roundSteps(mode, 1, n),
    words: {}, turn: null, scores,
    roundResults: [],
    startedAt: now, savedAt: now, finished: false,
  };
}

export function currentStep(game) {
  if (game.finished) return { type: 'final' };
  return game.steps[game.stepIndex];
}

/** Move to the next step; rolls into the next round or finishes the game. */
export function advance(game) {
  if (game.finished) return game;
  const next = game.stepIndex + 1;
  if (next < game.steps.length) return { ...game, stepIndex: next, turn: null };
  if (game.round < game.rounds) {
    const round = game.round + 1;
    return { ...game, round, stepIndex: 0, steps: roundSteps(game.mode, round, game.players.length), words: {}, turn: null, roundResults: [] };
  }
  return { ...game, finished: true, turn: null };
}

export function recordWord(game, setter, guesser, word, clue) {
  return { ...game, words: { ...game.words, [wordKey(setter, guesser)]: { word, clue } } };
}

/** The word a guess step plays: in Word Boss everyone shares the boss's word. */
export function wordFor(game, step) {
  const key = game.mode === 'boss' ? wordKey(step.setter, null) : wordKey(step.setter, step.guesser);
  return game.words[key] || null;
}

export function startTurn(game, step, maxWrong) {
  const w = wordFor(game, step);
  return { ...game, turn: newTurn(w.word, w.clue, maxWrong) };
}

/** Add a finished turn's stars to the guesser and remember it for the scoreboard. */
export function scoreTurn(game, step, turn) {
  const id = game.players[step.guesser];
  const s = stars(turn);
  return {
    ...game,
    turn,
    scores: { ...game.scores, [id]: (game.scores[id] || 0) + s },
    roundResults: [...game.roundResults, { setter: game.players[step.setter], guesser: id, word: turn.word, stars: s, solved: s > 0 }],
  };
}

/** Everyone with the top score (ties share the win). */
export function winners(scores) {
  const ids = Object.keys(scores);
  if (!ids.length) return [];
  const top = Math.max(...ids.map((id) => scores[id]));
  return ids.filter((id) => scores[id] === top);
}

/** How many guesses and words in this round, for "Guess 2 of 3" labels. */
export function stepProgress(game) {
  const step = currentStep(game);
  const same = game.steps.filter((s) => s.type === step.type);
  return { index: same.indexOf(step) + 1, total: same.length };
}
