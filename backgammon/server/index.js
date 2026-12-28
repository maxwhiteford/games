// Backgammon's server side: ratings, history and the leaderboard (in D1),
// and live games with a friend (one Durable Object per game, see room.js).
//
// As in Chess, only a household's own users change ratings or keep games on
// the server (account/server). Everyone else plays as a guest.
// The site's Worker (worker.js) calls this for /backgammon/api/… and
// /backgammon/ws/… requests.

import { updateRating } from '../../chess/js/shared/rating.js';
import { ensurePlayer, ensureSchema, getPlayer, recordFor } from './db.js';
import { checkGame } from './check.js';
import { actingAs, getSession, ensureSchema as ensureAccounts } from '../../account/server/index.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
// Games sent by a page from before logs were sent (28 December 2026), such as
// one waiting on a device that was offline, are still taken until this day.
const LOGS_NEEDED = Date.UTC(2027, 0, 25);
const KINDS = new Set(['single', 'gammon', 'backgammon', 'drop', 'resign']);
const forbidden = () => json({ error: 'Sign in to the household this player belongs to.' }, 403);
const isId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

async function handleApi(request, env, path) {
  await ensureSchema(env);
  await ensureAccounts(env);

  // A household user's backgammon rating and record. Guests have none here.
  if (path === '/player' && request.method === 'POST') {
    const b = await request.json();
    if (!isId(b.id)) return json({ error: 'bad id' }, 400);
    const w = await actingAs(request, env, b.id);
    if (w.status === 'forbidden') return forbidden();
    return json({ player: w.status === 'member' ? await ensurePlayer(env, b.id) : null, guest: w.status === 'guest' });
  }

  // Household users who have played, by name only. ?household=1 lists the
  // signed-in household's users instead.
  if (path === '/leaderboard' && request.method === 'GET') {
    if (new URL(request.url).searchParams.get('household')) {
      const session = await getSession(request, env);
      if (!session) return json({ leaderboard: [] });
      const { results } = await env.DB.prepare(
        `SELECT p.id, p.display_name, COALESCE(r.rating, 800) AS rating, COALESCE(r.games_played, 0) AS games_played,
           COALESCE(r.wins, 0) AS wins, COALESCE(r.losses, 0) AS losses
         FROM players p LEFT JOIN bg_ratings r ON r.player_id = p.id
         WHERE p.household_id = ? AND p.deleted_at IS NULL ORDER BY rating DESC`
      ).bind(session.household.id).all();
      return json({ leaderboard: results });
    }
    const { results } = await env.DB.prepare(
      `SELECT p.id, p.display_name, r.rating, r.games_played, r.wins, r.losses
       FROM bg_ratings r JOIN players p ON p.id = r.player_id
       WHERE r.games_played > 0 AND p.household_id IS NOT NULL AND p.deleted_at IS NULL
       ORDER BY r.rating DESC LIMIT 25`
    ).all();
    return json({ leaderboard: results });
  }

  // A player's games: only for the player's own household.
  let m = path.match(/^\/games\/(?:active\/)?([\w-]+)$/);
  if (m && request.method === 'GET') {
    const w = await actingAs(request, env, m[1]);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ games: [] });
  }

  // Games with friends still in progress, to rejoin from the home screen.
  m = path.match(/^\/games\/active\/([\w-]+)$/);
  if (m && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, p0_id, p1_id, p0_name, p1_name, turns, updated_at FROM bg_games
       WHERE mode = 'pvp' AND finished_at IS NULL AND (p0_id = ?1 OR p1_id = ?1)
       ORDER BY updated_at DESC LIMIT 10`
    ).bind(m[1]).all();
    return json({ games: results });
  }

  m = path.match(/^\/games\/([\w-]+)$/);
  if (m && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT * FROM bg_games WHERE finished_at IS NOT NULL AND (p0_id = ?1 OR p1_id = ?1)
       ORDER BY finished_at DESC LIMIT 20`
    ).bind(m[1]).all();
    return json({ games: results });
  }

  // A finished game against the computer. The computer counts as an
  // opponent of the player's own rating, as in Chess. Sending the same game
  // twice (two tabs, a retry after going offline) only counts it once.
  if (path === '/game/ai/finish' && request.method === 'POST') {
    const b = await request.json(); // { gameId, playerId, playerSide, cube, level, log }, and from older pages { won, points, kind, turns }
    if (!isId(b.gameId) || !isId(b.playerId)) return json({ error: 'bad id' }, 400);
    const w = await actingAs(request, env, b.playerId);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ player: null, guest: true });
    const side = b.playerSide === 1 ? 1 : 0;
    let won = !!b.won;
    let points = Math.min(192, Math.max(1, Math.floor(Number(b.points)) || 1));
    let kind = KINDS.has(b.kind) ? b.kind : 'single';
    let turns = Math.floor(Number(b.turns)) || 0;
    if (b.log !== undefined || Date.now() >= LOGS_NEEDED) {
      const g = checkGame({ log: b.log, cube: b.cube, side });
      if (!g) return json({ error: 'That game could not be checked, so it is not rated.' }, 422);
      won = g.winner === side;
      points = g.points;
      kind = typeof g.kind === 'number' ? ['', 'single', 'gammon', 'backgammon'][g.kind] : g.kind;
      turns = g.log.filter((e) => e.type === 'move').length;
    }
    const player = await ensurePlayer(env, b.playerId);
    const upd = updateRating(player, player.rating, won ? 1 : 0);
    const t = Date.now();
    const ids = side === 0 ? [player.id, null] : [null, player.id];
    const names = side === 0 ? [player.display_name, 'Computer'] : ['Computer', player.display_name];
    const saveGame = env.DB.prepare(
      `INSERT INTO bg_games (id, mode, p0_id, p1_id, p0_name, p1_name, level, winner, kind, points, cube, turns,
         p0_before, p1_before, p0_after, p1_after, created_at, updated_at, finished_at)
       VALUES (?, 'ai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    ).bind(
      b.gameId, ids[0], ids[1], names[0], names[1], Math.floor(Number(b.level)) || null,
      won ? side : 1 - side, kind, points, b.cube ? 1 : 0, turns,
      player.rating, player.rating, upd.rating, upd.rating, t, t, t
    );
    await env.DB.batch([recordFor(env, player.id, { rating: upd.rating, rd: upd.rd, won, points }, b.gameId), saveGame]);
    return json({ player: await getPlayer(env, player.id) });
  }

  // A finished game between two of the signed-in household's players on one
  // device. It counts towards both ratings, as a game online would. Sending
  // the same game twice only counts it once.
  if (path === '/game/local/finish' && request.method === 'POST') {
    const b = await request.json(); // { gameId, players: [id, id], winner, points, kind, cube, turns }
    const ids = Array.isArray(b.players) ? b.players : [];
    if (!isId(b.gameId) || ids.length !== 2 || !ids.every(isId) || ids[0] === ids[1]) return json({ error: 'bad players' }, 400);
    const session = await getSession(request, env);
    if (!session) return forbidden();
    for (const id of ids) {
      if ((await actingAs(request, env, id, session)).status !== 'member') return forbidden();
    }
    const [pa, pb] = [await ensurePlayer(env, ids[0]), await ensurePlayer(env, ids[1])];
    const winner = b.winner === 1 ? 1 : 0;
    const sa = winner === 0 ? 1 : 0;
    const points = Math.min(192, Math.max(1, Math.floor(Number(b.points)) || 1));
    const kind = KINDS.has(b.kind) ? b.kind : 'single';
    const ua = updateRating(pa, pb.rating, sa);
    const ub = updateRating(pb, pa.rating, 1 - sa);
    const t = Date.now();
    const saveGame = env.DB.prepare(
      `INSERT INTO bg_games (id, mode, p0_id, p1_id, p0_name, p1_name, winner, kind, points, cube, turns,
         p0_before, p1_before, p0_after, p1_after, created_at, updated_at, finished_at)
       VALUES (?, 'local', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    ).bind(
      b.gameId, pa.id, pb.id, pa.display_name, pb.display_name, winner, kind, points, b.cube ? 1 : 0,
      Math.floor(Number(b.turns)) || 0, pa.rating, pb.rating, ua.rating, ub.rating, t, t, t
    );
    await env.DB.batch([
      recordFor(env, pa.id, { rating: ua.rating, rd: ua.rd, won: sa === 1, points }, b.gameId),
      recordFor(env, pb.id, { rating: ub.rating, rd: ub.rd, won: sa === 0, points }, b.gameId),
      saveGame,
    ]);
    // Each player's rating now, and before this game (as the server saw it).
    const row = await env.DB.prepare('SELECT p0_before, p1_before FROM bg_games WHERE id = ?').bind(b.gameId).first();
    const now = [await getPlayer(env, pa.id), await getPlayer(env, pb.id)];
    return json({ players: now.map((p, i) => ({ ...p, before: i ? row.p1_before : row.p0_before })) });
  }

  // A new game with a friend. Returns the id used in the link. Anyone can,
  // guests included: who is playing is checked when they join.
  if (path === '/room' && request.method === 'POST') {
    return json({ roomId: crypto.randomUUID().slice(0, 8) });
  }

  return json({ error: 'not found' }, 404);
}

export async function handleBackgammon(request, env) {
  const url = new URL(request.url);
  const ws = url.pathname.match(/^\/backgammon\/ws\/([\w-]{1,40})$/);
  if (ws) {
    const stub = env.BG_ROOM.get(env.BG_ROOM.idFromName(ws[1]));
    return stub.fetch(request);
  }
  if (url.pathname.startsWith('/backgammon/api/')) {
    try {
      return await handleApi(request, env, url.pathname.slice('/backgammon/api'.length));
    } catch (err) {
      return json({ error: String((err && err.message) || err) }, 500);
    }
  }
  return null;
}

export { BackgammonRoom } from './room.js';
