# Chess

Chess for ages 10 and up, at `/chess/` on the games site. It used to be the separate Knight School Chess app; its history is kept in this folder.

- **Play the computer.** The computer plays at your rating. Win and it gets stronger. These games work offline. Finished games are uploaded, and your rating updated, when you are next online. If the server has a fault, the result waits and is sent again.
- **Play a friend.** You get a link to send. The first person to open it plays the other side, live on their own device.
- **Keyboard and switch control.** Tab goes to the board, the arrow keys move around it, and Enter or Space picks up a piece and puts it down.
- **Ratings.** Everyone starts at 800. The player is the household's current player (see `../account/README.md`). Signed in to a household, the rating is kept on the server, games with a friend who is also signed in are rated, and the player is on the leaderboard. Signed out, the player is a guest: the rating is kept on the device, so the computer still plays at their level, and games with friends are unrated.

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `js/app.js` | The app. It uses the site's shared 10+ style (`../shared/`). |
| `js/ai-worker.js` | Runs the computer player in a Web Worker, so the page stays responsive. |
| `tests/` | Unit tests for the computer player (`npm test`). The game's browser tests are in `../tests/`. |
| `js/shared/` | Code used by both the browser and the server: `engine.js` (the computer player), `rating.js` (ratings and computer strength) and `names.js` (random names for guests in games with friends). |
| `js/vendor/chess.js` | [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 (BSD 2-Clause), unchanged apart from the source-map comment. |
| `server/index.js` | The API under `/chess/api/`, called from the site's `worker.js`. |
| `server/game-room.js` | The `GameRoom` Durable Object. It holds each game with a friend, checks every move and relays it over a WebSocket at `/chess/ws/<room>`. |
| `migrations/` | The D1 database schema (`chess_db`). |
| (offline) | The site's one service worker, `/sw.js`, saves Chess with every other game. Bump Chess's `version` there when any file changes. |

`server/` and `migrations/` are never served to browsers (see the site's `.assetsignore`).

## What is saved where

- **On the device** (`localStorage`, keys starting `u.<player id>.chess.v1.`, one set per player): the player's rating, a game against the computer that is still in progress, and finished games waiting to be uploaded.
- **On the server** (D1): household players' ratings, finished games and the leaderboard. Every request that acts for a player is checked against the household it is signed in to. Players are shared with Backgammon, which keeps its own ratings in its own tables.

## Ratings

- Everyone starts at 800, with a large uncertainty.
- Each rated game moves your rating towards or away from your opponent's. The step size starts at 40 for your first 10 games, then goes down to 32 and then 24 as your rating settles.
- Against the computer, the computer counts as a player with your rating. Its search depth and how often it makes a mistake come from your rating (`ratingToAiDepth` and `ratingToBlunderChance` in `js/shared/rating.js`). It never thinks for more than about three seconds: on a slow phone it plays the best move it has found by then. The server plays each game through again to check it could have been played and ended that way (`server/check.js`), so a made-up win isn't rated. It can't tell who chose the moves.

## Running and deploying

Chess is part of the site's single Worker. See the README at the top of the repository.
