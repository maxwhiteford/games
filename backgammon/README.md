# Backgammon

Backgammon for ages 10 and up, at `/backgammon/` on the games site.

- **Play the computer.** It plays at your rating, from level 1 to 6, as in Chess: win and it gets stronger. Works offline; the result is added to your rating when you are next online.
- **Two players, this device.** Two people take turns on one phone or tablet. Each seat is one of the household's players or someone else, by name. A game between two of the household's players, on a signed-in device, **counts towards both their ratings**; with anyone else it isn't rated. The device keeps a running score (points) for each pair of names. Games can be resumed, and work offline (a rated result is sent once back online).
- **Play a friend online.** You get a link to send; the first person to open it plays you live on their own device. Rated when both players are signed in to a household. The server rolls the dice and checks every move, so neither player can cheat.
- **How to play.** An illustrated guide (`js/guide.js`) for people who have never played: the board, moving, doubles, hitting, the bar, blocking, bearing off, scoring, the cube, and tips.
- **The doubling cube** is optional, chosen when a game starts (off by default). Games are single games: a win scores 1, a gammon 2 and a backgammon 3, times the cube.
- **Help while playing.** Tapping a checker shows where it can go, and only legal moves are allowed. Undo works until you tap Done. Against the computer and on one device, the light bulb plays the best move for you.

## Players and ratings

The player is the household's current player (see `../account/README.md`), with a backgammon rating separate from their chess one. Signed in to a household, the rating is kept on the server and games with friends online are rated. Signed out, the rating is kept on the device and games online are unrated.

Ratings are separate (the `bg_ratings` table): everyone starts at 800, and the Elo maths is Chess's (`chess/js/shared/rating.js`). Against the computer, it counts as an opponent of your own rating, as in Chess. The server plays each game through again to check it could have been played and ended that way (`server/check.js`), so a made-up win isn't rated. It can't tell who chose the moves, or that the dice were fair, as they are rolled in the browser. Until 25 January 2027 it still takes results without the moves, from pages opened before they were sent. Only wins and losses change ratings; points (gammons, the cube) are kept in the history and totals.

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The app: home screen, the three kinds of game and the game screen. Uses the site's shared 10+ style (`../shared/`). |
| `js/engine.js` | The rules, with no DOM: legal moves (all dice must be used; if only one can, the larger), hitting, the bar, bearing off, gammons, the cube, and a whole game's state. Used by the page, the computer and the server. |
| `js/ai.js`, `js/ai-worker.js` | The computer player: a hand-tuned evaluation (pips, made points, blots and the shots at them, primes, the bar), with a look at every reply at the top two levels and the usual opening moves from level 4. Runs in a Web Worker. |
| `js/board.js` | Draws the board as SVG from either player's side. Also used for the guide's diagrams. |
| `js/guide.js` | How to play. |
| `server/index.js` | The API under `/backgammon/api/`, called from the site's `worker.js`. |
| `server/room.js` | The `BackgammonRoom` Durable Object: one per game with a friend, over a WebSocket at `/backgammon/ws/<room>`. |
| `server/db.js` | Backgammon's tables. They are created on first use, so deploying needs no extra step. `chess/migrations/0004_backgammon.sql` has the same SQL for the record. |
| `tests/` | `npm test`: the rules and the computer player. The site's `tests/site.e2e.mjs` plays all three kinds of game in a browser. |

`server/` is never served to browsers (see the site's `.assetsignore`). The site's one service worker, `/sw.js`, saves Backgammon with every other game: bump Backgammon's `version` there when any file changes.

## What is saved where

- **On the device** (`localStorage`, keys starting `backgammon.v1.`): the player, a game against the computer and a game on this device that are still in progress, the running scores of games on this device, and finished rated games waiting to be uploaded. Signed in, these follow the player to their other devices (see `../account/README.md`).
- **On the server** (D1): ratings, finished rated games (and games with friends still in progress, so they can be rejoined from the home screen) and the leaderboard.
