// One Durable Object per game with a friend. It holds the real game, rolls
// the dice (so neither player can cheat), checks every move with the same
// rules the page uses, and sends each change to both players. When the game
// ends it updates both ratings in D1.

import {
  newGame, rollOpening, roll, playTurn, offerDouble, takeDouble, dropDouble, resign, isGame,
} from '../js/engine.js';
import { updateRating } from '../../chess/js/shared/rating.js';
import { ensurePlayer, getPlayer, recordFor } from './db.js';
import { actingAs } from '../../account/server/index.js';

export class BackgammonRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> { side, playerId }
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return;
    const saved = await this.state.storage.get('room');
    if (saved && isGame(saved.game)) Object.assign(this, saved);
    this.loaded = true;
  }

  save() {
    return this.state.storage.put('room', {
      roomId: this.roomId, game: this.game, players: this.players, ratings: this.ratings || null, created: this.created,
    });
  }

  async fetch(request) {
    await this.load();
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const playerId = url.searchParams.get('playerId') || '';
    if (!/^[\w-]{8,64}$/.test(playerId)) return new Response('Bad player', { status: 400 });
    // A household user (checked against the session cookie) or a guest.
    let identity;
    // If that can't be checked, nobody is let in (the page tries again): they
    // could be asking for someone else's seat.
    try { identity = await actingAs(request, this.env, playerId); } catch { return new Response('Try again in a moment', { status: 503 }); }
    if (identity.status === 'forbidden') return new Response('Sign in to play as this player', { status: 403 });
    const guestName = String(url.searchParams.get('name') || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Guest';
    if (!this.game) {
      // The first to connect created the game, and chose whether to use the cube.
      this.roomId = url.pathname.split('/').pop();
      this.game = newGame({ cube: url.searchParams.get('cube') === '1' });
      this.players = [null, null];
      this.created = Date.now();
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    await this.join(server, playerId, identity.status === 'member', guestName);
    return new Response(null, { status: 101, webSocket: client });
  }

  async join(ws, playerId, member, guestName) {
    let side = this.players.findIndex((p) => p && p.id === playerId);
    if (side >= 0 && member && !this.players[side].member) {
      // A guest who has since signed in, with this player in their household.
      try {
        const p = await ensurePlayer(this.env, playerId);
        Object.assign(this.players[side], { name: p.display_name, rating: Math.round(p.rating), member: true });
      } catch { /* play on as before */ }
    }
    if (side < 0) {
      side = this.players.findIndex((p) => !p);
      if (side >= 0) {
        let p = null;
        if (member) { try { p = await ensurePlayer(this.env, playerId); } catch { /* D1 hiccup: play on */ } }
        this.players[side] = { id: playerId, name: p?.display_name || guestName, rating: p ? Math.round(p.rating) : null, member: !!p };
      } else side = -1; // a third person watches
    }
    this.sessions.set(ws, { side, playerId });
    ws.addEventListener('message', (e) => this.onMessage(ws, e).catch(() => this.send(ws, { type: 'error', message: 'Something went wrong.' })));
    ws.addEventListener('close', () => { this.sessions.delete(ws); this.broadcastState(); });
    ws.addEventListener('error', () => { this.sessions.delete(ws); this.broadcastState(); });

    // Both seats taken: roll to see who starts.
    if (this.game.phase === 'opening' && this.players[0] && this.players[1]) rollOpening(this.game);
    await this.save();
    await this.saveRow();
    this.send(ws, { type: 'hello', side });
    this.broadcastState();
  }

  async onMessage(ws, event) {
    const s = this.sessions.get(ws);
    if (!s || s.side < 0) return;
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    const g = this.game;
    if (g.phase === 'over' || !this.players[0] || !this.players[1]) return;
    const mine = g.turn === s.side;
    let event2 = null;
    try {
      if (msg.type === 'roll' && mine) {
        const r = roll(g);
        if (r.blocked) event2 = { type: 'blocked', side: s.side };
      } else if (msg.type === 'move' && mine && Array.isArray(msg.steps)) {
        playTurn(g, msg.steps.slice(0, 4).map((x) => ({ from: Number(x.from), die: Number(x.die) })));
      } else if (msg.type === 'double' && mine) {
        offerDouble(g);
      } else if (msg.type === 'take' && !mine && g.phase === 'doubled') {
        takeDouble(g);
      } else if (msg.type === 'drop' && !mine && g.phase === 'doubled') {
        dropDouble(g);
      } else if (msg.type === 'resign') {
        resign(g, s.side);
      } else {
        this.send(ws, { type: 'error', message: mine ? 'You can’t do that now.' : 'It’s not your turn.' });
        return;
      }
    } catch (err) {
      this.send(ws, { type: 'error', message: err.message });
      this.broadcastState();
      return;
    }
    if (g.phase === 'over') await this.finish();
    await this.save();
    await this.saveRow();
    this.broadcastState(event2);
  }

  async finish() {
    const g = this.game;
    const [a, b] = this.players;
    // Rated only between two household users.
    if (!a || !b || a.id === b.id || !a.member || !b.member) return;
    try {
      const pa = await getPlayer(this.env, a.id);
      const pb = await getPlayer(this.env, b.id);
      if (!pa || !pb) return;
      const sa = g.winner === 0 ? 1 : 0;
      const ua = updateRating(pa, pb.rating, sa);
      const ub = updateRating(pb, pa.rating, 1 - sa);
      await this.env.DB.batch([
        recordFor(this.env, a.id, { rating: ua.rating, rd: ua.rd, won: sa === 1, points: g.points }),
        recordFor(this.env, b.id, { rating: ub.rating, rd: ub.rd, won: sa === 0, points: g.points }),
      ]);
      this.ratings = [{ before: pa.rating, after: ua.rating }, { before: pb.rating, after: ub.rating }];
    } catch { /* the game still ends; only the ratings are missed */ }
  }

  // Mirrors the game into D1 so each player can rejoin it from the home screen.
  async saveRow() {
    const g = this.game;
    const [a, b] = this.players;
    const over = g.phase === 'over';
    const kind = over ? (typeof g.kind === 'number' ? ['', 'single', 'gammon', 'backgammon'][g.kind] : g.kind) : null;
    const t = Date.now();
    const r = this.ratings;
    try {
      await this.env.DB.prepare(
        `INSERT INTO bg_games (id, mode, p0_id, p1_id, p0_name, p1_name, winner, kind, points, cube, turns,
           p0_before, p1_before, p0_after, p1_after, created_at, updated_at, finished_at)
         VALUES (?, 'pvp', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET p0_id = excluded.p0_id, p1_id = excluded.p1_id,
           p0_name = excluded.p0_name, p1_name = excluded.p1_name,
           winner = COALESCE(bg_games.winner, excluded.winner), kind = COALESCE(bg_games.kind, excluded.kind),
           points = COALESCE(bg_games.points, excluded.points), turns = excluded.turns,
           p0_before = COALESCE(bg_games.p0_before, excluded.p0_before), p1_before = COALESCE(bg_games.p1_before, excluded.p1_before),
           p0_after = COALESCE(bg_games.p0_after, excluded.p0_after), p1_after = COALESCE(bg_games.p1_after, excluded.p1_after),
           updated_at = excluded.updated_at, finished_at = COALESCE(bg_games.finished_at, excluded.finished_at)`
      ).bind(
        this.roomId, a?.id ?? null, b?.id ?? null, a?.name ?? null, b?.name ?? null,
        over ? g.winner : null, kind, over ? g.points : null, g.cube.enabled ? 1 : 0,
        g.log.filter((e) => e.type === 'move').length,
        r ? r[0].before : null, r ? r[1].before : null, r ? r[0].after : null, r ? r[1].after : null,
        this.created || t, t, over ? t : null
      ).run();
    } catch { /* never interrupt the game for this */ }
  }

  broadcastState(event = null) {
    const connected = [false, false];
    for (const s of this.sessions.values()) if (s.side >= 0) connected[s.side] = true;
    this.broadcast({ type: 'state', game: this.game, players: this.players, connected, ratings: this.ratings || null, event });
  }

  send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch { /* gone */ } }

  broadcast(obj) {
    const data = JSON.stringify(obj);
    for (const ws of this.sessions.keys()) {
      try { ws.send(data); } catch { this.sessions.delete(ws); }
    }
  }
}
