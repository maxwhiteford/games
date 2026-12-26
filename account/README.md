# Households

Who is playing, on every game on the site, and household accounts. The page is at `/account/` ("Household").

## How it works

- **Every device has a household of players.** The home page asks "Who's playing?", and each game shows the current player in its header (ages 10+) or as a name at the top (Hangman and Drawing). Tapping it switches player. Each player's saved games, settings and records are their own.
- **Signing in is optional.** Signed out, the players live on the device only, and everything works offline. Chess and Backgammon keep each player's rating on the device, so the computer still plays at their level, but games with friends online are unrated and nobody appears on a leaderboard.
- **A household account** has one username and password, and up to 12 players. Signed in, every device shares the household's players. Their Chess and Backgammon ratings are kept on the server, games between two signed-in players online are rated, and players appear on the leaderboards (by their own name only; the household's name is never shown). Each leaderboard also has an "Our household" view.
- **Creating a household** takes the device's players with it, with their ratings. A player from before households (one with a rating on the leaderboard) keeps that rating once their household claims them; players nobody claims stay off the leaderboard.
- **Signing in on a device that already has players** asks what to do with each one: add them to the household, treat them as one of the household's players (their saved games move across), or leave them on the device.
- **Signing out** leaves the device with a fresh player of its own. The household's saved games stay on the device for the next sign in.

Saved games themselves stay on each device for now. Keeping them in step between devices comes next.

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
| `ui.js` | The player chip and the "Who's playing?" sheet, for the ages 10+ games. |
| `index.html`, `app.js`, `account.css` | The household page. |
| `server/` | The account API at `/account/api/…` (`index.js`), sessions and the player check used by Chess and Backgammon (`auth.js`), password hashing (`crypto.js`) and the tables (`schema.js`). |
| `tests/` | Unit tests (`npm test`). The end-to-end tests are in `../tests/account.e2e.mjs`. |

## The database

The tables are in the site's D1 database (`chess_db`) and are made on first use: `households`, `sessions` and `login_failures`. Players are rows of the existing `players` table, with two new columns, `household_id` and `deleted_at`. `../chess/migrations/0005_households.sql` has the same SQL for the record.

## The first time a device runs this

Everything the games had saved becomes the first player's. That player takes the Chess player's id and name (or Backgammon's, or Word Tiles'), so their ratings come with them when the household is created. The old copies are left where they were.
