// Runs the minimax engine off the main thread so the UI stays smooth.
import { Chess } from './vendor/chess.js';
import { chooseMove } from './shared/engine.js';

self.onmessage = (e) => {
  const { fen, depth, blunderChance } = e.data;
  const move = chooseMove(Chess, fen, depth, blunderChance);
  self.postMessage({ move });
};
