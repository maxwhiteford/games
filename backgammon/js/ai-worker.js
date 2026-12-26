// Runs the computer player off the main thread, so the board stays smooth
// while it looks ahead.
import { chooseTurn, strengthFromRating, BEST } from './ai.js';

self.onmessage = (e) => {
  const { id, pos, player, dice, rating, best } = e.data;
  const strength = best ? BEST : strengthFromRating(rating);
  const turn = chooseTurn(pos, player, dice, strength);
  self.postMessage({ id, steps: turn ? turn.steps : [] });
};
