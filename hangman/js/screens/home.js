import { h, icon, cloud } from '../ui.js';
import { figure } from '../art.js';

export function home(app) {
  const classic = app.settings.picture === 'classic';
  const title = classic
    ? h('h1.big-title', { tabindex: '-1' }, 'Hang', h('span.accent', 'man'))
    : h('h1.big-title', { tabindex: '-1' }, 'Hang ', h('span.accent', 'On!'));

  const update = app.updateReady && h('div.toast', { role: 'status' },
    h('span', 'A new version of the game is ready.'),
    h('button.btn.primary', { type: 'button', onclick: () => app.updateReady() }, 'Update'));

  return h('div.screen.home',
    cloud('c1'), cloud('c2'),
    h('a.icon-btn.games-btn', { href: '../', 'aria-label': 'Back to all games' }, icon('back', 26)),
    h('a.who-pill', { href: '../', 'aria-label': `${app.player} is playing. Change player` }, app.player),
    h('button.icon-btn.settings-btn', { type: 'button', 'aria-label': 'Settings for grown-ups', onclick: () => app.go('gate') }, icon('gear', 26)),
    h('div.home-hero',
      title,
      h('p.tagline', 'The guess-the-word game'),
      h('div.home-art', { html: classic ? figure('classic', 5, { cheer: true }) : figure('balloons', 6) })),
    h('div.home-actions',
      h('button.btn.primary', { type: 'button', onclick: () => app.go('soloSetup') }, icon('person', 28), 'Play on my own'),
      h('button.btn.grape', { type: 'button', onclick: () => app.go('friendsSetup') }, icon('people', 30), 'Play with friends'),
      h('button.btn.white', { type: 'button', onclick: () => app.go('howto') }, icon('help', 24), 'How to play')),
    h('div.home-gap'),
    h('button.lb-link', { type: 'button', onclick: () => app.go('leaderboard') }, icon('trophy', 22), 'Leaderboard'),
    update,
  );
}
