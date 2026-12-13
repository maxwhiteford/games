import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as M from '../js/modes.js';
import * as S from '../js/stats.js';
import { TOPICS, LEVELS, wordsFor, allWords, pickWord, surpriseWord } from '../js/words.js';
import { createStore, memoryStorage } from '../js/store.js';

const play = (turn, letters) => [...letters].reduce((t, l) => E.guess(t, l), turn);

test('validateWord accepts 3–12 letters only', () => {
  assert.deepEqual(E.validateWord(' penguin '), { ok: true, word: 'PENGUIN', reason: null });
  assert.equal(E.validateWord('').reason, 'empty');
  assert.equal(E.validateWord('ab').reason, 'short');
  assert.equal(E.validateWord('abcdefghijklm').reason, 'long');
  assert.equal(E.validateWord('ice cream').reason, 'letters');
  assert.equal(E.validateWord('café').reason, 'letters');
});

test('guessing reveals letters, counts lives and stars', () => {
  let t = E.newTurn('penguin', 'Animal');
  t = play(t, 'ENAS');
  assert.equal(E.wrongCount(t), 2);
  assert.equal(E.livesLeft(t), 4);
  assert.deepEqual(E.slots(t).map((s) => (s.shown ? s.letter : '_')).join(''), '_EN___N');
  assert.equal(E.countOf(t, 'N'), 2);
  assert.equal(E.letterState(t, 'N'), 'right');
  assert.equal(E.letterState(t, 'A'), 'wrong');
  assert.equal(E.letterState(t, 'Z'), 'ready');
  t = play(t, 'PGUI');
  assert.ok(E.isSolved(t));
  assert.equal(E.stars(t), 4);
});

test('repeats, non-letters and finished turns are ignored', () => {
  let t = play(E.newTurn('CAT'), 'AA1?');
  assert.deepEqual(t.guessed, ['A']);
  t = play(E.newTurn('CAT'), 'BDEFGH');
  assert.ok(E.isLost(t));
  assert.equal(E.stars(t), 0);
  assert.equal(E.guess(t, 'C'), t);
});

test('Word Circle: everyone writes once and guesses once, never their own word', () => {
  for (const n of [2, 3, 4, 6]) {
    for (let r = 1; r <= 7; r++) {
      const steps = M.roundSteps('circle', r, n);
      const writes = steps.filter((s) => s.type === 'write');
      const guesses = steps.filter((s) => s.type === 'guess');
      assert.equal(writes.length, n);
      assert.equal(guesses.length, n);
      assert.equal(steps.at(-1).type, 'scores');
      for (const g of guesses) {
        assert.notEqual(g.setter, g.guesser);
        assert.ok(writes.some((w) => w.setter === g.setter && w.guesser === g.guesser));
      }
      assert.ok(writes.every((w, i) => i === 0 || steps.indexOf(w) < steps.indexOf(guesses[0])));
    }
  }
});

test('Word Circle: with 3+ players your writer changes each round', () => {
  const setterOf = (r) => M.roundSteps('circle', r, 3).find((s) => s.type === 'guess' && s.guesser === 0).setter;
  assert.notEqual(setterOf(1), setterOf(2));
  assert.equal(setterOf(1), setterOf(3));
});

test('Word Boss: boss moves along, everyone else guesses the same word', () => {
  const n = 3;
  assert.equal(M.defaultRounds('boss', n), 3);
  const bosses = [1, 2, 3].map((r) => M.roundSteps('boss', r, n)[0].setter);
  assert.deepEqual(bosses, [0, 1, 2]);
  const steps = M.roundSteps('boss', 2, n);
  assert.deepEqual(steps.filter((s) => s.type === 'guess').map((s) => s.guesser), [2, 0]);
});

test('a full game: scoring, rounds, winners and the boss scoring nothing', () => {
  let g = M.createGame({ id: 'g', mode: 'boss', players: ['a', 'b', 'c'], now: 1 });
  let guard = 0;
  while (!g.finished && guard++ < 100) {
    const step = M.currentStep(g);
    if (step.type === 'write') g = M.recordWord(g, step.setter, step.guesser, 'DOG', 'Animal');
    if (step.type === 'guess') {
      g = M.startTurn(g, step);
      const solve = g.players[step.guesser] === 'a';
      g = M.scoreTurn(g, step, play(g.turn, solve ? 'DOG' : 'XYZQVW'));
    }
    g = M.advance(g);
  }
  assert.ok(g.finished);
  assert.equal(g.round, 3);
  // 'a' guesses in the two rounds they are not boss, solving each with 6 lives.
  assert.deepEqual(g.scores, { a: 12, b: 0, c: 0 });
  assert.deepEqual(M.winners(g.scores), ['a']);
  assert.deepEqual(M.winners({ a: 3, b: 3 }), ['a', 'b']);
});

test('word lists: letters only, right lengths, enough words for every choice', () => {
  const all = allWords();
  assert.equal(new Set(all).size, all.length, 'no duplicates');
  for (const w of all) assert.ok(E.validateWord(w).ok, w);
  for (const t of TOPICS) for (const l of LEVELS) assert.ok(wordsFor(t.id, l.id).length >= 10, `${t.id}/${l.id}`);
  const { word, topic } = pickWord('surprise', 'easy', [], () => 0);
  assert.equal(topic, 'animals');
  assert.ok(word.length <= 5);
  assert.ok(surpriseWord(() => 0.5).clue);
});

