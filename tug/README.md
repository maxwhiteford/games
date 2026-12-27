# Tug of War

A maths game for primary school children. Get your sum right and your monster pulls the rope.
Play the computer (Buddy), or a friend on the same phone, taking turns. Each player picks their own sums, so one can practise the 7 times table against another doing adding up to 10.

## The rules

- Right first time is a full pull. Right on the second go, after a hint, is half a pull. Wrong twice shows the answer, and the rope stays put.
- Three right first time in a row is a super pull: twice as far.
- Pull the ribbon to your flag (three full pulls ahead) to win, or be ahead after 8 turns each. If it's level then, whoever is ahead after the next round wins.

## How the sums adjust

- Each player has a level from 0 to 1. It goes up a little when they are right first time and down more when they are not, and each new sum is about as hard as the level says, within the sums they chose.
- Someone more than a pull ahead gets slightly harder sums, and someone more than a pull behind slightly easier ones.
- A sum someone gets wrong comes back later in the game, and now and then in later games until they get it right first time.
- Buddy gets sums right a bit less often than the child has lately, so the child wins most games but not all of them. `tests/balance.test.mjs` plays thousands of games to check this: aim for about 7 to 9 wins in 10. Run it after changing any rule.

## How it is built

- Plain HTML, CSS and JavaScript modules. There is no build step.
- `js/engine.js` holds the rules, sums and hints: pure functions with no screen code. `js/art.js` draws the pictures, and `js/app.js` has the screens and runs a game.
- `js/store.js` saves each household player's sums, levels and mistakes on this device, under `u.<player id>.tug.v1.`. In a game between two players, both are saved. A guest saves nothing. A game in progress is not saved. When the household is signed in, all of it follows each player to their other devices (see `../account/README.md`).
- Offline play comes from the site's one service worker, `/sw.js`.

## Changing a file

Bump Tug of War's `version` in the site's `/sw.js` every time any file changes, and list any new file there. The site's `npm test` checks the list.

## Tests

From this folder:

    npm test          # rules, balance and saving
    npm run e2e       # plays the game in a real browser (Playwright and Chromium), including offline

## Fonts

Fredoka and Nunito are under the SIL Open Font License. See `fonts/OFL-*.txt`.
