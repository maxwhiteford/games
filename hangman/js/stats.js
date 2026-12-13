// Leaderboard and player history, worked out from the saved game record.
// Pure functions only.
//
// A log entry: { t, gameId, mode: 'solo'|'circle'|'boss', guesser, setter, word, clue, wrong, stars, solved }
// A game summary: { id, t, mode, players: [ids], rounds, scores: {id: stars}, winners: [ids] }

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function inPeriod(t, period, now) {
  return period !== 'week' || t >= now - WEEK_MS;
}

/** Streaks over solo entries in time order. */
export function soloStreaks(entries) {
  let current = 0;
  let best = 0;
  for (const e of [...entries].sort((a, b) => a.t - b.t)) {
    if (e.solved) { current += 1; best = Math.max(best, current); } else current = 0;
  }
  return { current, best };
}

export function leaderboard({ log, games, players, tab, period, now }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, { id, stars: 0, wins: 0, solved: 0, best: 0 });
    return rows.get(id);
  };
  const entries = log.filter((e) => inPeriod(e.t, period, now) && byId.has(e.guesser));
  if (tab === 'solo') {
    const solo = entries.filter((e) => e.mode === 'solo');
    const per = new Map();
    for (const e of solo) {
      if (!per.has(e.guesser)) per.set(e.guesser, []);
      per.get(e.guesser).push(e);
    }
    for (const [id, list] of per) {
      const r = row(id);
      r.best = soloStreaks(list).best;
      r.solved = list.filter((e) => e.solved).length;
      r.stars = list.reduce((a, e) => a + e.stars, 0);
    }
    return [...rows.values()]
      .sort((a, b) => b.best - a.best || b.solved - a.solved || name(byId, a).localeCompare(name(byId, b)))
      .map((r) => ({ ...r, player: byId.get(r.id) }));
  }
  for (const e of entries.filter((e) => e.mode !== 'solo')) {
    const r = row(e.guesser);
    r.stars += e.stars;
    if (e.solved) r.solved += 1;
  }
  for (const g of games.filter((g) => inPeriod(g.t, period, now))) {
    for (const id of g.winners) if (byId.has(id)) row(id).wins += 1;
  }
  return [...rows.values()]
    .sort((a, b) => b.stars - a.stars || b.wins - a.wins || name(byId, a).localeCompare(name(byId, b)))
    .map((r) => ({ ...r, player: byId.get(r.id) }));
}

function name(byId, r) {
  return byId.get(r.id)?.name || '';
}

export function playerSummary({ log, games, id }) {
  const mine = log.filter((e) => e.guesser === id).sort((a, b) => a.t - b.t);
  const solo = mine.filter((e) => e.mode === 'solo');
  const played = games.filter((g) => g.players.includes(id));
  const streaks = soloStreaks(solo);
  return {
    totalStars: mine.reduce((a, e) => a + e.stars, 0),
    wordsTried: mine.length,
    wordsSolved: mine.filter((e) => e.solved).length,
    gamesPlayed: played.length,
    gamesWon: played.filter((g) => g.winners.includes(id)).length,
    bestSoloStreak: streaks.best,
    currentSoloStreak: streaks.current,
    soloSolved: solo.filter((e) => e.solved).length,
    lastTen: mine.slice(-10).map((e) => ({ word: e.word, stars: e.stars, solved: e.solved })),
    recent: mine.slice(-5).reverse(),
    firstPlayed: mine.length ? mine[0].t : null,
  };
}

/** Where a player sits on the all-time friends leaderboard (1-based), or null. */
export function rankOf(args, id) {
  const rows = leaderboard({ ...args, tab: 'friends', period: 'all' });
  const i = rows.findIndex((r) => r.id === id);
  return i === -1 ? null : i + 1;
}
