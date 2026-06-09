# ♞ Knight School Chess

A child-friendly (but not childish) chess web app built for **Cloudflare**.

- **Play the Computer** — an adaptive AI that plays at *your* current rating. Win and it gets harder; the engine even blunders occasionally at lower levels so beginners can win.
- **Challenge a Friend** — generates a private share link. Two people play live on different devices, with moves syncing in **real time over WebSockets**.
- **Elo ratings** — every ranked game updates your rating using a confidence-aware Elo system (fast adjustment for new players, stable for veterans). Leaderboard and personal game history included.
- **No login required** — each device gets an anonymous token stored locally. Players just pick a display name.

---

## Architecture

| Concern | Technology |
|---|---|
| Static client (SPA) | Vanilla JS + `chess.js`, bundled with esbuild, served by the Worker |
| API + routing | Cloudflare Worker (`src/worker/index.js`) |
| Real-time PvP rooms | **Durable Object** `GameRoom` — authoritative game state + WebSocket relay |
| Ratings & history | **D1** (SQLite) database |
| Chess AI | Alpha-beta minimax with piece-square tables, run in a **Web Worker** on the client (no server round-trips for AI games) |

The AI runs entirely in the player's browser. The Worker/D1 are only touched to save results and update ratings. PvP runs through a Durable Object so both players share one consistent, server-validated game.

```
src/
  client/      → app.js, ai-worker.js, index.html, styles.css   (the SPA)
  worker/      → index.js (API + router), game-room.js (Durable Object)
  shared/      → engine.js (chess AI), rating.js (Elo)           (used by both)
migrations/    → 0001_init.sql                                   (D1 schema)
build.mjs      → bundles client into dist/
wrangler.toml  → Cloudflare config
```

---

## Prerequisites

- [Node.js](https://nodejs.org) 18+ and npm
- A free [Cloudflare account](https://dash.cloudflare.com/sign-up)
- Wrangler (installed automatically as a dev dependency)

---

## Local development

```bash
npm install
npm run build                 # bundle the client into dist/
npx wrangler d1 create chess_db    # creates the DB — copy the printed database_id
```

Paste the returned `database_id` into `wrangler.toml` (replace `REPLACE_WITH_YOUR_DATABASE_ID`), then:

```bash
npm run db:migrate:local      # apply schema to the local DB
npm run dev                   # http://localhost:8787
```

Open two browser windows (or one normal + one incognito) to test PvP locally.

---

## Deploying to Cloudflare

### 1. Push to GitHub
Create a repo and push this project.

### 2. Create the D1 database (once)
```bash
npx wrangler login
npx wrangler d1 create chess_db
```
Copy the `database_id` from the output into `wrangler.toml`.

### 3. Apply the schema to the remote database
```bash
npm run db:migrate:remote
```

### 4. Deploy
```bash
npm run deploy
```
This builds the client and deploys the Worker (with the Durable Object and D1 binding). Wrangler prints your live URL, e.g. `https://knight-school-chess.<your-subdomain>.workers.dev`.

> **Note:** Durable Objects require a Cloudflare **Workers Paid plan** ($5/mo) *or* are available on the free plan with the new SQLite-backed Durable Objects (used here via `new_sqlite_classes`). If you hit a billing prompt, enable Durable Objects in your dashboard.

### Optional: deploy from GitHub automatically
In the Cloudflare dashboard → **Workers & Pages** → connect your GitHub repo. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. Add the D1 binding in the dashboard if not picked up from `wrangler.toml`.

---

## How ratings work

- Everyone starts at **1000 Elo** with a high rating deviation (RD).
- Each game adjusts your rating toward/away from your opponent's, scaled by a K-factor:
  - First 10 games: K=40 (provisional, moves fast)
  - High uncertainty: K=32
  - Established: K=24
- **Against the computer**, the AI is treated as an opponent rated equal to you, and its search depth/blunder rate are derived from your rating (`ratingToAiDepth`, `ratingToBlunderChance` in `src/shared/rating.js`). So beating it pushes you up, losing pushes you down — and it always stays roughly even with you.

Tune any of this in `src/shared/rating.js`.

---

## Customization pointers

- **Board theme / fonts** → `src/client/styles.css` (CSS variables at the top).
- **AI strength curve** → `ratingToAiDepth` / `ratingToBlunderChance` in `src/shared/rating.js`.
- **Engine evaluation** → piece-square tables in `src/shared/engine.js`.
- **Promotion** is auto-queen for simplicity; add a picker in `BoardView.onSquare` if desired.

---

## Roadmap ideas
Authentication (replace the device token), clocks/time controls, spectator mode (the Durable Object already supports it), move takeback, and puzzle training.
