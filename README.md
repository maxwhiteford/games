# Games

A small set of browser games, served from one Cloudflare Worker.

| Game | Folder | For | Saves to |
|---|---|---|---|
| Sudoku | `sudoku/` | 10 and up | this device, and the household's account when signed in |
| Nonogram | `nonogram/` | 10 and up | this device, and the household's account when signed in |
| Chess | `chess/` | 10 and up | the server (ratings, games with friends) and this device (games against the computer), kept in step through the household's account when signed in |
| Backgammon | `backgammon/` | 10 and up | the server (ratings, games with friends online) and this device (games against the computer and between two players on one device), kept in step through the household's account when signed in |
| Word Tiles | `words/` | 10 and up | this device, and the household's account when signed in (games online with a friend are held on the server while they last) |
| Hangman | `hangman/` | 4 to 9 | this device, and the household's account when signed in |
| Tug of War | `tug/` | 4 to 9 | this device, and the household's account when signed in |
| Drawing | `drawing/` | 4 to 9 | this device, and the household's account when signed in (pictures in R2) |

The home page (`index.html`) asks who's playing, then lists the games in two groups. The whole site installs as one app, "Games", from any page (`manifest.webmanifest`). On Android, a long press on its icon shows a shortcut to each game. Opening any page saves every game, so they all then work offline (apart from playing a friend online, and Chess and Backgammon ratings).

## Households and players

Every device has a household of players, and every game saves separately for each player. A household can sign in to an account (one username and password, several players) to share its players and their saved games between devices, keep Chess and Backgammon ratings on the server, and appear on the leaderboards. Signing in is optional: signed out, everything still works, with ratings kept on the device and online games unrated. See `account/README.md`, which also explains how to reset a password by hand (`npm run reset-password -- <username>`).

## Two styles

- **Ages 10 and up** (the home page, Sudoku, Nonogram, Chess, Backgammon and Word Tiles) share `shared/ui.css` and `shared/ui.js`. The look is compact, with 38px controls, light and dark themes that follow the device, and one accent colour per game. `shared/ui.js` has the small helpers every game uses, such as building elements, icons, sheets, toasts, saving and service worker updates.
- **Ages 4 to 9** (Hangman, Tug of War and Drawing) keep their own bright style, with big buttons and rounded fonts. Each has its own copy of its CSS, fonts and helpers, so changes to `shared/` never reach them. They do use `account/household.js`, which has no styling, to save separately for each player, and `shared/offline.js` and `shared/awake.js`.
- **The screen stays on** while a game is being played (`shared/awake.js`): each game passes `keepAwake` a function that says whether one is in progress.

There is no build step anywhere. Every file in the repository is served as it is, apart from the ones listed in `.assetsignore`.

## How it is served

`wrangler.toml` describes one Worker called `games`:

- `worker.js` sends `/account/api/…` to the household accounts in `account/server/`, `/chess/api/…` and `/chess/ws/…` to the chess server code in `chess/server/`, `/backgammon/api/…` and `/backgammon/ws/…` to `backgammon/server/`, and `/words/ws/…` to `words/server/`. Everything else is a static file.
- Households, Chess and Backgammon use one D1 database (`chess_db`). Its schema is in `chess/migrations/`. Players are the households' players, shared by every game; Chess and Backgammon each have their own ratings. The household tables and Backgammon's (`bg_*`) are created on first use.
- Games between friends run in Durable Objects: `GameRoom` for Chess, `BackgammonRoom` for Backgammon and `WordsRoom` for Word Tiles (which needs no database: its online games aren't rated).
- `_headers` stops browsers caching each game's page, the manifest and the service workers, so updates arrive promptly. It also sends every page's security headers: a page can only use scripts, styles and servers from this site, and scripts must be files, never written in the page. After changing those, bump every `version` in `sw.js`, as devices keep pages with their headers. `worker.js` adds the same kind of headers to the servers' replies.

## Running it locally

    npm install
    npm run db:migrate:local     # once, to create the local chess database
    npm run dev                  # http://127.0.0.1:8787

## Tests

    npm test                     # unit tests for every game (Node 20+)
    npm run test:e2e             # whole-site browser tests; needs `npm run dev` running

`npm run test:e2e` uses Playwright with Chromium (`npx playwright install chromium`). It checks households (players kept apart on one device, signing in on a second device, the lockout, a password reset, that nobody can play as another household's player, saved games and drawings carrying on across two signed-in browsers, including the question when both played, and household players on one device, with rated same-device Backgammon), loads every game, solves a Sudoku and a Nonogram with hints, plays Chess against the computer and between two browsers, plays Backgammon against the computer, on one device and between two browsers, and plays Word Tiles the same three ways. Set `BASE_URL` to test a deployed copy. Hangman, Tug of War and Drawing also have their own browser tests: run `npm run e2e` in their folders.

## Changing a game

One service worker, `sw.js` at the root, saves every game for offline play. It's started by `shared/offline.js`, which every game's page loads. Opening any page saves the whole site, so every game then works with no connection.

`sw.js` has a list of files and a `version` for each game, and saves each game in its own cache. When you change a file, bump that game's `version` in `sw.js`. If you add a file, add it to that game's list: `npm test` fails if a file is missing. Only the changed game downloads again.

- **If that game is open,** it shows an "update" message and reloads when the player agrees.
- **If it isn't open,** the update happens by itself.

A change to `shared/` counts as a change to every game.

The `sw.js` files inside each game's folder are retired. They used to be each game's own worker. Now each one just removes itself from browsers that still have it. They can be deleted once nobody is likely to have the old version.

## Deploying

Deploy from the command line:

    npx wrangler login
    npm run db:migrate:remote    # only when chess/migrations has a new file (0004, for Backgammon, is optional: its tables are created on first use)
    npm run deploy

Or connect the repository to a Worker in the Cloudflare dashboard (Workers & Pages → Create → Import a repository). Leave the build command empty and set the deploy command to `npx wrangler deploy`. Every push to `main` then deploys.

### Moving from the old setup

Before this change, the site was a Cloudflare Pages project and Chess was a separate Worker (`knight-school-chess`). To switch over:

1. Create the `games` Worker as above. It uses the existing `chess_db` database, which is already migrated, so ratings, games and the leaderboard carry over.
2. Check the Worker's `workers.dev` address.
3. Move the custom domain from the Pages project to the Worker (Worker → Settings → Domains & Routes). Then delete the Pages project.
4. Delete or keep the old `knight-school-chess` Worker. The `knight-school-chess` repository can then be archived. Its history is kept here under `chess/`.

Two things do not carry over, because the site now has a different address:

- Players' chess identities are stored in their browser, per address. A player who used the old chess address gets a new player and a new rating at the new one. Their old record stays in the database and on the leaderboard.
- Saved progress in Sudoku and Nonogram uses new keys (`sudoku.v1.…`, `nonogram.v1.…`) because both games were rebuilt. Progress from the old versions is not kept.

## Licences

The Nunito font (`shared/fonts/`) is under the SIL Open Font License. chess.js (`chess/js/vendor/`) is under the BSD 2-Clause licence. See the licence files next to each.
