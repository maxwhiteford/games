# Sudoku

Sudoku for ages 10 and up, at `/sudoku/` on the games site. Four levels: Easy, Medium, Hard and Expert. Everything is saved in the browser on this device, and the game works offline once it has loaded.

## How the puzzles are made

Every puzzle has exactly one answer, and can be solved by logic alone, without guessing.

- `js/grid.js` is a fast solver. It checks that a puzzle has exactly one solution.
- `js/logic.js` solves the way a person does, one technique at a time. It decides a puzzle's level from the hardest technique needed, and it writes the hints.
  - Easy: full house, hidden single and naked single.
  - Medium adds pointing, box/line and naked pairs.
  - Hard adds hidden pairs and naked and hidden triples.
  - Expert adds X-Wing, XY-Wing and Swordfish.
- `js/puzzles.js` holds 300 puzzles per level, made by `tools/make-puzzles.mjs`. Each time you play, `js/transform.js` relabels the digits and shuffles rows and columns, which keeps the level and the single answer but makes the puzzle look new.

Hints first point out any wrong numbers. Then they explain the next step a person could spot, and show the squares it involves.

## Files

- `js/game.js` holds the rules of play: moves, notes, undo and redo, hints and saving. It is pure functions, with no screen code.
- `js/app.js` is the screen: the board, number pad, menus and keyboard controls.
- Offline play comes from the site's one service worker, `/sw.js`. Bump Sudoku's `version` there when any file changes.

## Commands

From this folder:

    npm test          # solver, techniques, the puzzle bank and game rules (Node 20+)
    npm run puzzles   # make a new js/puzzles.js (takes about a minute)
