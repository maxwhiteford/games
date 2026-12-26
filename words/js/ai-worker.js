// Runs the computer player off the main thread. Loads the word list once
// and builds the letter tree for the level it is asked to play.
import { parseWords } from './engine.js';
import { buildTrie, choose, vocabulary } from './ai.js';

let words = null;
const tries = {};

async function trieFor(level) {
  if (!words) words = parseWords(await (await fetch(new URL('../words.txt', import.meta.url))).text());
  if (!tries[level]) tries[level] = buildTrie(vocabulary(words, level));
  return tries[level];
}

self.onmessage = async (e) => {
  const { id, board, rack, bagSize, level } = e.data;
  try {
    const trie = await trieFor(level);
    self.postMessage({ id, move: choose(board, rack, bagSize, trie, level) });
  } catch (err) {
    self.postMessage({ id, move: { type: 'pass' }, error: String(err) });
  }
};