test('pickWord avoids recent words when it can', () => {
  const easy = wordsFor('space', 'easy');
  const recent = easy.slice(0, -1);
  assert.equal(pickWord('space', 'easy', recent, () => 0).word, easy.at(-1));
});

test('stats: streaks, leaderboard and player history', () => {
  const now = 100 * S.WEEK_MS;
  const players = [{ id: 'a', name: 'Ava' }, { id: 'm', name: 'Max' }];
  const e = (t, guesser, mode, solved, stars, word = 'CAT') => ({ t, gameId: 'x', mode, guesser, setter: null, word, wrong: 6 - stars, stars, solved });
  const log = [
    e(now - 2 * S.WEEK_MS, 'm', 'solo', true, 5),
    e(now - 2 * S.WEEK_MS + 1, 'm', 'solo', true, 4),
    e(now - 2 * S.WEEK_MS + 2, 'm', 'solo', true, 3),
    e(now - 10, 'm', 'solo', false, 0),
    e(now - 9, 'm', 'solo', true, 2),
    e(now - 8, 'a', 'circle', true, 4),
    e(now - 7, 'm', 'circle', true, 6),
    e(now - 6, 'a', 'circle', true, 5),
  ];
  const games = [{ id: 'x', t: now - 5, mode: 'circle', players: ['a', 'm'], scores: { a: 9, m: 6 }, winners: ['a'] }];
  assert.deepEqual(S.soloStreaks(log.filter((x) => x.guesser === 'm' && x.mode === 'solo')), { current: 1, best: 3 });

  const friends = S.leaderboard({ log, games, players, tab: 'friends', period: 'all', now });
  assert.deepEqual(friends.map((r) => [r.id, r.stars, r.wins]), [['a', 9, 1], ['m', 6, 0]]);
  const soloAll = S.leaderboard({ log, games, players, tab: 'solo', period: 'all', now });
  assert.deepEqual(soloAll.map((r) => [r.id, r.best]), [['m', 3]]);
  const soloWeek = S.leaderboard({ log, games, players, tab: 'solo', period: 'week', now });
  assert.deepEqual(soloWeek.map((r) => [r.id, r.best]), [['m', 1]]);

  const sum = S.playerSummary({ log, games, id: 'm' });
  assert.equal(sum.totalStars, 20);
  assert.equal(sum.wordsSolved, 5);
  assert.equal(sum.wordsTried, 6);
  assert.equal(sum.gamesPlayed, 1);
  assert.equal(sum.gamesWon, 0);
  assert.equal(sum.bestSoloStreak, 3);
  assert.equal(sum.lastTen.length, 6);
  assert.equal(sum.recent[0].stars, 6);
  assert.equal(S.rankOf({ log, games, players, now }, 'm'), 2);
});

test('store: players are matched by name, scores reset, names forgotten', () => {
  const st = createStore(memoryStorage(), () => 1);
  const max = st.playerByName('  Max ');
  assert.equal(st.playerByName('max').id, max.id);
  const sam = st.playerByName('Sam');
  assert.notEqual(max.color, sam.color);
  st.addLog([{ t: 1, guesser: max.id }]);
  st.addGame({ id: 'g', winners: [] });
  st.saveSettings({ ...st.settings(), picture: 'classic' });
  st.resetScores();
  assert.equal(st.log().length, 0);
  assert.equal(st.players().length, 2);
  assert.equal(st.settings().picture, 'classic');
  st.forgetPlayers();
  assert.equal(st.players().length, 0);
  assert.equal(st.settings().picture, 'classic');
});

test('building the gallows too: 10 tries, stars still at most 6', () => {
  const start = E.newTurn('CAT', null, E.BUILD_WRONG);
  assert.equal(E.livesLeft(start), 10);
  // 4 wrong guesses only build the gallows: still a perfect 6 stars.
  assert.equal(E.stars(play(start, 'BDEF' + 'CAT')), 6);
  // The 5th wrong guess draws his head: 5 stars.
  assert.equal(E.stars(play(start, 'BDEFG' + 'CAT')), 5);
  // A clean solve is still capped at 6.
  assert.equal(E.stars(play(start, 'CAT')), 6);
  // 10 wrong guesses lose the word.
  const lost = play(start, 'BDEFGHIJKL');
  assert.ok(E.isLost(lost));
  assert.equal(E.stars(lost), 0);
  // Words saved before this setting existed still get 6 tries.
  assert.equal(E.livesLeft({ word: 'CAT', clue: null, guessed: [] }), 6);
});

test('a multiplayer turn starts with the tries it was given', () => {
  let g = M.createGame({ id: 'g', mode: 'boss', players: ['a', 'b'], now: 0 });
  g = M.advance(M.recordWord(g, 0, null, 'MOON', null));
  g = M.startTurn(g, M.currentStep(g), E.BUILD_WRONG);
  assert.equal(E.livesLeft(g.turn), 10);
});

test('the classic picture builds the gallows first, then the body', async () => {
  const { hangman, figure, GALLOWS_PIECES } = await import('../js/art.js');
  assert.equal(GALLOWS_PIECES, 4);
  assert.match(hangman(0, { build: true }), /0 of 4 pieces up/);
  assert.match(hangman(4, { build: true }), /0 of 6 parts drawn/);
  assert.match(hangman(10, { build: true }), /6 of 6 parts drawn/);
  assert.match(figure('classic', 7, { max: 10 }), /3 of 4 pieces up/);
  assert.match(figure('classic', 4, { max: 6 }), /2 of 6 parts drawn/);
});
