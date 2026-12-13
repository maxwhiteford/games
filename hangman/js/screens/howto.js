import { h, header, icon } from '../ui.js';

/** params.back: a screen to return to (used when opened from the pause pop-up). */
export function howto(app, params = {}) {
  const w = app.words;
  const classic = app.settings.picture === 'classic';
  const done = () => (params.back ? app.go(params.back) : app.go('home'));
  const step = (n, color, ...body) => h('div.card.step-card',
    h('span.step-num', { style: { background: color, color: n === 4 ? '#fff' : '' } }, n), ...body);

  return h('div.screen.howto',
    header('How to play', done),
    step(1, 'var(--sun)', h('p', 'A friend writes a secret word for you — or the game picks one.')),
    step(2, 'var(--mint)', h('div',
      h('p', 'Tap a letter. If it’s in the word, it pops into place!'),
      h('div.mini-slots', { 'aria-hidden': 'true' }, h('span', 'C'), h('span', 'A'), h('span', '')))),
    step(3, 'var(--coral)', h('p', 'Wrong letter? ', h('span.ouch', classic ? 'Uh-oh!' : 'Pop!'), ' ', w.wrongRule)),
    step(4, 'var(--grape)', h('p', w.goal)),
    h('div.tip-card', icon('eyesClosed', 30),
      h('p', 'Playing with friends? Only look at the screen when it shows ', h('em', 'your'), ' name. No peeking at secret words!')),
    h('button.btn.primary.grow', { type: 'button', onclick: done }, 'Got it!'),
  );
}
howto.back = (app, params) => params?.back || 'home';
