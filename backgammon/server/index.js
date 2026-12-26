// Backgammon's server side: ratings, history and the leaderboard (in D1),
// and live games with a friend (one Durable Object per game, see room.js).
// The site's Worker (worker.js) calls this for /backgammon/api/… and
// /backgammon/ws/… requests.

import { updateRating } from '../../chess/js/shared/rating.js';
import { ensurePlayer, ensureSchema, getPlayer, recordFor } from './db.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const KINDS = new Set(['single', 'gammon', 'backgammon', 'drop', 'resign']);
const cleanName = (n) => (typeof n === 'string' ? n.trim().slice(0, 24) : '') || null;
const isId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id);

async function handleApi(request, env, path) {
  await ensureSchema(env);

  // Create or fetch a player. `name` is only sent when they rename themselves.
  if (path === '/player' && request.method === 'POST') {
    const b = await request.json();
    if (!isId(b.id)) return json({ error: 'bad id' }, 400);
    return json({ player: await ensurePlayer(env, b.id, cleanName(b.name)) });
  }

  if (path === '/leaderboard' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT p.id, p.display_name, r.rating, r.games_played, r.wins, r.losses
       FROM bg_ratings r JOIN players p ON p.id = r.player_id
       WHERE r.games_played > 0 ORDER BY r.rating DESC LIMIT 25`
    ).all();
    return json({ leaderboard: results });
  }

  // Games with friends still in progress, to rejoin from the home screen.
  let m = path.match(/^\/games\/active\/([\w-]+)$/);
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
    const b = await request.json(); // { gameId, playerId, playerName?, playerSide, won, points, kind, cube, turns, level }
    if (!isId(b.gameId) || !isId(b.playerId)) return json({ error: 'bad id' }, 400);
    const player = await ensurePlayer(env, b.playerId, null);
    const won = !!b.won;
    const points = Math.min(192, Math.max(1, Math.floor(Number(b.points)) || 1));
    const kind = KINDS.has(b.kind) ? b.kind : 'single';
    const side = b.playerSide === 1 ? 1 : 0;
    const upd = updateRating(player, player.rating, won ? 1 : 0);
    const t = Date.now();
    const ids = side === 0 ? [player.id, null] : [null, player.id];
    const names = side === 0 ? [player.display_name, 'Computer'] : ['Computer', player.display_name];
    const res = await env.DB.prepare(
      `INSERT INTO bg_games (id, mode, p0_id, p1_id, p0_name, p1_name, level, winner, kind, points, cube, turns,
         p0_before, p1_before, p0_after, p1_after, created_at, updated_at, finished_at)
       VALUES (?, 'ai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    ).bind(
      b.gameId, ids[0], ids[1], names[0], names[1], Math.floor(Number(b.level)) || null,
      won ? side : 1 - side, kind, points, b.cube ? 1 : 0, Math.floor(Number(b.turns)) || 0,
      player.rating, player.rating, upd.rating, upd.rating, t, t, t
    ).run();
    if (res.meta && res.meta.changes > 0) {
      await recordFor(env, player.id, { rating: upd.rating, rd: upd.rd, won, points }).run();
    }
    return json({ player: await getPlayer(env, player.id) });
  }

  // A new game with a friend. Returns the id used in the link.
  if (path === '/room' && request.method === 'POST') {
    const b = await request.json();
    if (!isId(b.playerId)) return json({ error: 'bad id' }, 400);
    await ensurePlayer(env, b.playerId, null);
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
