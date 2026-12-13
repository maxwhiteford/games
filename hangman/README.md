# Hangman

A guess-the-word game for 8–10 year olds. Play on your own or pass one phone or tablet around with friends.
There are no accounts. Everything is saved in the browser on this device, and the game works offline once it has loaded.

## How it is built

- Plain HTML, CSS and JavaScript modules. There is no build step and nothing to install to run it.
- `js/engine.js`, `js/modes.js`, `js/stats.js` and `js/words.js` hold the rules. They are pure functions with no screen code.
- `js/store.js` saves to `localStorage`. Every key starts with `hangman.v1.`.
- `js/screens/` has one file per group of screens. `js/app.js` switches between screens and runs pass-and-play.
- `sw.js` saves every file for offline play. Its caches are named `hangman-…`.

## Changing a file

Bump `VERSION` in `sw.js` every time any file changes. Players then see "A new version of the game is ready" on the home screen.
If a new file is added, list it in `FILES` in `sw.js` too.

## Tests

From this folder:

    npm test          # rules, scoring, word lists and saving (Node 20+)
    npm run e2e       # real-browser run-throughs with Playwright and Chromium, including offline

## Fonts

Fredoka and Nunito are under the SIL Open Font License. See `fonts/OFL-*.txt`.
