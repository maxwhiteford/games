// Leaderboard and each player's score history.

import { h, header, icon, avatar, plural, possessive, dayText, dateText, tabletQuery } from '../ui.js';
import { leaderboard as board, playerSummary, rankOf } from '../stats.js';

export function leaderboard(app, params) {
  const { store } = app;
  const s = params;
  if (!s.ready) Object.assign(s, { ready: true, tab: 'friends', period: 'all', selected: null });
  const players = store.recentPlayers();
  const log = store.log();
  const games = store.games();
  const now = Date.now();
  const rows = board({ log, games, players, tab: s.tab, period: s.period, now });
  const solo = s.tab === 'solo';
  const tablet = tabletQuery.matches;
  if (tablet && !rows.some((r) => r.id === s.selected)) s.selected = rows[0]?.id || null;

  const open = (id) => {
    if (tablet) { s.selected = id; app.rerender(); } else app.go('history', { id, from: { tab: s.tab, period: s.period } });
  };

  const faces = players.length > 0 && h('div.card.faces',
    h('div.faces-head', h('b', 'Find your scores'), h('span', 'Tap your face')),
    h('div.face-row', players.map((p) => h('button.face', {
      type: 'button', 'aria-label': `See ${possessive(p.name)} scores`, onclick: () => app.go('history', { id: p.id, from: { tab: s.tab, period: s.period } }),
    }, avatar(p, 48, 'lifted'), h('span', p.name)))));

  const tabs = h('div.tabs', { role: 'tablist', 'aria-label': 'Which games' },
    [['friends', 'With friends'], ['solo', 'On my own']].map(([id, label]) => h('button.tab', {
      type: 'button', role: 'tab', 'aria-selected': String(s.tab === id), 'data-key': `tab-${id}`,
      onclick: () => { s.tab = id; app.rerender(); },
    }, label)));

  const periods = h('div.periods',
    [['week', 'This week'], ['all', 'All time']].map(([id, label]) => h('button.period', {
      type: 'button', 'aria-pressed': String(s.period === id), 'data-key': `period-${id}`,
      onclick: () => { s.period = id; app.rerender(); },
    }, label)),
    h('span.sort', solo ? 'Best streak' : 'Total stars'));

  const list = rows.length
    ? h('div.lb-list', rows.map((r, i) => {
      const score = solo ? r.best : r.stars;
      const sub = solo
        ? `${r.solved} solved alone`
        : `${plural(r.wins, 'win', 'wins')} · ${plural(r.solved, 'word', 'words')}`;
      return h('button.lb-row', {
        type: 'button', class: i === 0 ? 'top' : '', 'data-key': `row-${r.id}`,
        'aria-pressed': tablet ? String(s.selected === r.id) : null,
        'aria-label': `${i + 1}. ${r.player.name}, ${score} ${solo ? 'best streak' : plural(score, 'star', 'stars').replace(/^\d+ /, '')}. See scores.`,
        onclick: () => open(r.id),
      },
      h('span.rank', i + 1), avatar(r.player, 44),
      h('span.nm', h('b', r.player.name), h('span', sub)),
      h('span.score-num', score, icon(solo ? 'flame' : 'star', 24)),
      !tablet && icon('chevron', 18));
    }))
    : h('div.card.flat.empty',
      h('p', emptyText(players.length, solo, s.period)),
      h('button.btn.primary', { type: 'button', onclick: () => app.go(solo ? 'soloSetup' : 'friendsSetup') }, solo ? 'Play on my own' : 'Play with friends'));

  const selected = tablet && s.selected && players.find((p) => p.id === s.selected);

  return h('div.screen.leaderboard',
    header('Leaderboard', () => app.go('home'), tablet && h('span.note', { style: { marginLeft: 'auto' } }, 'Saved on this device only')),
    faces,
    h('div.lb-split',
      h('div.lb-left', tabs, periods, list, rows.length > 0 && h('p.lb-hint', 'Tap your name to see your scores')),
      selected && h('section.lb-panel', { 'aria-label': `${possessive(selected.name)} scores` }, historyBody(app, selected, { log, games, players, now }, true))),
    !tablet && h('p.small-note.grow', icon('phone', 16), 'Saved on this device only'),
  );
}
leaderboard.back = () => 'home';

function emptyText(count, solo, period) {
  if (!count) return 'No scores yet. Play a game and your name will appear here!';
  if (period === 'week') return solo ? 'Nobody has played on their own this week.' : 'No games with friends this week.';
  return solo ? 'Nobody has solved a word on their own yet.' : 'No games with friends yet.';
}

