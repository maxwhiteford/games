// Core word-guessing rules. Pure functions only: no DOM, no storage.

export const MAX_WRONG = 6;
export const MIN_LEN = 3;
export const MAX_LEN = 12;
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** Check a word typed by a player. Returns { ok, word, reason }. */
export function validateWord(raw) {
  const word = String(raw ?? '').trim().toUpperCase();
  if (!word) return { ok: false, word, reason: 'empty' };
  if (!/^[A-Z]+$/.test(word)) return { ok: false, word, reason: 'letters' };
  if (word.length < MIN_LEN) return { ok: false, word, reason: 'short' };
  if (word.length > MAX_LEN) return { ok: false, word, reason: 'long' };
  return { ok: true, word, reason: null };
}

export function newTurn(word, clue = null) {
  return { word: word.toUpperCase(), clue, guessed: [] };
}

export function isLetter(l) {
  return typeof l === 'string' && /^[A-Z]$/.test(l);
}

export function wrongLetters(turn) {
  return turn.guessed.filter((l) => !turn.word.includes(l));
}

export function wrongCount(turn) {
  return wrongLetters(turn).length;
}

export function livesLeft(turn) {
  return Math.max(0, MAX_WRONG - wrongCount(turn));
}

export function isSolved(turn) {
  return [...turn.word].every((l) => turn.guessed.includes(l));
}

export function isLost(turn) {
  return !isSolved(turn) && livesLeft(turn) === 0;
}

export function isDone(turn) {
  return isSolved(turn) || isLost(turn);
}

/** Stars earned: one per life left when solved, otherwise none. */
export function stars(turn) {
  return isSolved(turn) ? livesLeft(turn) : 0;
}

export function countOf(turn, letter) {
  return [...turn.word].filter((l) => l === letter).length;
}

/** Returns a new turn with the letter guessed. Ignores repeats, non-letters and finished turns. */
export function guess(turn, letter) {
  const l = String(letter ?? '').toUpperCase();
  if (!isLetter(l) || turn.guessed.includes(l) || isDone(turn)) return turn;
  return { ...turn, guessed: [...turn.guessed, l] };
}

/** One entry per letter of the word: { letter, shown }. */
export function slots(turn) {
  return [...turn.word].map((letter) => ({ letter, shown: turn.guessed.includes(letter) }));
}

export function letterState(turn, letter) {
  if (!turn.guessed.includes(letter)) return 'ready';
  return turn.word.includes(letter) ? 'right' : 'wrong';
}
