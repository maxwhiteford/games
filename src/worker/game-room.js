import { Chess } from 'chess.js';
import { updateRating } from '../shared/rating.js';

// One instance per PvP room. Holds the authoritative game state, relays moves
// between the two connected players in real time, and writes the final result
// (with rating updates) to D1 when the game ends.
export class GameRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> { color, playerId, name }
    this.chess = new Chess();
    this.players = { w: null, b: null }; // { id, name }
    this.started = false;
    this.finished = false;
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
    }
    this.loaded = true;
  }

  async persist() {
    await this.state.storage.put('game', {
      pgn: this.chess.pgn(),
      players: this.players,
      started: this.started,
      finished: this.finished
    });
  }

  async fetch(request) {
    await this.load();
    const upgrade = request.headers.get('Upgrade');
    if (upgrade !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.handleSession(server, request);
    return new Response(null, { status: 101, webSocket: client });
  }

  handleSession(ws, request) {
    ws.accept();
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') || crypto.randomUUID();
    const name = url.searchParams.get('name') || 'Anonymous Knight';

    // Assign a color: first comer is white, second is black, others spectate.
    let color = null;
    if (!this.players.w) {
      this.players.w = { id: playerId, name };
      color = 'w';
    } else if (!this.players.b && this.players.w.id !== playerId) {
      this.players.b = { id: playerId, name };
      color = 'b';
    } else if (this.players.w.id === playerId) {
      color = 'w';
    } else if (this.players.b && this.players.b.id === playerId) {
      color = 'b';
    } else {
      color = 'spectator';
    }

    const session = { color, playerId, name };
    this.sessions.set(ws, session);

    if (this.players.w && this.players.b) this.started = true;
    this.persist();

    // Send initial state to the newcomer.
    this.send(ws, {
      type: 'init',
      color,
      fen: this.chess.fen(),
      pgn: this.chess.pgn(),
      players: this.players,
      started: this.started,
      turn: this.chess.turn()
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
      if (this.finished) return;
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
    await this.persist();

    // Update ratings in D1 (only if both players are real and identified).
    const w = this.players.w;
    const b = this.players.b;
    let ratingInfo = null;
    if (w && b && w.id !== b.id) {
      ratingInfo = await this.updateRatings(w.id, b.id, result);
    }

    this.broadcast({
      type: 'gameover',
      result,
      reason: reason || (this.chess.isCheckmate() ? 'checkmate' : 'draw'),
      pgn: this.chess.pgn(),
      ratingInfo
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
        blackScore === 0.5 ? 1 : 0, t, blackId),
      env.DB.prepare(
        `INSERT INTO games (id, mode, white_id, black_id, white_name, black_name,
          result, pgn, white_rating_before, black_rating_before,
          white_rating_after, black_rating_after, created_at, finished_at)
         VALUES (?, 'pvp', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(crypto.randomUUID(), whiteId, blackId, white.display_name, black.display_name,
        result, this.chess.pgn(), white.rating, black.rating, wUpd.rating, bUpd.rating, t, t)
    ]);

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
