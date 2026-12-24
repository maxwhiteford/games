// Retired. The whole site now has one service worker, /sw.js, which saves
// every game. This file stays so that browsers still running this game's old
// worker replace it with this one, which removes itself and its saved files.
// It can be deleted once nobody is likely to have opened the old version
// (it was live from December 2026).

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('nonogram-')).map((k) => caches.delete(k)));
    await self.registration.unregister();
    // Reopen this game's pages, now through the site's worker or the network.
    const pages = await self.clients.matchAll({ type: 'window' });
    for (const page of pages) page.navigate(page.url).catch(() => {});
  })());
});
