// A compact alpha-beta minimax chess engine that operates on a chess.js
// instance. Strength is controlled by search `depth` and `blunderChance`.
// Runs in the browser (so AI games need no server round-trips).

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Piece-square tables (from white's perspective). Encourage sensible play.
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20
  ]
};

const MATE = 100000;
const TIME_LIMIT = 3000; // ms

// The search works on chess.js's own board and moves (`_board`, `_moves`,
// `_makeMove`…): its public functions check and describe every move, which is
// many times slower. js/vendor/chess.js is a fixed copy, and
// tests/engine.test.mjs checks these are still there and still agree.
//
// `_board` has 128 places, 16 to a row, with the board in the first 8.

// How good the board is for White, by pieces and where they stand.
function evaluate(game) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = game._board[r * 16 + c];
      if (!piece) continue;
      // The tables are drawn from White's side: turned over for Black.
      if (piece.color === 'w') score += PIECE_VALUE[piece.type] + PST[piece.type][r * 8 + c];
      else score -= PIECE_VALUE[piece.type] + PST[piece.type][(7 - r) * 8 + c];
    }
  }
  return score;
}

// Is there any legal move? Stops at the first.
function canMove(game) {
  const us = game._turn;
  for (const m of game._moves({ legal: false })) {
    game._makeMove(m);
    const legal = !game._isKingAttacked(us);
    game._undoMove();
    if (legal) return true;
  }
  return false;
}

// Captures of big pieces by small ones first: the search then rules out the
// rest sooner.
const promise = (m) => (m.captured ? 10 * PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] : 0);
const byPromise = (moves) => moves.sort((a, b) => promise(b) - promise(a));

// The best score the side to move can reach, looking `depth` moves ahead.
// `search.late()` turns true when time is up; the score is then meaningless.
function best(game, depth, alpha, beta, search) {
  if (search.late()) return 0;
  // A quicker checkmate scores higher.
  const noMoves = () => (game.isCheck() ? -(MATE + depth) : 0);
  if (depth === 0) {
    if (!canMove(game)) return noMoves();
    if (game.isDrawByFiftyMoves() || game.isInsufficientMaterial()) return 0;
    return game._turn === 'w' ? evaluate(game) : -evaluate(game);
  }
  if (game.isInsufficientMaterial()) return 0;
  if (game.isDrawByFiftyMoves() && canMove(game)) return 0;
  const us = game._turn;
  let top = -Infinity;
  for (const m of byPromise(game._moves({ legal: false }))) {
    game._makeMove(m);
    if (game._isKingAttacked(us)) { game._undoMove(); continue; }
    const score = -best(game, depth - 1, -beta, -alpha, search);
    game._undoMove();
    if (search.stopped) return 0;
    if (score > top) top = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return top === -Infinity ? noMoves() : top;
}

// Pick the best move for the side to move. `Chess` is the chess.js class.
// Looks one move ahead, then two, and so on up to `depth`, and plays the best
// found so far if `timeLimit` (ms) runs out.
export function chooseMove(Chess, fen, depth, blunderChance = 0, { timeLimit = TIME_LIMIT, now = () => performance.now() } = {}) {
  const game = new Chess(fen);
  const names = game.moves();
  if (names.length === 0) return null;

  // Occasionally blunder to feel beatable for lower-rated players.
  if (blunderChance > 0 && Math.random() < blunderChance) {
    return names[Math.floor(Math.random() * names.length)];
  }

  // Shuffle for variety among equally-good moves.
  let moves = game._moves().map((move, i) => ({ move, name: names[i], order: Math.random() })).sort((a, b) => a.order - b.order);
  const end = now() + timeLimit;
  let count = 0;
  const search = { stopped: false, late() { if (!this.stopped && ++count % 256 === 0 && now() > end) this.stopped = true; return this.stopped; } };

  for (let ahead = 1; ahead <= depth; ahead++) {
    let top = null, alpha = -Infinity;
    for (const m of moves) {
      game._makeMove(m.move);
      const score = -best(game, ahead - 1, -Infinity, -alpha, search);
      game._undoMove();
      if (search.stopped) break;
      if (score > alpha) { alpha = score; top = m; }
    }
    if (search.stopped) break;
    // Start the next, longer look with the best so far.
    moves = [top, ...moves.filter((m) => m !== top)];
    if (Math.abs(alpha) >= MATE) break; // checkmate either way: looking further changes nothing
  }
  return moves[0].name;
}
