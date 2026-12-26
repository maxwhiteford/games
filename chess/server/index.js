// Chess's server side: ratings, history, the leaderboard and rooms for games
// with friends.
//
// Players are the users of household accounts (account/server). A request may
// act for a player only if that player is a user of the household it is
// signed in to. Anyone else plays as a guest: they can play, but nothing they
// do changes a rating or is kept on the server.

import { updateRating } from '../js/shared/rating.js';
import { actingAs, getSession, ensureSchema } from '../../account/server/index.js';

// ---- Helpers ---------------------------------------------------------------

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function uuid() {
  return crypto.randomUUID();
}

const now = () => Date.now();

// 'member' (a user of the signed-in household), 'guest' or 'forbidden'.
const who = (request, env, id) => actingAs(request, env, id);
const forbidden = () => json({ error: 'Sign in to the household this player belongs to.' }, 403);

// ---- API router ------------------------------------------------------------

async function handleApi(request, env, path) {

  // A household user's rating and record. Guests have none on the server.
  if (path === '/player' && request.method === 'POST') {
    const body = await request.json();
    const w = await who(request, env, body.id);
    if (w.status === 'forbidden') return forbidden();
    return json({ player: w.status === 'member' ? w.player : null, guest: w.status === 'guest' });
  }

  // In-progress games a player can resume.
  if (path.startsWith('/games/active/') && request.method === 'GET') {
    const id = path.split('/')[3];
    const w = await who(request, env, id);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ games: [] });
    const { results } = await env.DB.prepare(
      `SELECT id, mode, white_id, black_id, white_name, black_name, ai_level, pgn, created_at, updated_at
       FROM games WHERE (white_id = ? OR black_id = ?) AND result IS NULL
       ORDER BY updated_at DESC LIMIT 20`
    ).bind(id, id).all();
    return json({ games: results });
  }

  // Save (upsert) the progress of an in-progress AI game so it can be resumed.
  if (path === '/game/save' && request.method === 'POST') {
    const b = await request.json(); // { gameId, playerId, playerColor, aiLevel, pgn, ply }
    const w = await who(request, env, b.playerId);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ ok: false, guest: true });
    b.playerName = w.player.display_name;
    const t = now();
    const ply = Math.max(0, Math.floor(Number(b.ply)) || 0);
    const aiLevel = Math.max(1, Math.floor(Number(b.aiLevel)) || 1);
    const whiteId = b.playerColor === 'w' ? b.playerId : null;
    const blackId = b.playerColor === 'b' ? b.playerId : null;
    const whiteName = b.playerColor === 'w' ? (b.playerName || 'You') : 'Computer';
    const blackName = b.playerColor === 'b' ? (b.playerName || 'You') : 'Computer';
    // Only advance an in-progress game, and only when this save is at least as
    // far along as the stored one. This makes the saved PGN monotonic, so a
    // stale or post-finish save (e.g. the same game open in two tabs) can never
    // rewind the moves or overwrite a finished game.
    await env.DB.prepare(
      `INSERT INTO games (id, mode, white_id, black_id, white_name, black_name, ai_level, pgn, ply, result, created_at, updated_at)
       VALUES (?, 'ai', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
       ON CONFLICT(id) DO UPDATE SET pgn = excluded.pgn, ply = excluded.ply, updated_at = excluded.updated_at
         WHERE games.result IS NULL AND excluded.ply >= COALESCE(games.ply, -1)`
    ).bind(b.gameId, whiteId, blackId, whiteName, blackName, aiLevel, b.pgn || '', ply, t, t).run();
    return json({ ok: true });
  }

  // Recent games for a player.
  if (path.startsWith('/games/') && request.method === 'GET') {
    const id = path.split('/')[2];
    const w = await who(request, env, id);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ games: [] });
    const { results } = await env.DB.prepare(
      `SELECT * FROM games WHERE (white_id = ? OR black_id = ?) AND result IS NOT NULL
       ORDER BY finished_at DESC LIMIT 20`
    ).bind(id, id).all();
    return json({ games: results });
  }

  // Leaderboard: household users who have played, by name only.
  // ?household=1 lists the signed-in household's users instead.
  if (path === '/leaderboard' && request.method === 'GET') {
    const url = new URL(request.url);
    if (url.searchParams.get('household')) {
      const session = await getSession(request, env);
      if (!session) return json({ leaderboard: [] });
      const { results } = await env.DB.prepare(
        `SELECT id, display_name, rating, games_played, wins, losses, draws FROM players
         WHERE household_id = ? AND deleted_at IS NULL ORDER BY rating DESC`
      ).bind(session.household.id).all();
      return json({ leaderboard: results });
    }
    await ensureSchema(env);
    const { results } = await env.DB.prepare(
      `SELECT id, display_name, rating, games_played, wins, losses, draws
       FROM players WHERE games_played > 0 AND household_id IS NOT NULL AND deleted_at IS NULL
       ORDER BY rating DESC LIMIT 25`
    ).all();
    return json({ leaderboard: results });
  }

  // Report the result of a finished AI game and update the player's rating.
  if (path === '/game/ai/finish' && request.method === 'POST') {
    const body = await request.json(); // { playerId, playerColor, result, aiLevel, pgn }
    const w = await who(request, env, body.playerId);
    if (w.status === 'forbidden') return forbidden();
    if (w.status === 'guest') return json({ player: null, guest: true });
    const player = w.player;

    // Score from the human player's perspective.
    let score;
    if (body.result === '1/2-1/2') score = 0.5;
    else if (
      (body.result === '1-0' && body.playerColor === 'w') ||
      (body.result === '0-1' && body.playerColor === 'b')
    ) score = 1;
    else score = 0;

    // The AI is treated as an opponent rated equal to the player, so wins/losses
    // adjust the rating around the player's current strength.
    const opponentRating = player.rating;
    const upd = updateRating(player, opponentRating, score);

    const t = now();
    const gameId = body.gameId || uuid();
    const ply = Math.max(0, Math.floor(Number(body.ply)) || 0);
    const aiLevel = Math.max(1, Math.floor(Number(body.aiLevel)) || 1);

    // Record the finished game first, upserting by id so it updates the same
    // row that was being saved in-progress. The `WHERE games.result IS NULL`
    // guard means only the request that actually transitions the game to
    // finished writes — so a duplicate finish (e.g. the same game open in two
    // tabs) is a no-op here and, crucially, does not re-score the player below.
    const res = await env.DB.prepare(
      `INSERT INTO games (id, mode, white_id, black_id, white_name, black_name,
        ai_level, result, pgn, ply, white_rating_before, black_rating_before,
        white_rating_after, black_rating_after, created_at, updated_at, finished_at)
       VALUES (?, 'ai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         result = excluded.result, pgn = excluded.pgn, ply = excluded.ply,
         white_rating_before = excluded.white_rating_before,
         black_rating_before = excluded.black_rating_before,
         white_rating_after = excluded.white_rating_after,
         black_rating_after = excluded.black_rating_after,
         updated_at = excluded.updated_at, finished_at = excluded.finished_at
       WHERE games.result IS NULL`
    ).bind(
      gameId,
      body.playerColor === 'w' ? player.id : null,
      body.playerColor === 'b' ? player.id : null,
      body.playerColor === 'w' ? player.display_name : 'Computer',
      body.playerColor === 'b' ? player.display_name : 'Computer',
      aiLevel, body.result, body.pgn || '', ply,
      player.rating, player.rating, upd.rating, upd.rating, t, t, t
    ).run();

    // Already finished (duplicate finish) → don't score it again.
    if (!(res.meta && res.meta.changes > 0)) {
      const current = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(player.id).first();
      return json({ player: current || player });
    }

    await env.DB.prepare(
      `UPDATE players SET rating = ?, rd = ?, games_played = games_played + 1,
        wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      upd.rating, upd.rd,
      score === 1 ? 1 : 0,
      score === 0 ? 1 : 0,
      score === 0.5 ? 1 : 0,
      t, player.id
    ).run();

    return json({ player: { ...player, rating: upd.rating, rd: upd.rd } });
  }

  // Create a PvP room. Returns the room id (used to build a share link).
  // Anyone can, guests included: who is playing is checked when they join.
  if (path === '/room' && request.method === 'POST') {
    const roomId = uuid().slice(0, 8);
    return json({ roomId });
  }

  return json({ error: 'not found' }, 404);
}

// ---- Entry -----------------------------------------------------------------

// Chess is served under /chess/ on the games site. The site's Worker
// (worker.js at the repo root) calls this for every /chess/ request that is not
// a static file. Returns null for paths chess does not handle.
export async function handleChess(request, env) {
  const url = new URL(request.url);

  // WebSocket / state for a PvP room is handled by a Durable Object.
  const ws = url.pathname.match(/^\/chess\/ws\/([^/]+)/);
  if (ws) {
    const roomId = decodeURIComponent(ws[1]);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(roomId));
    return stub.fetch(request);
  }

  if (url.pathname.startsWith('/chess/api/')) {
    try {
      return await handleApi(request, env, url.pathname.slice('/chess/api'.length));
    } catch (err) {
      return json({ error: String(err && err.message || err) }, 500);
    }
  }

  return null;
}

export { GameRoom } from './game-room.js';
