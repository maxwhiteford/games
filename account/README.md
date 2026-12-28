# Households

Who is playing, on every game on the site, and household accounts. The page is at `/account/` ("Household").

## How it works

- **Every device has a household of players.** The home page asks "Who's playing?", and each game shows the current player in its header (ages 10+) or as a name at the top (Hangman and Drawing). Tapping it switches player. Each player's saved games, settings and records are their own.
- **Signing in is optional.** Signed out, the players live on the device only, and everything works offline. Chess and Backgammon keep each player's rating on the device, so the computer still plays at their level, but games with friends online are unrated and nobody appears on a leaderboard.
- **A household account** has one username and password, and up to 12 players. Signed in, every device shares the household's players. Their Chess and Backgammon ratings are kept on the server, games between two signed-in players online are rated, and players appear on the leaderboards (by their own name only; the household's name is never shown). Each leaderboard also has an "Our household" view.
- **Creating a household** takes the device's players with it, with their ratings. A player from before households (one with a rating on the leaderboard) keeps that rating once their household claims them; players nobody claims stay off the leaderboard.
- **Signing in on a device that already has players** asks what to do with each one: add them to the household, treat them as one of the household's players (their saved games move across), or leave them on the device. Their drawings move with their saved games. Anyone left out (or who couldn't be added just then) is shown on the household page as "Only on this device", to add later.
- **Signing out** gives the device back any players of its own that didn't join the household, or else a fresh one. The household's saved games stay on the device for the next sign in.

## Saved games on every device

Signed in, each player's saved games follow them to every device in the household, in every game: a game in progress carries on where it was left, and settings, stats, best times, records and Drawing's pictures are the same everywhere.

- **When:** as a game opens (it waits a moment for the latest copy, never long), about ten seconds after it saves, when the page is left or hidden, and when it comes back online. Offline, everything is saved on the device and sent later.
- **Played on two devices while out of step:** counts add up (games played and won on both), best times and scores keep the best, lists of puzzles solved and past results are joined, and a changed setting wins over an unchanged one. Two *different* games in progress of the same kind (one Sudoku on the phone, another on the tablet) can't be joined, so the player is asked which to keep. A puzzle that was only left open on one of them, with its clock running, doesn't count as played there. Hangman, Tug of War and Drawing never ask: a clash found while one of them is open is left alone, with both games safe, until the home page or an ages 10+ game is opened.
- **Two tabs** of Sudoku or Nonogram on one device show the same game: a move in one appears in the other, and neither saves over the other's records. A Chess, Backgammon or Word Tiles game saved on the device is played in one tab at a time: the last tab to open it has it, and any other offers "Play here" (`tabs.js`).
- **A game open on screen** when a newer copy arrives from another device stops saving at once and reloads, so the older copy can't be saved over the newer one.
- **Kept on the device:** Chess and Backgammon results waiting to be added to a rating, and the cached rating itself (the server has the real one).
- **Joining two players** (signing in on a device whose player turns out to be one of the household's) combines their saves the same way.

The rules for each saved key are in `sync-rules.js`; anything a game saves that isn't listed there stays on the device.

### Drawing's pictures

Pictures are too big for the saved-data table, so they go to an R2 bucket (`games-pictures`, bound as `PICTURES`). The list of each player's drawings is ordinary saved data (a `drawing.v1` key `pic.<id>` per drawing), and `pictures.js` compares it with the pictures on the device: a drawing changed only on this device is sent, one changed only elsewhere is fetched, and one changed on both is **kept twice** (this device's copy becomes a new drawing), so a picture is never lost. The list is always fetched first, and if two devices send a change at the same moment, the one the server didn't take keeps its version as a new drawing. A drawing deleted on one device is deleted on the others, unless it was changed there since. The drawing open on screen is left alone until it is closed. Pictures are sent when a drawing is closed, about 15 seconds after it is saved, and when the page comes back.

**The bucket must exist before deploying:** `npx wrangler r2 bucket create games-pictures`. `npm run dev` uses a local copy and needs nothing.

## Household players on one device

Games for two or more people on one device ask who is sitting down: each seat is one of the household's players or someone else, by name.

