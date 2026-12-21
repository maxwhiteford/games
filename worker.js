// The games site runs as one Cloudflare Worker with static assets.
//
// Every game is plain files in this folder, served straight from the asset
// store (see wrangler.toml). The Worker only runs for requests that do not
// match a file, which is where games with a server side hook in. Today that is
// just chess (/chess/api/… and /chess/ws/…).

import { handleChess } from './chess/server/index.js';

export { GameRoom } from './chess/server/index.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/chess/')) {
      const res = await handleChess(request, env);
      if (res) return res;
    }

    return env.ASSETS.fetch(request);
  }
};
