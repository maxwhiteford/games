// Sudoku offline support: see shared/sw-core.js.
// Bump VERSION whenever any file below changes. If you add a file, list it.

const GAME = 'sudoku';
const VERSION = '2026-12-24-01';

const FILES = [
  './', // the page itself; not './index.html', which the host redirects to './'
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/game.js',
  './js/grid.js',
  './js/logic.js',
  './js/puzzles.js',
  './js/transform.js',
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
