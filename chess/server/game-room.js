import { Chess } from '../js/vendor/chess.js';
import { updateRating } from '../js/shared/rating.js';
import { randomName } from '../js/shared/names.js';
import { actingAs } from '../../account/server/index.js';

// One instance per PvP room. Holds the authoritative game state, relays moves
// between the two connected players in real time, and writes the final result
// (with rating updates) to D1 when the game ends.
//
// A player joins as a household user (checked against the session cookie,
// which comes with the WebSocket request) or as a guest. The game is rated
// only if both players are household users.
export class GameRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> { color, playerId, name }
    this.chess = new Chess();
    this.players = { w: null, b: null }; // { id, name }
    this.started = false;
    this.finished = false;
    this.outcome = null; // { result, reason, ratingInfo } once finished
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return;
    const saved = await this.state.storage.get('game');
    if (saved) {
      this.chess.loadPgn(saved.pgn || '');
      this.players = saved.players || { w: null, b: null };
      this.started = saved.started || false;
      this.finished = saved.finished || false;
      this.outcome = saved.outcome || null;
    }
    this.loaded = true;
  }

  async persist() {
    await this.state.storage.put('game', {
      pgn: this.chess.pgn(),
      players: this.players,
      started: this.started,
      finished: this.finished,
      outcome: this.outcome
    });
  }

  // Mirror the room into the D1 `games` table (keyed by room id) so each player
  // can find and resume it from the home screen. Best-effort: never block play.
  async persistGameRow({ result = null, ratings = null } = {}) {
    if (!this.roomId) return;
    const w = this.players.w;
    const b = this.players.b;
    const t = Date.now();
    try {
      await this.env.DB.prepare(
        `INSERT INTO games (id, mode, white_id, black_id, white_name, black_name, pgn, ply,
           result, white_rating_before, black_rating_before, white_rating_after, black_rating_after,
           created_at, updated_at, finished_at)
         VALUES (?, 'pvp', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           white_id = excluded.white_id, black_id = excluded.black_id,
           white_name = excluded.white_name, black_name = excluded.black_name,
           pgn = excluded.pgn, ply = excluded.ply,
           -- Never let an in-progress write (result/finished_at = NULL) clobber a
           -- completed game's result, e.g. when someone reconnects to a finished room.
           result = COALESCE(excluded.result, games.result),
           white_rating_before = COALESCE(excluded.white_rating_before, games.white_rating_before),
           black_rating_before = COALESCE(excluded.black_rating_before, games.black_rating_before),
           white_rating_after = COALESCE(excluded.white_rating_after, games.white_rating_after),
           black_rating_after = COALESCE(excluded.black_rating_after, games.black_rating_after),
           updated_at = excluded.updated_at,
           finished_at = COALESCE(excluded.finished_at, games.finished_at)`
      ).bind(
        this.roomId,
        w ? w.id : null, b ? b.id : null,
        w ? w.name : null, b ? b.name : null,
        this.chess.pgn(), this.chess.history().length, result,
        ratings ? ratings.white.before : null,
        ratings ? ratings.black.before : null,
        ratings ? ratings.white.after : null,
        ratings ? ratings.black.after : null,
        t, t, result ? t : null
      ).run();
    } catch {
      // Don't let a transient D1 hiccup interrupt the live game.
    }
  }

  async fetch(request) {
    await this.load();
    // The room id is the path segment after /ws/ (the site serves chess under
    // /chess/, so the full path is /chess/ws/<room>). Capture it so we can
    // mirror the game into D1 (for the player's "continue playing" list).
    if (!this.roomId) {
      const m = new URL(request.url).pathname.match(/\/ws\/([^/]+)/);
      if (m) this.roomId = decodeURIComponent(m[1]);
    }
    const upgrade = request.headers.get('Upgrade');
    if (upgrade !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') || crypto.randomUUID();
    let identity;
    // If that can't be checked, nobody is let in (the page tries again): they
    // could be asking for someone else's seat.
    try { identity = await actingAs(request, this.env, playerId); } catch { return new Response('Try again in a moment', { status: 503 }); }
    if (identity.status === 'forbidden') return new Response('Sign in to play as this player', { status: 403 });
    const member = identity.status === 'member';
    const name = member ? identity.player.display_name : (String(url.searchParams.get('name') || '').slice(0, 24) || randomName());
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.handleSession(server, playerId, name, member);
    return new Response(null, { status: 101, webSocket: client });
  }

  handleSession(ws, playerId, name, member) {
    ws.accept();

    // Assign a color: first comer is white, second is black, others spectate.
    let color = null;
    if (!this.players.w) {
      this.players.w = { id: playerId, name, member };
      color = 'w';
    } else if (!this.players.b && this.players.w.id !== playerId) {
      this.players.b = { id: playerId, name, member };
      color = 'b';
    } else if (this.players.w.id === playerId) {
      color = 'w';
      Object.assign(this.players.w, { name, member });
    } else if (this.players.b && this.players.b.id === playerId) {
      color = 'b';
      Object.assign(this.players.b, { name, member });
    } else {
      color = 'spectator';
    }

    const session = { color, playerId, name };
    this.sessions.set(ws, session);

    if (this.players.w && this.players.b) this.started = true;
    this.persist();
    this.persistGameRow();

    // Send initial state to the newcomer.
    this.send(ws, {
      type: 'init',
      color,
      fen: this.chess.fen(),
      pgn: this.chess.pgn(),
      players: this.players,
      started: this.started,
      turn: this.chess.turn(),
      finished: this.finished,
      outcome: this.outcome
    });
    this.broadcastState();

    ws.addEventListener('message', (event) => this.onMessage(ws, event));
    ws.addEventListener('close', () => this.onClose(ws));
    ws.addEventListener('error', () => this.onClose(ws));
  }

  async onMessage(ws, event) {
    const session = this.sessions.get(ws);
    if (!session) return;
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }

    if (msg.type === 'move') {
      if (this.finished) return;
      // Only the player whose turn it is may move.
      if (session.color !== this.chess.turn()) {
        this.send(ws, { type: 'error', message: 'Not your turn' });
        return;
      }
      let result;
      try {
        result = this.chess.move({ from: msg.from, to: msg.to, promotion: msg.promotion || 'q' });
      } catch {
        result = null;
      }
      if (!result) {
        this.send(ws, { type: 'error', message: 'Illegal move' });
        return;
      }
      await this.persist();
      await this.persistGameRow();
      this.broadcast({
        type: 'move',
        move: result,
        fen: this.chess.fen(),
        pgn: this.chess.pgn(),
        turn: this.chess.turn()
      });
      if (this.chess.isGameOver()) {
        await this.finishGame();
      }
    }

    if (msg.type === 'resign') {
      // Only the two players, not someone watching, and only once both are here.
      if (this.finished || !this.started || !['w', 'b'].includes(session.color)) return;
      const winner = session.color === 'w' ? '0-1' : '1-0';
      await this.finishGame(winner, 'resignation');
    }

    if (msg.type === 'chat') {
      this.broadcast({ type: 'chat', name: session.name, text: String(msg.text).slice(0, 200) });
    }
  }

  async finishGame(forcedResult, reason) {
    if (this.finished) return;
    this.finished = true;

    let result = forcedResult;
    if (!result) {
      if (this.chess.isCheckmate()) result = this.chess.turn() === 'w' ? '0-1' : '1-0';
      else result = '1/2-1/2';
    }
    this.outcome = { result, reason: reason || (this.chess.isCheckmate() ? 'checkmate' : 'draw'), ratingInfo: null };
    await this.persist();

    // Update ratings in D1, only if both players are household users.
    const w = this.players.w;
    const b = this.players.b;
    let ratingInfo = null;
    if (w && b && w.id !== b.id && w.member && b.member) {
      // The game still ends if this fails; only the ratings are missed.
      try { ratingInfo = await this.updateRatings(w.id, b.id, result); } catch { /* the database is down */ }
      this.outcome.ratingInfo = ratingInfo;
      await this.persist();
    }
    await this.persistGameRow({ result, ratings: ratingInfo });

    this.broadcast({
      type: 'gameover',
      ...this.outcome,
      pgn: this.chess.pgn()
    });
  }

  async updateRatings(whiteId, blackId, result) {
    const env = this.env;
    const white = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(whiteId).first();
    const black = await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(blackId).first();
    if (!white || !black) return null;

    const whiteScore = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
    const blackScore = 1 - whiteScore;

    const wUpd = updateRating(white, black.rating, whiteScore);
    const bUpd = updateRating(black, white.rating, blackScore);
    const t = Date.now();

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE players SET rating = ?, rd = ?, games_played = games_played + 1,
          wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ? WHERE id = ?`
      ).bind(wUpd.rating, wUpd.rd, whiteScore === 1 ? 1 : 0, whiteScore === 0 ? 1 : 0,
        whiteScore === 0.5 ? 1 : 0, t, whiteId),
      env.DB.prepare(
        `UPDATE players SET rating = ?, rd = ?, games_played = games_played + 1,
          wins = wins + ?, losses = losses + ?, draws = draws + ?, updated_at = ? WHERE id = ?`
      ).bind(bUpd.rating, bUpd.rd, blackScore === 1 ? 1 : 0, blackScore === 0 ? 1 : 0,
        blackScore === 0.5 ? 1 : 0, t, blackId)
    ]);
    // The games row itself is written by persistGameRow() in finishGame().

    return {
      white: { id: whiteId, before: white.rating, after: wUpd.rating },
      black: { id: blackId, before: black.rating, after: bUpd.rating }
    };
  }

  onClose(ws) {
    this.sessions.delete(ws);
    this.broadcastState();
  }

  broadcastState() {
    const present = { w: false, b: false };
    for (const s of this.sessions.values()) {
      if (s.color === 'w') present.w = true;
      if (s.color === 'b') present.b = true;
    }
    this.broadcast({
      type: 'presence',
      players: this.players,
      connected: present,
      started: this.started
    });
  }

  send(ws, obj) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }

  broadcast(obj) {
    const data = JSON.stringify(obj);
    for (const ws of this.sessions.keys()) {
      try { ws.send(data); } catch { this.sessions.delete(ws); }
    }
  }
}
