// The computer player: finds every play its rack allows and picks one.
//
// Words are kept in a compact letter tree (a trie in four typed arrays).
// Plays are found the classic way: for each empty square next to a tile
// (an "anchor"), try every word that can pass through it, along rows and
// down columns, using the tiles on the rack and those on the board, and
// checking the words made across. Each play found is scored by engine.js.

import { SIZE, CELLS, CENTRE, evaluate, value } from './engine.js';

const A = 97; // 'a'

// Builds the tree from words in alphabetical order.
export function buildTrie(sorted) {
  let cap = 1 << 16;
  let letter = new Uint8Array(cap), first = new Int32Array(cap).fill(-1), next = new Int32Array(cap).fill(-1), end = new Uint8Array(cap);
  let last = new Int32Array(cap).fill(-1); // last child, while building
  let n = 1; // node 0 is the root
  const grow = () => {
    cap *= 2;
    const g = (old, Type, fill) => { const a = new Type(cap); if (fill !== undefined) a.fill(fill); a.set(old); return a; };
    letter = g(letter, Uint8Array); first = g(first, Int32Array, -1); next = g(next, Int32Array, -1); end = g(end, Uint8Array); last = g(last, Int32Array, -1);
  };
  const path = [0];
  let prev = '';
  for (const w of sorted) {
    let k = 0;
    while (k < w.length && k < prev.length && w[k] === prev[k]) k++;
    path.length = k + 1;
    for (let j = k; j < w.length; j++) {
      if (n >= cap) grow();
      const parent = path[j];
      const node = n++;
      letter[node] = w.charCodeAt(j) - A;
      if (last[parent] < 0) first[parent] = node; else next[last[parent]] = node;
      last[parent] = node;
      path.push(node);
    }
    end[path[w.length]] = 1;
    prev = w;
  }
  return { letter, first, next, end, size: n };
}

export function child(t, node, code) {
  for (let c = t.first[node]; c >= 0; c = t.next[c]) {
    if (t.letter[c] === code) return c;
    if (t.letter[c] > code) return -1;
  }
  return -1;
}

export function hasWord(t, w) {
  let node = 0;
  for (let i = 0; i < w.length; i++) { node = child(t, node, w.charCodeAt(i) - A); if (node < 0) return false; }
  return t.end[node] === 1;
}

// Finds every legal play for `rack` on `board`. Returns [{ placements, score, words }].
export function findPlays(board, rack, trie) {
  const isWord = (w) => hasWord(trie, w);
  const found = new Map();
  const counts = new Array(27).fill(0); // 26 = blank
  for (const l of rack) counts[l === '?' ? 26 : l.charCodeAt(0) - A]++;
  const empty = board.every((c) => !c);

  for (const across of [true, false]) {
    // View the board so that words always run left to right.
    const at = (r, c) => board[across ? r * SIZE + c : c * SIZE + r];
    const cellIndex = (r, c) => (across ? r * SIZE + c : c * SIZE + r);
    for (let r = 0; r < SIZE; r++) {
      // Which letters may go on each empty square, given the words they make across.
      const allowed = new Array(SIZE);
      const anchor = new Array(SIZE).fill(false);
      for (let c = 0; c < SIZE; c++) {
        if (at(r, c)) continue;
        const up = r > 0 && at(r - 1, c), down = r < SIZE - 1 && at(r + 1, c);
        const left = c > 0 && at(r, c - 1), right = c < SIZE - 1 && at(r, c + 1);
        anchor[c] = empty ? cellIndex(r, c) === CENTRE : !!(up || down || left || right);
        if (!up && !down) { allowed[c] = null; continue; } // anything goes
        let above = '', below = '';
        for (let y = r - 1; y >= 0 && at(y, c); y--) above = at(y, c).l + above;
        for (let y = r + 1; y < SIZE && at(y, c); y++) below += at(y, c).l;
        const ok = new Uint8Array(26);
        for (let k = 0; k < 26; k++) ok[k] = isWord(above + String.fromCharCode(A + k) + below) ? 1 : 0;
        allowed[c] = ok;
      }

      const placed = []; // { c, l, b }
      const record = () => {
        const placements = placed.map((p) => ({ i: cellIndex(r, p.c), l: p.l, b: p.b }));
        const key = placements.map((p) => `${p.i}${p.l}${p.b ? '*' : ''}`).sort().join(',');
        if (found.has(key)) return;
        const res = evaluate(board, placements, isWord);
        if (!res.error && !res.invalid.length) found.set(key, { placements, score: res.score, words: res.words.map((w) => w.word) });
      };

      // Extend the word rightwards from square c, at trie node `node`.
      const extend = (node, c, anchorCol) => {
        if (c >= SIZE || !at(r, c)) {
          if (c > anchorCol && t.end[node] && placed.length) record();
          if (c >= SIZE) return;
          for (let ch = t.first[node]; ch >= 0; ch = t.next[ch]) {
            const k = t.letter[ch];
            if (allowed[c] && !allowed[c][k]) continue;
            const l = String.fromCharCode(A + k);
            if (counts[k]) { counts[k]--; placed.push({ c, l, b: false }); extend(ch, c + 1, anchorCol); placed.pop(); counts[k]++; }
            if (counts[26]) { counts[26]--; placed.push({ c, l, b: true }); extend(ch, c + 1, anchorCol); placed.pop(); counts[26]++; }
          }
        } else {
          const ch = child(t, node, at(r, c).l.charCodeAt(0) - A);
          if (ch >= 0) extend(ch, c + 1, anchorCol);
        }
      };

      // Build the part of the word left of the anchor from the rack.
      const leftPart = (node, anchorCol, limit, start) => {
        extendFrom(node, anchorCol, start);
        if (!limit) return;
        for (let ch = t.first[node]; ch >= 0; ch = t.next[ch]) {
          const k = t.letter[ch];
          const l = String.fromCharCode(A + k);
          for (const blank of [false, true]) {
            const idx = blank ? 26 : k;
            if (!counts[idx]) continue;
            counts[idx]--;
            leftTiles.push({ l, b: blank });
            leftPart(ch, anchorCol, limit - 1, start);
            leftTiles.pop();
            counts[idx]++;
          }
        }
      };
      const leftTiles = [];
      const extendFrom = (node, anchorCol) => {
        const n = leftTiles.length;
        for (let j = 0; j < n; j++) placed.push({ c: anchorCol - n + j, ...leftTiles[j] });
        extend(node, anchorCol, anchorCol);
        placed.length -= n;
      };

      const t = trie;
      for (let c = 0; c < SIZE; c++) {
        if (!anchor[c]) continue;
        if (c > 0 && at(r, c - 1)) {
          // Tiles already to the left start the word.
          let s = c - 1;
          while (s > 0 && at(r, s - 1)) s--;
          let node = 0;
          for (let x = s; x < c && node >= 0; x++) node = child(t, node, at(r, x).l.charCodeAt(0) - A);
          if (node >= 0) extend(node, c, c);
        } else {
          // Empty squares to the left that are not anchors themselves.
          let limit = 0;
          for (let x = c - 1; x >= 0 && !at(r, x) && !anchor[x] && !(x > 0 && at(r, x - 1)); x--) limit++;
          leftPart(0, c, Math.min(limit, rack.length - 1), c);
        }
      }
    }
  }
  return [...found.values()];
}

