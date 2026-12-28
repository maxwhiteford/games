// Checks a finished game against the computer before it is rated, by playing
// its moves through again. The browser only says what happened; the result
// comes from the moves.
//
// This stops made-up results. It can't tell who chose the moves, so a legal
// game someone wrote by hand still passes.

import { Chess } from '../js/vendor/chess.js';

const MAX_PGN = 40000; // far longer than any real game

// `side` is the player's colour. Returns the result ('1-0', '0-1' or
// '1/2-1/2') and the number of moves by either side, or null if the game
// isn't one that could have been played, or didn't end that way.
export function checkGame({ pgn, side, result }) {
  if (typeof pgn !== 'string' || pgn.length > MAX_PGN || (side !== 'w' && side !== 'b')) return null;
  const chess = new Chess();
  let moves;
  try {
    chess.loadPgn(pgn);
    moves = chess.history();
  } catch { return null; }
  // Games start from the usual position, and nobody can pass.
  if (Object.keys(chess.getHeaders()).some((k) => /^(fen|setup)$/i.test(k)) || moves.includes('--')) return null;
  const ply = moves.length;
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', ply };
  if (chess.isGameOver()) return { result: '1/2-1/2', ply };
  // Not over on the board: the player resigned. The computer never does.
  const lost = side === 'w' ? '0-1' : '1-0';
  return result === lost ? { result: lost, ply } : null;
}
