// Chess offline support: see shared/sw-core.js. Playing the computer works
// offline; the server (ratings, friends) is never cached.
// Bump VERSION whenever any file below changes. If you add a file, list it.

const GAME = 'chess';
const VERSION = '2026-12-24-01';
const BYPASS = (url) => url.pathname.startsWith('/chess/api/') || url.pathname.startsWith('/chess/ws/');

const FILES = [
  './', // the page itself; not './index.html', which the host redirects to './'
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/ai-worker.js',
  './js/shared/engine.js',
  './js/shared/names.js',
  './js/shared/rating.js',
  './js/vendor/chess.js',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  '../shared/ui.css',
  '../shared/ui.js',
  '../shared/fonts/nunito-latin-wght-normal.woff2',
  '../shared/offline.js',
];

importScripts('../shared/sw-core.js');
