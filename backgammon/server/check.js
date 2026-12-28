// Checks a finished game against the computer before it is rated, by playing
// its log through again with the same rules. The browser only says what
// happened; who won, and how many points, come from the moves.
//
// This stops made-up results. The dice are rolled in the browser, so it can't
// tell lucky rolls from chosen ones: a legal game written by hand still passes.

import * as E from '../js/engine.js';

const MAX_LOG = 5000; // far longer than any real game

const isDie = (d) => Number.isInteger(d) && d >= 1 && d <= 6;

// Makes the rules roll these numbers.
function rolls(...dice) {
  if (!dice.every(isDie)) throw new Error('Not dice');
  return () => (dice.shift() - 0.5) / 6;
}

// `side` is the player's. Returns the finished game, or null if the log isn't
// a game that could have been played to the end.
export function checkGame({ log, cube, side }) {
  if (!Array.isArray(log) || log.length > MAX_LOG) return null;
  const g = E.newGame({ cube });
  try {
    for (let i = 0; i < log.length; i++) {
      if (g.log.length > i) continue; // a turn that couldn't move: the rules added it
      if (g.phase === 'over') return null;
      const e = log[i];
      if (e.type === 'opening') {
        if (e.white === e.black) return null;
        E.rollOpening(g, rolls(e.white, e.black));
      } else if (e.type === 'roll') E.roll(g, rolls(e.dice[0], e.dice[1]));
      else if (e.type === 'move') E.playTurn(g, e.steps);
      else if (e.type === 'double') E.offerDouble(g);
      else if (e.type === 'take') E.takeDouble(g);
      else if (e.type === 'drop') E.dropDouble(g);
      else if (e.type === 'resign' && e.player === side) E.resign(g, side); // the computer never does
      else return null;
    }
  } catch { return null; }
  return g.phase === 'over' ? g : null;
}
