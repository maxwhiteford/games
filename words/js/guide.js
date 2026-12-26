// "How to play": the rules for someone who has never played a crossword
// tile game, with small boards drawn by board.js. The scores in the
// examples are checked by tests/guide.test.mjs.

import { h, icon } from '../../shared/ui.js';
import { TILES, ALL_TILES_BONUS } from './engine.js';
import { miniBoard, tile } from './board.js';

export const EXAMPLES = {
  // Each: tiles already on the board, then the tiles played, and its score.
  first: { board: [], play: [[6, 5, 'c'], [6, 6, 'a'], [6, 7, 't']], score: 10, words: ['cat'] },
  join: { board: [[6, 5, 'c'], [6, 6, 'a'], [6, 7, 't']], play: [[7, 5, 'o'], [8, 5, 'a'], [9, 5, 't']], score: 7, words: ['coat'] },
  hook: { board: [[6, 5, 'c'], [6, 6, 'a'], [6, 7, 't']], play: [[6, 8, 's'], [7, 8, 'o']], score: 8, words: ['so', 'cats'] },
};

const mark = (list, state) => list.map(([r, c, l]) => [r, c, l, state]);

const SECTIONS = [
  ['aim', 'The aim', () => [
    h('p', 'Make words on the board with letter tiles, like a crossword. Each word scores points, and whoever has the most points at the end wins.'),
    h('p', 'Two to four people can play, or you can play the computer.'),
  ]],
  ['tiles', 'Your tiles', () => [
    h('p', 'Everyone has seven tiles on their rack, which only they can see. The number on a tile is what it scores: common letters score little, rare ones a lot.'),
    h('div.value-table', Object.entries(TILES).filter(([l]) => l !== '?').map(([l]) => tile(l))),
    h('p', 'After your turn you take new tiles from the bag, so you always have seven while the bag lasts.'),
  ]],
  ['first', 'The first word', () => [
    h('p', 'The first word goes across or down and must cover the star in the middle. The star doubles the word.'),
    miniBoard({ tiles: mark(EXAMPLES.first.play, 'new'), caption: 'CAT scores (3 + 1 + 1) × 2 = 10.' }),
  ]],
  ['joining', 'Making more words', () => [
    h('p', 'After that, every word must join on to tiles already on the board. Put your tiles in one straight line, across or down, so that together with the tiles already there they make a word with no gaps.'),
    miniBoard({ tiles: [...mark(EXAMPLES.join.board, ''), ...mark(EXAMPLES.join.play, 'new')], caption: 'COAT uses the C that was already there. It scores 7: the O is on a 2× letter square.' }),
    h('p', 'Every new word your tiles make counts, across and down. Here an S on the end of CAT makes CATS, and the O below makes SO:'),
    miniBoard({ tiles: [...mark(EXAMPLES.hook.board, ''), ...mark(EXAMPLES.hook.play, 'new')], caption: 'SO (2) and CATS (6): 8 points in all.' }),
  ]],
  ['scoring', 'Scoring and bonus squares', () => [
    h('p', 'Add up the letters in each word. Coloured squares make tiles count more, but only on the turn a tile is first put on them:'),
    h('ul.legend',
      h('li', h('span.sw.b2L'), h('span', h('b', '2× letter'), ' doubles that tile.')),
      h('li', h('span.sw.b3L'), h('span', h('b', '3× letter'), ' triples that tile.')),
      h('li', h('span.sw.b2W'), h('span', h('b', '2× word'), ' doubles the whole word (the star is one).')),
      h('li', h('span.sw.b3W'), h('span', h('b', '3× word'), ' triples the whole word.'))),
    h('p', 'Use all seven of your tiles in one turn and you get ', h('b', `${ALL_TILES_BONUS} extra points`), '.'),
    h('p', 'You don’t need to add anything up: the game shows what a word will score before you play it.'),
  ]],
  ['blanks', 'Blank tiles', () => [
    h('p', 'There are two blank tiles. A blank can be any letter you like (you choose when you put it down), but it scores nothing.'),
    miniBoard({ r0: 6, rows: 1, c0: 4, cols: 5, tiles: [[6, 4, 'q'], [6, 5, 'u', 'blank'], [6, 6, 'i'], [6, 7, 'z']], caption: 'QUIZ with a blank as the U.' }),
  ]],
  ['words', 'Which words count', () => [
    h('p', 'Any everyday English word, in British or American spelling, including plurals (CATS) and other forms (RAN, RUNNING). Not names, abbreviations or words with hyphens.'),
    h('p', 'You don’t have to check: the game knows over 100,000 words and won’t let you play one it doesn’t know.'),
  ]],
  ['stuck', 'If you are stuck', () => [
    h('ul',
      h('li', h('b', 'Swap'), ' some or all of your tiles for new ones from the bag. That is your turn. You can only swap while there are seven or more tiles in the bag.'),
      h('li', h('b', 'Pass'), ' and score nothing this turn.'),
      h('li', 'Playing the computer, the ', h('b', 'light bulb'), ' shows you its best move.')),
  ]],
  ['end', 'The end of the game', () => [
    h('p', 'The game ends when the bag is empty and someone uses their last tile, or when everyone has passed or swapped twice in a row.'),
    h('p', 'Then the tiles left on each rack are taken off that player’s score. Whoever used all their tiles gets those points added to theirs.'),
  ]],
  ['tips', 'Tips', () => [
    h('ul',
      h('li', 'Short words can score a lot: put a high-value letter like X or Z on a 3× letter square, ideally making words both ways.'),
      h('li', 'An S on the end of a word already there lets you make two words at once.'),
      h('li', 'Keep a good mix of vowels (A E I O U) and consonants. Swap if your rack is hopeless.'),
      h('li', 'Two-letter words like QI, XI, OX and JO are very useful when the board is crowded.')),
  ]],
];

export function renderGuide({ onPlay }) {
  return h('div.page.guide',
    h('div.guide-head',
      h('h2', 'How to play'),
      h('p.muted', 'Word Tiles is a crossword game: make words with your letter tiles, joining on to the words on the board.')),
    h('nav.guide-toc', { 'aria-label': 'Sections' }, SECTIONS.map(([id, title]) =>
      h('a.chip', { href: '#guide/' + id, onclick: (e) => { e.preventDefault(); document.getElementById('g-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, title))),
    SECTIONS.map(([id, title, body]) => h('section.guide-section.card', { id: 'g-' + id }, h('h3', title), ...body())),
    h('section.guide-cta.card',
      h('p', h('b', 'Ready?'), ' The computer on Easy is a gentle first opponent.'),
      h('div.guide-actions',
        h('button.btn.primary', { type: 'button', onclick: () => onPlay('computer') }, icon('cpu', 18), 'Play the computer'),
        h('button.btn', { type: 'button', onclick: () => onPlay('home') }, 'Back to Word Tiles'))),
    h('p.credit.faint', 'The word list comes from SCOWL by Kevin Atkinson and others (', h('a', { href: 'COPYRIGHT-SCOWL.txt' }, 'copyright and licence'), ').'));
}
