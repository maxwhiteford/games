// Home: start a new drawing, or pick one of the saved ones (newest first).

import { h, icon } from '../ui.js';
import { dayLabel, timeLabel } from '../model.js';
import { optionsSheet } from './sheets.js';

export function home(app) {
  const urls = [];
  const gallery = h('div.gallery', { 'aria-busy': 'true' });
  const heading = h('h2.section-title');

  const update = app.updateReady && h('div.update', { role: 'status' },
    h('span', 'A new version of Drawing is ready.'),
    h('button.btn.primary', { type: 'button', onclick: () => app.updateReady() }, 'Update'));

  const el = h('div.screen.home',
    h('div.screen-head',
      h('a.round-btn', { href: '../', 'aria-label': 'Back to all games' }, icon('back', 22)),
      h('h1.title', { tabindex: '-1' }, 'Drawing'),
      h('a.who-pill', { href: '../', 'aria-label': `${app.player} is drawing. Change player` }, app.player)),
    update,
    h('button.btn.primary.new-btn', { type: 'button', onclick: () => app.go('draw') },
      icon('plus', 28), 'New drawing'),
    !app.store.saved && h('p.note.warn-note', icon('warn', 18),
      'This browser won’t let Drawing save, so drawings will be lost when you leave.'),
    heading,
    gallery);

  (async () => {
    let list = [];
    try { list = await app.store.list(); } catch { /* show none */ }
    gallery.removeAttribute('aria-busy');
    if (!list.length) {
      heading.remove();
      gallery.replaceWith(h('div.empty',
        h('p.empty-title', 'No drawings yet'),
        h('p', 'Tap “New drawing” to start. Everything you draw is saved by itself, so you can come back to it later.')));
      return;
    }
    heading.replaceChildren('Keep drawing ', h('small', `· ${list.length} drawing${list.length === 1 ? '' : 's'}`));
    gallery.replaceChildren(...list.map((meta) => card(meta)));
  })();

  function card(meta) {
    const url = meta.thumb ? URL.createObjectURL(meta.thumb) : '';
    if (url) urls.push(url);
    const day = dayLabel(meta.updatedAt);
    const time = timeLabel(meta.updatedAt);
    return h('div.card', { 'data-id': meta.id },
      h('button.card-open', { type: 'button', 'aria-label': `Open drawing from ${day}, ${time}`, onclick: () => app.go('draw', { id: meta.id }) },
        h('span.thumb', { 'data-shape': meta.shape }, url && h('img', { src: url, alt: '' })),
        h('span.card-label', h('b', day), h('span', time))),
      h('button.card-more', {
        type: 'button', 'aria-label': `Options for drawing from ${day}, ${time}`,
        onclick: () => optionsSheet(app, meta, url),
      }, icon('more', 22)));
  }

  return {
    el,
    leave() { urls.forEach((u) => URL.revokeObjectURL(u)); },
  };
}