export function history(app, params) {
  const { store } = app;
  const players = store.players();
  const p = players.find((x) => x.id === params.id);
  const back = () => app.go('leaderboard', params.from ? { ...params.from, ready: true, selected: params.id } : {});
  if (!p) {
    queueMicrotask(back);
    return h('div.screen');
  }
  const data = { log: store.log(), games: store.games(), players, now: Date.now() };
  return h('div.screen.history',
    historyBody(app, p, data, false, back),
  );
}
history.back = () => 'leaderboard';

/** The history for one player; also the right-hand panel on tablets. */
function historyBody(app, p, { log, games, players, now }, panel, back) {
  const sum = playerSummary({ log, games, id: p.id });
  const rank = rankOf({ log, games, players, now }, p.id);
  const since = sum.firstPlayed || p.createdAt;
  const byId = new Map(players.map((x) => [x.id, x]));
  const name = (id) => byId.get(id)?.name || 'Someone';

  const head = h('div.hist-head',
    back && h('button.icon-btn', { type: 'button', 'aria-label': 'Back to leaderboard', onclick: back }, icon('back', 22)),
    avatar(p, 64, 'lifted'),
    h('div.nm',
      panel ? h('h2', p.name) : h('h1', { tabindex: '-1' }, p.name),
      since && h('span', `Playing since ${dateText(since)}`)),
    panel && rank && h('span.rank-badge', `Number ${rank}`));

  const stat = (big, small, label) => h('div.stat', h('b', big, small && h('small', ` of ${small}`)), h('span', label));
  const stats = h('div.stat-grid',
    stat(sum.totalStars, null, 'stars in total'),
    stat(sum.gamesWon, sum.gamesPlayed || null, 'games won'),
    stat(sum.wordsSolved, sum.wordsTried || null, 'words solved'),
    stat(sum.bestSoloStreak, null, 'best solo streak'));

  const missLabel = 'Not found';
  const vals = sum.lastTen;
  let chart;
  if (vals.length) {
    const max = Math.max(...vals.map((v) => v.stars));
    const firstMax = vals.findIndex((v) => v.stars === max);
    const unit = panel ? 24 : 18;
    chart = h('figure.card.flat.chart', {
      role: 'img',
      'aria-label': `Bar chart of ${possessive(p.name)} stars for the last ${plural(vals.length, 'word', 'words')}, oldest to newest: ${vals.map((v) => v.stars).join(', ')} out of 6.`,
    },
    h('figcaption', h('b', 'Stars per word'), h('span', `Last ${plural(vals.length, 'word', 'words')} · most is 6`)),
    h('div.chart-area', { 'aria-hidden': 'true' },
      h('div.y-axis', h('span', { style: { top: `${panel ? 6 : 4}px` } }, '6'), h('span', { style: { top: `${panel ? 78 : 58}px` } }, '3'), h('span', { style: { bottom: '-8px' } }, '0')),
      h('div.plot',
        h('div.gl', { style: { top: `${panel ? 16 : 12}px` } }), h('div.gl', { style: { top: `${panel ? 88 : 66}px` } }), h('div.base'),
        h('div.bars', vals.map((v, i) => h('div.bar', { title: `${v.word}: ${v.solved ? plural(v.stars, 'star', 'stars') : 'not found'}` },
          h('span.v', { style: { opacity: (i === firstMax || i === vals.length - 1) ? 1 : 0 } }, v.stars),
          h('span.b', { style: { height: `${v.stars * unit}px` } }),
          h('span.z', { style: { opacity: v.stars === 0 ? 1 : 0 } })))))),
    h('div.x-axis', { 'aria-hidden': 'true' }, h('span', 'Older'), h('span', 'Newest')));
  } else {
    chart = h('div.card.flat.empty', h('p', `${p.name} hasn’t guessed any words yet.`));
  }

  const recent = sum.recent.length > 0 && h('div.card.flat.recent',
    h('h2', 'Recent words'),
    sum.recent.map((e) => h('div.recent-row',
      h('span.nm', h('b', e.word), h('span', `${e.mode === 'solo' ? 'Solo' : `${possessive(name(e.setter))} word`} · ${dayText(e.t, now)}`)),
      h('span.result-pill', { class: e.solved ? '' : 'miss' }, e.solved ? `+${e.stars}` : missLabel))));

  if (panel) {
    return [head, stats, h('div.lb-panel-body', chart, recent || h('div'))];
  }
  return [
    head,
    rank && h('span.rank-badge', icon('trophy', 20), `Number ${rank} on the leaderboard`),
    stats, chart, recent,
  ];
}
