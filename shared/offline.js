// Starts the site's one service worker (/sw.js), which saves every game for
// offline play. Every game's page calls this, the kids' games included.
//
//   startOffline({ onUpdate: (apply) => … })
//
// onUpdate is called when a new version of this page's game has been
// downloaded. Show the player an "Update" button that calls apply(): the page
// then reloads with the new version. A new version of a game that isn't open
// switches over by itself, with nothing to ask.

const ROOT = new URL('../', import.meta.url);

// Each game used to have its own worker. Their caches had these prefixes.
const OLD_CACHES = /^(sudoku|nonogram|chess|hangman|drawing)-/;

export function startOffline({ onUpdate } = {}) {
  if (!('serviceWorker' in navigator)) return;
  const start = async () => {
    try {
      const reg = await navigator.serviceWorker.register(new URL('sw.js', ROOT).href, { scope: ROOT.href });
      let accepted = false;
      const offer = async (worker) => {
        if (!(await affectsThisPage(worker))) return;
        onUpdate?.(() => { accepted = true; worker.postMessage({ type: 'SKIP_WAITING' }); });
      };
      // Only a worker replacing an older version is an update.
      if (reg.waiting && reg.active) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        const replacing = !!reg.active;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && replacing) offer(w);
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (accepted) location.reload();
      });
      reg.update().catch(() => {});
      await whenActive(reg);
      await removeOldWorkers(reg);
    } catch { /* offline support unavailable; the game still works online */ }
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

// Asks a new worker whether it changes this page's game. If it can't say,
// assume it does: an unneeded "Update" is better than a missing one.
function affectsThisPage(worker) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(true), 3000);
    channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data !== false); };
    worker.postMessage({ type: 'AFFECTS', url: location.href }, [channel.port2]);
  });
}

function whenActive(reg) {
  if (reg.active) return Promise.resolve();
  const w = reg.installing || reg.waiting;
  return new Promise((resolve, reject) => {
    w?.addEventListener('statechange', () => {
      if (w.state === 'activated') resolve();
      else if (w.state === 'redundant') reject(new Error('install failed'));
    });
  });
}

// Once the site's worker has saved everything, the games' old workers and
// their caches are no longer needed.
async function removeOldWorkers(reg) {
  for (const other of await navigator.serviceWorker.getRegistrations()) {
    if (other.scope !== reg.scope) await other.unregister();
  }
  for (const key of await caches.keys()) {
    if (OLD_CACHES.test(key)) await caches.delete(key);
  }
}
