// Saves every game on the site for offline play, whichever one is opened first.
//
// Each game keeps its own service worker in its own folder (see sw-core.js),
// and a page normally only registers its own. Once a page's own worker is
// running, this registers all the others too. Each one then downloads its
// game's files in the background, so every game opens with no connection.
//
// Registering a worker that is already installed just checks it for updates,
// so this also keeps every game up to date. A game with no page open switches
// to its new version straight away; an open game offers its usual "Update".
//
// Hangman and Drawing load this with a dynamic import, so they never depend
// on it: if it cannot load, they still work and save themselves.

// Every game's folder, relative to the site root. The hub is ''.
export const GAMES = ['', 'sudoku/', 'nonogram/', 'chess/', 'hangman/', 'drawing/'];

const ROOT = new URL('../', import.meta.url);

let started = false;

// ownReg: the page's own registration. The others wait until it is active, so
// the game in front of the player gets the connection first.
export async function saveAllGames(ownReg) {
  if (started || !('serviceWorker' in navigator)) return;
  started = true;
  if (ownReg) await whenActive(ownReg);
  for (const dir of GAMES) {
    const scope = new URL(dir, ROOT).href;
    if (ownReg && ownReg.scope === scope) continue;
    try {
      const reg = await navigator.serviceWorker.register(new URL('sw.js', scope).href, { scope });
      // One at a time: wait for this game to finish saving before the next.
      await whenActive(reg);
    } catch { /* offline or blocked: try again next time a page opens */ }
  }
}

// Resolves once a registration has a running worker; rejects if its download
// fails.
export function whenActive(reg) {
  if (reg.active) return Promise.resolve(reg);
  const w = reg.installing || reg.waiting;
  if (!w) return Promise.resolve(reg);
  return new Promise((resolve, reject) => {
    w.addEventListener('statechange', () => {
      if (w.state === 'activated') resolve(reg);
      else if (w.state === 'redundant') reject(new Error('install failed'));
    });
  });
}
