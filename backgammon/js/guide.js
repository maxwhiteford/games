// "How to play": a short illustrated guide for people who have never played.
// Every diagram is a real board drawn by board.js, from White's side.

import { h, icon } from '../../shared/ui.js';
import { BoardView } from './board.js';
import { startPosition, BAR, OFF } from './engine.js';

// Builds a position from { point: count } for White and Black, each counted
// from their own side (see engine.js).
function position(white, black) {
  const side = (m) => { const a = new Array(26).fill(0); for (const [k, v] of Object.entries(m)) a[Number(k)] = v; return a; };
  return [side(white), side(black)];
}

function diagram(opts, caption) {
  const board = new BoardView({ small: true, label: caption });
  board.render({ viewer: 0, numbers: true, ...opts, dice: opts.dice?.map((value) => ({ value, side: 0 })), diceSide: 0 });
  return h('figure.diagram', board.el, h('figcaption', caption));
}

const start = startPosition();
const SECTIONS = [
  {
    id: 'aim', title: 'The aim',
    body: [
      'Two players each have 15 checkers. You race yours around the board, into your home board, and then off the board. The first to take all 15 off wins.',
      'Along the way you can block the other player and send their checkers back to the start, so it is a race with plenty of fights.',
    ],
    figure: () => diagram({ pos: start }, 'The starting position. You play White, the light checkers.'),
  },
  {
    id: 'board', title: 'The board',
    body: [
      'The board has 24 narrow triangles called points. They are numbered from your side: you move from 24 down to 1.',
      'Your home board is the bottom right quarter, points 1 to 6. Your checkers go anticlockwise: along the top from right to left, then along the bottom from left to right.',
      'Black moves the opposite way, and Black’s home board is the top right quarter. The strip down the middle is the bar.',
    ],
    figure: () => diagram({ pos: start, arrows: [{ side: 0, from: 24, to: 13 }, { side: 0, from: 13, to: 7 }, { side: 0, from: 6, to: OFF }] },
      'White moves from 24 round to 1, then off the board into the tray on the right.'),
  },
  {
    id: 'moving', title: 'Rolling and moving',
    body: [
      'On your turn, roll two dice. Each number is a separate move: move one checker by one number and another checker by the other, or one checker by both, one after the other.',
      'You can land on an empty point, a point with your own checkers, or a point with just one of the other player’s checkers. You cannot land on a point where they have two or more.',
      'To start a game, each player rolls one die. The higher number goes first and plays both numbers.',
    ],
    figure: () => diagram({ pos: start, dice: [6, 3], arrows: [{ side: 0, from: 24, to: 18 }, { side: 0, from: 13, to: 10 }] },
      'A roll of 6 and 3: one checker moves 24 to 18, another 13 to 10.'),
  },
  {
    id: 'doubles', title: 'Doubles',
    body: ['Roll the same number on both dice and you play it four times. A double 4 means four moves of 4: you can move one checker four times, four checkers once each, or anything in between.'],
    figure: () => diagram({ pos: start, dice: [4, 4, 4, 4], arrows: [{ side: 0, from: 24, to: 20 }, { side: 0, from: 13, to: 9 }] },
      'Double 4: two checkers 24 to 20, and two 13 to 9.'),
  },
  {
    id: 'whole-roll', title: 'Use your whole roll',
    body: [
      'You must play both numbers if you can. If you can play only one of them, you must play the larger one if possible. If you cannot move at all, your turn is skipped.',
      'You don’t need to remember this: the game only lets you make moves that are allowed, and shows where each checker can go. Until you tap Done you can Undo and try something else.',
    ],
  },
  {
    id: 'hitting', title: 'Hitting',
    body: [
      'A single checker on its own is called a blot. If you land on the other player’s blot, you hit it: it goes to the bar and has to start again.',
      'Two or more of your checkers on a point are safe. They can’t be hit.',
    ],
    figure: () => diagram({ pos: position({ 24: 2, 13: 5, 8: 3, 6: 5 }, { 24: 1, 20: 1, 13: 5, 8: 3, 6: 5 }), dice: [3, 1], arrows: [{ side: 0, from: 8, to: 5 }, { side: 0, from: 6, to: 5 }] },
      'Black has a blot on your 5 point. A 3 and a 1 hit it and make the point safe.'),
  },
  {
    id: 'bar', title: 'Coming back from the bar',
    body: [
      'If you have a checker on the bar, you must bring it back in before you move anything else. It comes in on the other player’s home board, top right: a 1 enters on point 24, a 2 on point 23, and so on up to a 6 on point 19.',
      'You can only enter on a point that is not blocked. If every number you rolled is blocked, you miss your turn.',
    ],
    figure: () => diagram({ pos: position({ [BAR]: 1, 13: 5, 8: 3, 6: 5, 24: 1 }, { 6: 4, 5: 2, 4: 2, 13: 4, 8: 3 }), dice: [5, 2], arrows: [{ side: 0, from: BAR, to: 23 }] },
      'A 5 would land on point 20, which Black holds, so the 2 brings the checker in on 23.'),
  },
  {
    id: 'blocking', title: 'Making points and blocking',
    body: [
      'Two or more checkers make a point. Every point you make is a place the other player cannot land.',
      'Six points in a row, called a prime, cannot be passed at all: any checker behind it is stuck until you break it.',
    ],
    figure: () => diagram({ pos: position({ 9: 2, 8: 3, 7: 2, 6: 3, 5: 2, 4: 3 }, { 24: 1, 6: 8, 5: 6 }) },
      'White holds points 4 to 9, a full prime. Black’s checker on your 1 point is trapped.'),
  },
  {
    id: 'bearing-off', title: 'Bearing off',
    body: [
      'Once all 15 of your checkers are in your home board, you can start taking them off. A 4 takes a checker off from the 4 point, a 6 from the 6 point, and so on.',
      'If you roll a number with no checker on that point, you must move a checker from a higher point. If there are none higher, you take one off from your highest point instead. You can still move checkers inside your home board rather than taking them off.',
      'If one of your checkers is hit while bearing off, it has to come all the way round again before you can carry on.',
    ],
    figure: () => diagram({ pos: position({ 6: 3, 5: 2, 4: 3, 2: 2, 0: 5 }, { 6: 5, 5: 5, 4: 5 }), dice: [4, 1], arrows: [{ side: 0, from: 4, to: OFF }, { side: 0, from: 2, to: 1 }] },
      'With 4 and 1, take a checker off the 4 point and move another from 2 to 1.'),
  },
  {
    id: 'winning', title: 'Winning',
    body: [
      'The first player to bear off all 15 checkers wins. How much depends on how far ahead you are:',
    ],
    list: [
      'A single game: 1 point.',
      'A gammon: the other player hasn’t borne off any checkers yet. 2 points.',
      'A backgammon: they haven’t borne any off and still have a checker on the bar or in your home board. 3 points.',
    ],
  },
  {
    id: 'cube', title: 'The doubling cube (optional)',
    body: [
      'For a little more strategy, turn on the doubling cube when you start a game. It starts in the middle, showing 64, and the game is worth 1.',
      'Before you roll, if you think you are winning, you can double. The other player then chooses: take, and play on for twice as much (they now own the cube, and only they can double next), or drop, and lose the game at its value before the double.',
      'Only the player who owns the cube can double again. The cube shows how much the game is now worth.',
    ],
  },
  {
    id: 'tips', title: 'Tips for beginners',
    list: [
      'Make points in your home board, especially your 5 point and 4 point, and your 7 point (the bar point). They block the other player and make it hard to come back from the bar.',
      'Try not to leave blots within 6 points of the other player’s checkers. A blot 6 points away can be hit by 17 of the 36 possible rolls; one 12 points away by only 3.',
      'Don’t leave your two back checkers too long, or they can get trapped behind a prime.',
      'The number under each name is the pip count: how far that player still has to go. Lower is better. If you are well ahead, a straight race is good for you; if behind, look for chances to hit.',
      'Stuck? Against the computer and on one device, the light bulb plays the computer’s best move for you. You can Undo it.',
    ],
  },
];