- **Backgammon:** a game between two of the household's players, on a signed-in device, counts towards both their ratings, as a game online would (`POST /backgammon/api/game/local/finish`, which checks both belong to the signed-in household). Offline, the result waits on the device and is sent later. With anyone else, it isn't rated.
- **Word Tiles:** the result goes in the history of every household player who played.
- **Hangman:** the household's players are offered as quick picks, and playing alone starts as whoever is playing on this device.
## Security

- Passwords are hashed with PBKDF2-SHA256 (100,000 iterations, a random salt each). The session is a random token in an `HttpOnly`, `SameSite=Lax` cookie; the server stores only its SHA-256 hash.
- Five wrong passwords in a row lock the household for 15 minutes. One address can get 30 wrong passwords an hour.
- The API only accepts JSON, so another site can't post a form to it.
- Every Chess and Backgammon request that acts for a player, and every connection to a game with a friend, is checked: the player must belong to the household the request is signed in to. A player who belongs to a household can't be played as by anyone else, signed in or not. Anyone else plays as a guest.
- Changing the password signs out every other device. Deleting a household removes its sign-in and players; past games stay in other players' histories as "Deleted player".

## Resetting a password

There is no email, so a forgotten password is reset by hand:

```sh
npm run reset-password -- <username>            # the live site
npm run reset-password -- <username> --local    # npm run dev
```

It prints a temporary password to pass on, signs the household out everywhere, and asks for a new password at the next sign in. It needs `wrangler` to be logged in to the Cloudflare account (`npx wrangler login`).

## Files

| Path | What it is |
| --- | --- |
| `household.js` | The household on this device: its players, who is playing, each player's saved data (`u.<player id>.<game key>` in localStorage, and the IndexedDB for Drawing), and the account API. Used by every game, in both styles, so it has no page code. |
| `ui.js` | The player chip and the "Who's playing?" sheet, for the ages 10+ games, the seat picker for games on one device (`playerSlot`), and the "Which game?" question when two devices played different games. |
| `sync.js` | Keeps saved games in step with the server: fetches what changed, merges, sends what changed here. Games call `syncAtStart('<game key>')` before reading their saves. |
| `tabs.js` | Keeps a game saved on the device to one tab at a time. |
| `sync-rules.js` | Which saved keys each game keeps in step, and how two copies of each are merged. |
| `pictures.js` | Keeps Drawing's pictures in step: wraps Drawing's store of pictures, sending and fetching them. |
| `drawings.js` | Moves a player's drawings on this device when they become one of the household's players. |
| `results.js` | Whether a rated Chess or Backgammon result that couldn't be sent should wait and be sent again. |
| `index.html`, `app.js`, `account.css` | The household page. |
| `server/` | The account API at `/account/api/…` (`index.js`), sessions and the player check used by Chess and Backgammon (`auth.js`), password hashing (`crypto.js`), saved game data (`data.js`), Drawing's pictures (`pictures.js`) and the tables (`schema.js`). |
| `tests/` | Unit tests (`npm test`). The end-to-end tests are in `../tests/account.e2e.mjs`. |

## The database

The tables are in the site's D1 database (`chess_db`) and are made on first use: `households`, `sessions`, `login_failures`, `game_data` and `game_data_floor`. Players are rows of the existing `players` table, with two new columns, `household_id` and `deleted_at`. `../chess/migrations/0005_households.sql`, `0006_game_data.sql` and `0007_game_data_floor.sql` have the same SQL for the record.

`game_data` holds one row per player, game and saved key, with the JSON as text (or empty once a game in progress has finished). Each write names the version it was based on and is refused if another device wrote first; that device then merges and writes again. A counter across the whole table lets a device ask only for what changed since it last looked. It never goes backwards: `game_data_floor` remembers the highest number that was deleted. Limits: 50 keys a request, 1.5 MB a key (a bigger one stays on its device, without holding up the rest), 2,000 keys a player. Removing a player, or deleting the household, deletes their saved data and their pictures.

## The first time a device runs this

Everything the games had saved becomes the first player's. That player takes the Chess player's id and name (or Backgammon's, or Word Tiles'), so their ratings come with them when the household is created. The old copies are left where they were.
