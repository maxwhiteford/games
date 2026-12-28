// Who may join, and end, an online game (chess/server/game-room.js and
// backgammon/server/room.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCookie } from '../server/auth.js';
import { GameRoom } from '../../chess/server/game-room.js';
import { BackgammonRoom } from '../../backgammon/server/room.js';

const state = () => {
  const saved = new Map();
  return { storage: { get: async (k) => saved.get(k), put: async (k, v) => { saved.set(k, v); } }, blockConcurrencyWhile: (fn) => fn() };
};
const brokenDatabase = { DB: { prepare() { throw new Error('database down'); }, batch() { throw new Error('database down'); } } };
const cookie = (value) => new Request('https://games.test/', { headers: { Cookie: value } });

test('a cookie that can’t be decoded counts as no cookie', () => {
  assert.equal(readCookie(cookie('games_session=%')), null);
  assert.equal(readCookie(cookie('a=1; games_session=abc_-9')), 'abc_-9');
  assert.equal(readCookie(cookie('a=1')), null);
});

for (const [name, Room, path] of [['Chess', GameRoom, 'chess'], ['Backgammon', BackgammonRoom, 'backgammon']]) {
  test(`${name}: nobody is let in while who they are can’t be checked`, async () => {
    const room = new Room(state(), brokenDatabase);
    const res = await room.fetch(new Request(`https://games.test/${path}/ws/room-1234?playerId=player-1234`, { headers: { Upgrade: 'websocket' } }));
    assert.equal(res.status, 503);
  });
}

test('Chess: only the two players can resign, and only once the game has started', async () => {
  const room = new GameRoom(state(), brokenDatabase);
  await room.load();
  const join = (color) => {
    const ws = { sent: [], send(m) { this.sent.push(JSON.parse(m)); } };
    room.sessions.set(ws, { color, playerId: `player-${color}`, name: color });
    return ws;
  };
  const resign = (ws) => room.onMessage(ws, { data: '{"type":"resign"}' });
  const white = join('w');
  room.players.w = { id: 'player-w', name: 'w', member: false };
  await resign(white);
  assert.equal(room.finished, false, 'nobody has joined yet');

  const black = join('b');
  const watching = join('spectator');
  room.players.b = { id: 'player-b', name: 'b', member: false };
  room.started = true;
  await resign(watching);
  assert.equal(room.finished, false, 'someone watching');

  await resign(black);
  assert.equal(room.finished, true);
  assert.equal(white.sent.at(-1).result, '1-0');
});
