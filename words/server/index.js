// Word Tiles' server side: only the live games with a friend. The site's
// worker.js sends /words/ws/<room> here; each room is a Durable Object.

export { WordsRoom } from './room.js';

export async function handleWords(request, env) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/words\/ws\/([A-Za-z0-9]{6,32})$/);
  if (!m) return null;
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
  const stub = env.WORDS_ROOM.get(env.WORDS_ROOM.idFromName(m[1]));
  return stub.fetch(request);
}
