import { updateRating, DEFAULT_RATING } from '../js/shared/rating.js';
import { randomName } from '../js/shared/names.js';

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

async function ensurePlayer(env, id, name) {
  let row = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first();
  if (!row) {
    const t = now();
    await env.DB.prepare(
      `INSERT INTO players (id, display_name, rating, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(id, name || randomName(), DEFAULT_RATING, t, t).run();
    row = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first();
  } else if (name && name !== row.display_name) {
    await env.DB.prepare('UPDATE players SET display_name = ?, updated_at = ? WHERE id = ?')
      .bind(name, now(), id).run();
    row.display_name = name;
  }
  return row;
}

// ---- API router ------------------------------------------------------------

async function handleApi(request, env, path) {

  // Create or fetch a player profile by device token.
  if (path === '/player' && request.method === 'POST') {
    const body = await request.json();
    const id = body.id || uuid();
    const player = await ensurePlayer(env, id, body.name);
    return json({ player });
  }

  if (path.startsWith('/player/') && request.method === 'GET') {
    const id = path.split('/')[2];
    const player = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first();
    if (!player) return json({ error: 'not found' }, 404);
    return json({ player });
  }

  // In-progress games a player can resume.
  if (path.startsWith('/games/active/') && request.method === 'GET') {
    const id = path.split('/')[3];
    const { results } = await env.DB.prepare(
      `SELECT id, mode, white_id, black_id, white_name, black_name, ai_level, pgn, created_at, updated_at
       FROM games WHERE (white_id = ? OR black_id = ?) AND result IS NULL
       ORDER BY updated_at DESC LIMIT 20`
    ).bind(id, id).all();
    return json({ games: results });
  }

  // Save (upsert) the progress of an in-progress AI game so it can be resumed.
  if (path === '/game/save' && request.method === 'POST') {
    const b = await request.json(); // { gameId, playerId, playerName, playerColor, aiLevel, pgn, ply }
    await ensurePlayer(env, b.playerId, b.playerName);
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
    const { results } = await env.DB.prepare(
      `SELECT * FROM games WHERE (white_id = ? OR black_id = ?) AND result IS NOT NULL
       ORDER BY finished_at DESC LIMIT 20`
    ).bind(id, id).all();
    return json({ games: results });
  }

  // Leaderboard.
  if (path === '/leaderboard' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT id, display_name, rating, games_played, wins, losses, draws
       FROM players WHERE games_played > 0 ORDER BY rating DESC LIMIT 25`
    ).all();
    return json({ leaderboard: results });
  }

  // Report the result of a finished AI game and update the player's rating.
  if (path === '/game/ai/finish' && request.method === 'POST') {
    const body = await request.json(); // { playerId, playerColor, result, aiLevel, pgn }
    const player = await ensurePlayer(env, body.playerId, body.playerName);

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
  if (path === '/room' && request.method === 'POST') {
    const body = await request.json();
    await ensurePlayer(env, body.playerId, body.playerName);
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