// Value of the tiles kept, for choosing between plays: blanks and an S
// are worth keeping; duplicates and too many vowels or consonants are not.
export function leaveValue(rack) {
  let v = 0;
  const seen = {};
  let vowels = 0;
  for (const l of rack) {
    if (l === '?') v += 8;
    else if (l === 's') v += seen.s ? 1 : 4;
    else if (l === 'q') v -= 6;
    else v -= value(l) * 0.3;
    if (seen[l] && l !== '?') v -= 2.5;
    seen[l] = true;
    if ('aeiou'.includes(l)) vowels++;
  }
  const consonants = rack.length - vowels - (seen['?'] ? rack.filter((l) => l === '?').length : 0);
  v -= Math.abs(vowels - consonants) * 1.2;
  return v;
}

export const LEVELS = {
  1: { name: 'Easy', tiers: 1, about: 'Plays everyday words and doesn’t always spot the best score.' },
  2: { name: 'Medium', tiers: 2, about: 'Knows more words and usually finds a good score.' },
  3: { name: 'Hard', tiers: 3, about: 'Knows every word in the list and plays to win.' },
};

// Chooses a play for the computer at `level` (1–3). Returns
// { type: 'play', placements } or { type: 'swap', letters } or { type: 'pass' }.
export function choose(board, rack, bagSize, trie, level, rand = Math.random) {
  const plays = findPlays(board, rack, trie);
  const leftAfter = (p) => { const r = rack.slice(); for (const t of p.placements) r.splice(r.indexOf(t.b ? '?' : t.l), 1); return r; };
  if (!plays.length || (level === 3 && bagSize >= 7 && Math.max(...plays.map((p) => p.score)) < 8 && leaveValue(rack) < -6)) {
    if (bagSize >= 7) {
      // Keep a blank, one S and the best balance; swap the rest.
      const keep = [];
      for (const l of ['?', 's', 'e', 'a', 'r', 't']) { const k = rack.indexOf(l); if (k >= 0 && !keep.includes(l)) keep.push(l); }
      const letters = rack.slice();
      for (const l of keep.slice(0, 3)) letters.splice(letters.indexOf(l), 1);
      return { type: 'swap', letters };
    }
    if (!plays.length) return { type: 'pass' };
  }
  plays.sort((a, b) => b.score - a.score);
  if (level === 1) {
    // A fair play, not the best: from the upper-middle of the list, using
    // no more than five tiles.
    const short = plays.filter((p) => p.placements.length <= 5);
    const pool = (short.length ? short : plays);
    const from = Math.floor(pool.length * 0.12), to = Math.max(from + 1, Math.floor(pool.length * 0.4));
    return { type: 'play', placements: pool[from + Math.floor(rand() * (to - from))].placements };
  }
  if (level === 2) {
    const top = plays.slice(0, Math.max(1, Math.min(6, Math.ceil(plays.length * 0.1))));
    return { type: 'play', placements: top[Math.floor(rand() * top.length)].placements };
  }
  // Hard: the best score, counting what the play leaves on the rack (less
  // so once the bag is nearly empty).
  const leaveWeight = bagSize > 10 ? 1 : bagSize > 0 ? 0.5 : 0;
  let best = plays[0], bestV = -Infinity;
  for (const p of plays.slice(0, 80)) {
    const v = p.score + leaveWeight * leaveValue(leftAfter(p));
    if (v > bestV) { bestV = v; best = p; }
  }
  return { type: 'play', placements: best.placements };
}

// Every word the computer at a level may play, in order.
export function vocabulary(words, level) {
  const tiers = LEVELS[level]?.tiers ?? 3;
  return [...words.entries()].filter(([, t]) => t <= tiers).map(([w]) => w).sort();
}