export function renderGuide({ onPlay }) {
  const toc = h('nav.guide-toc', { 'aria-label': 'Sections' },
    SECTIONS.map((s) => h('a.chip', { href: `#guide/${s.id}`, onclick: (e) => { e.preventDefault(); document.getElementById('g-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, s.title)));
  return h('div.page.guide',
    h('header.guide-head',
      h('h2', 'How to play backgammon'),
      h('p.muted', 'Everything you need for your first game, in about five minutes. You play White, the light checkers, starting top right.')),
    toc,
    SECTIONS.map((s) => h('section.guide-section.card.pad', { id: 'g-' + s.id },
      h('h3', s.title),
      (s.body || []).map((p) => h('p', p)),
      s.list ? h('ul', s.list.map((li) => h('li', li))) : null,
      s.figure ? s.figure() : null)),
    h('div.guide-cta.card.pad',
      h('p', h('b', 'Ready? '), 'The best way to learn is to play. The computer starts gentle and gets stronger as you win.'),
      h('div.guide-actions',
        h('button.btn.primary.lg', { type: 'button', onclick: () => onPlay('computer') }, icon('cpu', 18), 'Play the computer'),
        h('button.btn.lg', { type: 'button', onclick: () => onPlay('home') }, 'Back to Backgammon'))));
}

export const GUIDE_SECTIONS = SECTIONS.map((s) => s.id);
