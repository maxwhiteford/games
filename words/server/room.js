// One Durable Object per online game of Word Tiles. It holds the real game,
// including the bag and both racks, so neither player can see the other's
// tiles or choose what they draw. Every play is checked against the same word
// list the page uses. Online games are not rated.

import { newGame, play, exchange, pass, resign, viewFor, parseWords } from '../js/engine.js';

let WORDS = null; // shared by every room in this isolate

async function words(env) {
  if (!WORDS) {
    const res = await env.ASSETS.fetch(new Request('https://assets.local/words/words.txt'));
    if (!res.ok) throw new Error('Word list missing');
    WORDS = parseWords(await res.text());
  }
  return WORDS;
}

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || 'Player';

export class WordsRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map(); // ws -> { seat, playerId }
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return;
    const saved = await this.state.storage.get('room');
    if (saved) Object.assign(this, saved);
    if (!this.players) this.players = [null, null];
    this.loaded = true;
  }

  save() {
    return this.state.storage.put('room', { game: this.game || null, players: this.players, created: this.created || Date.now() });
  }

  async fetch(request) {
    await this.load();
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') || '';
    if (!/^[\w-]{8,64}$/.test(playerId)) return new Response('Bad player', { status: 400 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    await this.join(server, playerId, cleanName(url.searchParams.get('name')));
    return new Response(null, { status: 101, webSocket: client });
  }

  async join(ws, playerId, name) {
    let seat = this.players.findIndex((p) => p && p.id === playerId);
    if (seat >= 0) this.players[seat].name = name;
    else {
      seat = this.players.findIndex((p) => !p);
      if (seat >= 0) this.players[seat] = { id: playerId, name };
    }
    this.sessions.set(ws, { seat, playerId });
    ws.addEventListener('message', (e) => this.onMessage(ws, e).catch(() => this.send(ws, { type: 'error', message: 'Something went wrong.' })));
    const gone = () => { this.sessions.delete(ws); this.broadcast(); };
    ws.addEventListener('close', gone);
    ws.addEventListener('error', gone);

    // Both seats taken: deal, and toss for who starts.
    if (!this.game && this.players[0] && this.players[1]) {
      this.game = newGame(this.players.map((p) => p.name));
      this.game.turn = crypto.getRandomValues(new Uint8Array(1))[0] & 1;
    }
    if (this.game) this.game.names = this.players.map((p) => p.name);
    await this.save();
    this.broadcast();
  }

  async onMessage(ws, event) {
    const s = this.sessions.get(ws);
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.type === 'ping') return this.send(ws, { type: 'pong' });
    const g = this.game;
    if (!s || s.seat < 0 || !g || g.phase !== 'play') return;
    const mine = g.turn === s.seat;
    try {
      if (msg.type === 'resign') resign(g, s.seat);
      else if (!mine) throw new Error('It’s not your turn.');
      else if (msg.type === 'play' && Array.isArray(msg.placements)) {
        const list = await words(this.env);
        const placements = msg.placements.slice(0, 7).map((p) => ({ i: Number(p.i), l: String(p.l), b: !!p.b }));
        play(g, placements, (w) => list.has(w));
      } else if (msg.type === 'swap' && Array.isArray(msg.letters)) exchange(g, msg.letters.slice(0, 7).map(String));
      else if (msg.type === 'pass') pass(g);
      else throw new Error('You can’t do that now.');
    } catch (err) {
      this.send(ws, { type: 'error', message: err.message });
      return;
    }
    await this.save();
    this.broadcast();
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* closed */ }
  }

  broadcast() {
    const connected = [0, 1].map((seat) => [...this.sessions.values()].some((s) => s.seat === seat));
    const players = this.players.map((p, i) => (p ? { name: p.name, connected: connected[i] } : null));
    for (const [ws, s] of this.sessions) {
      this.send(ws, { type: 'state', seat: s.seat, players, game: this.game ? viewFor(this.game, s.seat) : null });
    }
  }
}
