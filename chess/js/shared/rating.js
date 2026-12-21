// Rating system: Elo with a confidence-aware K-factor.
// New players (high RD) move quickly; established players move slowly.
// This gives the responsiveness of Glicko without its full complexity.

// Starting Elo rating for a brand-new player.
export const DEFAULT_RATING = 800;

export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

// K-factor scales with rating deviation and experience.
export function kFactor(rd, gamesPlayed) {
  if (gamesPlayed < 10) return 40; // provisional: adapt fast
  if (rd > 100) return 32;
  return 24;
}

// score: 1 = win, 0.5 = draw, 0 = loss (for `player`)
export function updateRating(player, opponentRating, score) {
  const expected = expectedScore(player.rating, opponentRating);
  const k = kFactor(player.rd, player.games_played);
  const newRating = player.rating + k * (score - expected);
  // Shrink RD as more games are played (more confidence in the rating).
  const newRd = Math.max(50, player.rd - 8);
  return { rating: Math.round(newRating * 10) / 10, rd: newRd };
}

// Map a player's Elo to an AI search depth so the computer plays at
// roughly the same level. Depth is intentionally capped for snappy UX.
export function ratingToAiDepth(rating) {
  if (rating < 800) return 1;
  if (rating < 1100) return 2;
  if (rating < 1500) return 3;
  if (rating < 1900) return 4;
  return 5;
}

// A "blunder chance": below a rating threshold the AI sometimes plays a
// random legal move instead of the best one, to feel human and beatable.
export function ratingToBlunderChance(rating) {
  if (rating < 700) return 0.35;
  if (rating < 1000) return 0.20;
  if (rating < 1300) return 0.10;
  if (rating < 1600) return 0.04;
  return 0;
}
