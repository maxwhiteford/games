# Hangman

A guess-the-word game for 8–10 year olds. Play on your own or pass one phone or tablet around with friends.
Everything is saved in the browser on this device, separately for each of the household's players, and the game works offline once it has loaded. When the household is signed in, it follows each player to their other devices (see `../account/README.md`). The household's players are offered as quick picks when playing with friends.

## How it is built

- Plain HTML, CSS and JavaScript modules. There is no build step and nothing to install to run it.
- `js/engine.js`, `js/modes.js`, `js/stats.js` and `js/words.js` hold the rules. They are pure functions with no screen code.
- `js/store.js` saves to `localStorage`. Every key starts with `hangman.v1.`.
- `js/screens/` has one file per group of screens. `js/app.js` switches between screens and runs pass-and-play.
- Offline play comes from the site's one service worker, `/sw.js`, which saves every game. Hangman's files are listed under `hangman` there, and saved in caches named `site-hangman-…`. `../shared/offline.js` starts it.

## Changing a file

Bump Hangman's `version` in the site's `/sw.js` every time any file changes. Players then see "A new version of the game is ready" on the home screen.
If a new file is added, list it under `hangman` in `/sw.js` too. The site's `npm test` checks that the list is complete.

## Tests

From this folder:

    npm test          # rules, scoring, word lists and saving (Node 20+)
    npm run e2e       # real-browser run-throughs with Playwright and Chromium, including offline

## Fonts

Fredoka and Nunito are under the SIL Open Font License. See `fonts/OFL-*.txt`.
