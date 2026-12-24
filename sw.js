// Offline support for the games hub (this page only). Each game has its own
// sw.js in its folder; see shared/sw-core.js.
// Bump VERSION whenever any file below changes.

const GAME = 'games';
const VERSION = '2026-12-24-01';
const APP_SHELL = false; // scope "/" covers the other games: only answer for the hub
// Chess talks to its server for ratings and friend games: never cache those.
const BYPASS = (url) => url.pathname.startsWith('/chess/api/') || url.pathname.startsWith('/chess/ws/');

const FILES = [
  './',
  './hub.css',
  './manifest.webmanifest',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './sudoku/icons/icon-192.png',
  './nonogram/icons/icon-192.png',
  './chess/icons/icon-192.png',
  './hangman/icons/icon-192.png',
  './drawing/icons/icon-192.png',
  './shared/ui.css',
  './shared/ui.js',
  './shared/fonts/nunito-latin-wght-normal.woff2',
  './shared/offline.js',
];

importScripts('./shared/sw-core.js');
