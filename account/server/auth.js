// Who is making a request: the signed-in household (from the session cookie),
// and whether a given player id is one of its users. Every game's server
// code uses this before changing a rating or saving a game.

import { ensureSchema } from './schema.js';
import { hashToken } from './crypto.js';

export const COOKIE = 'games_session';
const YEAR = 365 * 24 * 3600;

export function readCookie(request, name = COOKIE) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== name) continue;
    // One that can't be decoded isn't one of ours: the same as having none.
    try { return decodeURIComponent(v.join('=')); } catch { return null; }
  }
  return null;
}

export function sessionCookie(request, token) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return token
    ? `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${YEAR}${secure}`
    : `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

// The signed-in household, or null. Touches the session at most once a day.
export async function getSession(request, env) {
  const token = readCookie(request);
  if (!token) return null;
  await ensureSchema(env);
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT s.token_hash, s.last_seen, h.id, h.username, h.must_change
     FROM sessions s JOIN households h ON h.id = s.household_id WHERE s.token_hash = ?`,
  ).bind(tokenHash).first();
  if (!row) return null;
  const t = Date.now();
  if (t - row.last_seen > 24 * 3600 * 1000) {
    await env.DB.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').bind(t, tokenHash).run();
  }
  return { tokenHash, household: { id: row.id, username: row.username, mustChange: !!row.must_change } };
}

// Can this request act as player `id`?
//  - 'member': the player is a user of the signed-in household
//  - 'guest': the player isn't anyone's user (a device-only player, or an
//    old anonymous player nobody has added to a household). Guests play
//    unrated.
//  - 'forbidden': the player belongs to a household this request isn't
//    signed in to, or was deleted
export async function actingAs(request, env, id, session) {
  await ensureSchema(env);
  if (session === undefined) session = await getSession(request, env);
  const row = id ? await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(id).first() : null;
  if (!row || (!row.household_id && !row.deleted_at)) return { status: 'guest', session, player: row };
  if (row.deleted_at || !session || session.household.id !== row.household_id) return { status: 'forbidden', session };
  return { status: 'member', session, player: row };
}
