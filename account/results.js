// Rated results that couldn't be sent (Chess and Backgammon).

import { api } from './household.js';

// Should a result wait on this device and be sent again later? `err.status` is
// the server's answer, or nothing if it couldn't be reached. The server counts
// each game once, however often it is sent.
export async function sendLater(err) {
  if (!err.status || err.status >= 500 || err.status === 408 || err.status === 429) return true;
  if (err.status !== 403) return false; // it will never take this one
  // Not allowed: either this device has been signed out, and it can be sent
  // after signing in again, or a player has left the household, and it can't.
  try { await api('me'); return false; } catch { return true; }
}
