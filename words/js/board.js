// Draws the Word Tiles board as a grid of buttons (one per square), and
// single tiles. Used by the game and, cropped, by the guide's diagrams.

import { h } from '../../shared/ui.js';
import { SIZE, CELLS, CENTRE, BONUS, value } from './engine.js';

const BONUS_TEXT = { '2L': ['2×', 'letter'], '3L': ['3×', 'letter'], '2W': ['2×', 'word'], '3W': ['3×', 'word'] };
export const BONUS_NAME = { '2L': 'Double letter', '3L': 'Triple letter', '2W': 'Double word', '3W': 'Triple word' };

// A tile: the letter, and its value in the corner (none for a blank).
export function tile(letter, { blank = false, cls = '' } = {}) {
  const el = h('span.tile', { class: (blank ? 'blank ' : '') + cls });
  el.append(h('span.tl', letter === '?' ? '' : letter.toUpperCase()));
  if (!blank && letter !== '?') el.append(h('span.tv', String(value(letter))));
  return el;
}

function bonusMark(i) {
  if (i === CENTRE) return h('span.mark.star', { 'aria-hidden': 'true' }, '★');
  const b = BONUS[i];
  if (!b) return null;
  return h('span.mark', { 'aria-hidden': 'true' }, h('b', BONUS_TEXT[b][0]), h('small', BONUS_TEXT[b][1]));
}

const squareLabel = (i) => `Row ${Math.floor(i / SIZE) + 1}, column ${(i % SIZE) + 1}${i === CENTRE ? ', the star' : BONUS[i] ? ', ' + BONUS_NAME[BONUS[i]].toLowerCase() : ''}`;

// The full board. `onSquare(i)` is called when a square is tapped.
export class BoardView {
  constructor({ onSquare } = {}) {
    this.squares = [];
    this.el = h('div.wboard', { role: 'grid', 'aria-label': 'Board' });
    for (let i = 0; i < CELLS; i++) {
      const sq = h('button.sq', { type: 'button', 'data-i': i, class: BONUS[i] ? 'b' + BONUS[i] : '', 'aria-label': squareLabel(i) });
      if (i === CENTRE) sq.classList.add('centre');
      sq.addEventListener('click', () => onSquare?.(i));
      this.squares.push(sq);
      this.el.append(sq);
    }
    this.last = null;
  }

  // board: the cells. pending: Map cell → { l, b } placed this turn.
  // last: cells of the last play. hint: cells of a hint. bad: cells of words
  // that aren't allowed.
  render({ board, pending = new Map(), last = [], hint = new Map(), bad = new Set(), selectedCell = -1 }) {
    const lastSet = new Set(last);
    for (let i = 0; i < CELLS; i++) {
      const sq = this.squares[i];
      const cell = board[i];
      const p = pending.get(i);
      const hi = hint.get(i);
      const show = cell || p || hi;
      const key = show ? `${show.l}${show.b ? '*' : ''}${cell ? 'c' : p ? 'p' : 'h'}${lastSet.has(i) ? 'L' : ''}${bad.has(i) ? 'B' : ''}${i === selectedCell ? 'S' : ''}` : `-${i === selectedCell ? 'S' : ''}`;
      if (sq.dataset.key === key) continue;
      sq.dataset.key = key;
      sq.replaceChildren();
      sq.classList.toggle('filled', !!show);
      sq.classList.toggle('sel', i === selectedCell);
      if (show) {
        sq.append(tile(show.l, { blank: show.b, cls: [cell ? '' : p ? 'new' : 'hint', lastSet.has(i) ? 'last' : '', bad.has(i) ? 'bad' : ''].join(' ') }));
        sq.setAttribute('aria-label', `${squareLabel(i)}: ${show.l.toUpperCase()}${show.b ? ' (blank)' : ''}${p ? ', placed this turn' : ''}`);
      } else {
        const m = bonusMark(i);
        if (m) sq.append(m);
        sq.setAttribute('aria-label', squareLabel(i));
      }
    }
  }
}

// A cropped, static board for the guide. `tiles` is a list of
// [row, col, letter, state] where state is '', 'new', 'last' or 'blank'.
export function miniBoard({ r0 = 3, c0 = 3, rows = 7, cols = 7, tiles = [], caption } = {}) {
  const grid = h('div.wboard.mini', { style: `--cols:${cols}`, 'aria-hidden': 'true' });
  const at = new Map(tiles.map(([r, c, l, s]) => [r * SIZE + c, { l, s: s || '' }]));
  for (let r = r0; r < r0 + rows; r++) {
    for (let c = c0; c < c0 + cols; c++) {
      const i = r * SIZE + c;
      const sq = h('span.sq', { class: (BONUS[i] ? 'b' + BONUS[i] : '') + (i === CENTRE ? ' centre' : '') });
      const t = at.get(i);
      if (t) { sq.classList.add('filled'); sq.append(tile(t.l, { blank: t.s.includes('blank'), cls: t.s })); } else { const m = bonusMark(i); if (m) sq.append(m); }
      grid.append(sq);
    }
  }
  return h('figure.diagram', grid, caption ? h('figcaption', caption) : null);
}
