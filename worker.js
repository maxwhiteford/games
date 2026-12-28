// The games site runs as one Cloudflare Worker with static assets.
//
// Every game is plain files in this folder, served straight from the asset
// store (see wrangler.toml). The Worker only runs for requests that do not
// match a file: the household accounts (/account/api/…), and the games with
// a server side: Chess and Backgammon (/<game>/api/… and /<game>/ws/…) and
// Word Tiles (/words/ws/…).

import { handleAccount } from './account/server/index.js';
import { handleChess } from './chess/server/index.js';
import { handleBackgammon } from './backgammon/server/index.js';
import { handleWords } from './words/server/index.js';

export { GameRoom } from './chess/server/index.js';
export { BackgammonRoom } from './backgammon/server/index.js';
export { WordsRoom } from './words/server/index.js';

// Files get their security headers from `_headers`. These are for the servers'
// replies, which are data and pictures, never pages.
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};
function secure(res) {
  if (res.status === 101) return res; // a WebSocket opening
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(HEADERS)) out.headers.set(name, value);
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/account/api/')) {
      return secure(await handleAccount(request, env));
    }

    if (url.pathname.startsWith('/chess/')) {
      const res = await handleChess(request, env);
      if (res) return secure(res);
    }

    if (url.pathname.startsWith('/backgammon/')) {
      const res = await handleBackgammon(request, env);
      if (res) return secure(res);
    }

    if (url.pathname.startsWith('/words/ws/')) {
      const res = await handleWords(request, env);
      if (res) return secure(res);
    }

    return env.ASSETS.fetch(request);
  }
};
