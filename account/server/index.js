// The household account API, under /account/api/. The site's worker.js sends
// those requests here.
//
//   POST   /signup      { username, password, users: [{ id, name }] }
//   POST   /login       { username, password }
//   POST   /logout
//   GET    /me          the household and its users
//   POST   /users       { id?, name }   add a user (or bring one from this device)
//   PATCH  /users/:id   { name }
//   DELETE /users/:id
//   POST   /password    { current, next }
//   POST   /delete      { password }    delete the household
//   GET    /data?since= saved game data that changed (see data.js)
//   POST   /data        { items }       save game data
//   …      /pictures/…                  Drawing's pictures (see pictures.js)
//
// A household's users are rows of Chess's `players` table with its id in
// `household_id`. A device-only player brought in keeps its id, so its
// ratings and game history come with it.

import { ensureSchema } from './schema.js';
import { hashPassword, verifyPassword, newToken, hashToken, checkUsername, checkPassword, cleanName } from './crypto.js';
import { getSession, sessionCookie } from './auth.js';
import { getData, putData, forgetPlayer, forgetHousehold } from './data.js';
import { handlePictures, forgetPlayerPictures } from './pictures.js';

export { getSession, actingAs } from './auth.js';
export { ensureSchema } from './schema.js';

const MAX_USERS = 12;
const LOCK_AFTER = 5;          // wrong passwords in a row…
const LOCK_FOR = 15 * 60e3;    // …lock the household for 15 minutes
const IP_LIMIT = 30;           // wrong passwords from one address…
const IP_WINDOW = 60 * 60e3;   // …per hour

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);

async function usersOf(env, householdId) {
  const { results } = await env.DB.prepare(
    `SELECT id, display_name AS name, rating, created_at FROM players
     WHERE household_id = ? AND deleted_at IS NULL ORDER BY created_at, id`,
  ).bind(householdId).all();
  return results;
}

async function me(env, household) {
  return { household: { id: household.id, username: household.username, mustChange: !!household.mustChange }, users: await usersOf(env, household.id) };
}

async function startSession(request, env, householdId) {
  const token = newToken();
  const t = Date.now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, household_id, created_at, last_seen) VALUES (?, ?, ?, ?)')
    .bind(await hashToken(token), householdId, t, t).run();
  return sessionCookie(request, token);
}

// Adds a user to a household. A device-only player (one with no household)
// keeps its id; otherwise the user gets a new id. Returns the user's id.
async function attachUser(env, householdId, { id, name }) {
  const t = Date.now();
  name = cleanName(name) || 'Player';
  if (id && /^[\w-]{8,64}$/.test(id)) {
    const row = await env.DB.prepare('SELECT household_id, deleted_at FROM players WHERE id = ?').bind(id).first();
    if (!row) {
      await env.DB.prepare('INSERT INTO players (id, display_name, created_at, updated_at, household_id) VALUES (?, ?, ?, ?, ?)')
        .bind(id, name, t, t, householdId).run();
      return id;
    }
    if (row.household_id === householdId && !row.deleted_at) return id;
    if (!row.household_id && !row.deleted_at) {
      await env.DB.prepare('UPDATE players SET household_id = ?, display_name = ?, updated_at = ? WHERE id = ?')
        .bind(householdId, name, t, id).run();
      return id;
    }
  }
  const fresh = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO players (id, display_name, created_at, updated_at, household_id) VALUES (?, ?, ?, ?, ?)')
    .bind(fresh, name, t, t, householdId).run();
  return fresh;
}

const ipOf = (request) => request.headers.get('CF-Connecting-IP') || 'local';

// Attempts to sign in are counted before the password is checked, each in one
// database step, so guesses sent all at once can't slip past the limits.
// Signing in takes its attempt back off.

// Counts an attempt against an address, or gives false if it has none left.
async function takeIpAttempt(env, ip) {
  const t = Date.now();
  return !!(await env.DB.prepare(
    `INSERT INTO login_failures (ip, count, since) VALUES (?1, 1, ?2)
     ON CONFLICT(ip) DO UPDATE SET
       count = CASE WHEN ?2 - since >= ?3 THEN 1 ELSE count + 1 END,
       since = CASE WHEN ?2 - since >= ?3 THEN ?2 ELSE since END
     WHERE count < ?4 OR ?2 - since >= ?3
     RETURNING count`,
  ).bind(ip, t, IP_WINDOW, IP_LIMIT).first());
}

const returnIpAttempt = (env, ip) =>
  env.DB.prepare('UPDATE login_failures SET count = count - 1 WHERE ip = ? AND count > 0').bind(ip).run();

// Counts an attempt against a household, or gives false if it is locked. The
// last one allowed locks it, unless the password turns out to be right.
async function takeHouseholdAttempt(env, id) {
  const t = Date.now();
  return !!(await env.DB.prepare(
    `UPDATE households SET
       failed = CASE WHEN failed + 1 >= ?3 THEN 0 ELSE failed + 1 END,
       locked_until = CASE WHEN failed + 1 >= ?3 THEN ?4 ELSE 0 END
     WHERE id = ?1 AND locked_until <= ?2
     RETURNING id`,
  ).bind(id, t, LOCK_AFTER, t + LOCK_FOR).first());
}

async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

async function handle(request, env, path) {
  const method = request.method;

  if (path === '/signup' && method === 'POST') {
    const b = await body(request);
    const u = checkUsername(b.username);
    if (u.error) return fail(400, u.error);
    const p = checkPassword(b.password);
    if (p.error) return fail(400, p.error);
    const taken = await env.DB.prepare('SELECT 1 FROM households WHERE username_key = ?').bind(u.key).first();
    if (taken) return fail(409, 'That username is taken. Try another.');
    const id = crypto.randomUUID();
    const t = Date.now();
    await env.DB.prepare('INSERT INTO households (id, username, username_key, pw_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, u.username, u.key, await hashPassword(p.password), t, t).run();
    const ids = {};
    const list = (Array.isArray(b.users) ? b.users : []).slice(0, MAX_USERS);
    for (const user of list) ids[user.id] = await attachUser(env, id, user);
    if (!list.length) await attachUser(env, id, { name: 'Player 1' });
    const cookie = await startSession(request, env, id);
    return json({ ...(await me(env, { id, username: u.username })), ids }, 200, { 'Set-Cookie': cookie });
  }

  if (path === '/login' && method === 'POST') {
    const b = await body(request);
    const ip = ipOf(request);
    if (!(await takeIpAttempt(env, ip))) return fail(429, 'Too many wrong passwords from here. Try again later.');
    const key = String(b.username || '').trim().toLowerCase();
    const h = key ? await env.DB.prepare('SELECT * FROM households WHERE username_key = ?').bind(key).first() : null;
    if (h && !(await takeHouseholdAttempt(env, h.id))) {
      await returnIpAttempt(env, ip); // no password was checked
      const { locked_until: until } = await env.DB.prepare('SELECT locked_until FROM households WHERE id = ?').bind(h.id).first();
      return fail(429, `Too many wrong passwords. Try again in ${Math.max(1, Math.ceil((until - Date.now()) / 60e3))} minutes.`);
    }
    if (!h || !(await verifyPassword(String(b.password || ''), h.pw_hash))) {
      return fail(401, 'That username and password don’t match.');
    }
    await env.DB.prepare('UPDATE households SET failed = 0, locked_until = 0 WHERE id = ?').bind(h.id).run();
    await returnIpAttempt(env, ip);
    const cookie = await startSession(request, env, h.id);
    return json(await me(env, { id: h.id, username: h.username, mustChange: h.must_change }), 200, { 'Set-Cookie': cookie });
  }

  const session = await getSession(request, env);

  if (path === '/logout' && method === 'POST') {
    if (session) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.tokenHash).run();
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, null) });
  }

  if (!session) return fail(401, 'Not signed in.');
  const hid = session.household.id;

  if (path === '/me' && method === 'GET') return json(await me(env, session.household));

  if (path === '/users' && method === 'POST') {
    const b = await body(request);
    const count = (await usersOf(env, hid)).length;
    if (count >= MAX_USERS) return fail(400, `A household can have up to ${MAX_USERS} players.`);
    if (!cleanName(b.name)) return fail(400, 'Give the player a name.');
    const id = await attachUser(env, hid, b);
    return json({ id, ...(await me(env, session.household)) });
  }

  const userPath = path.match(/^\/users\/([\w-]{8,64})$/);
  if (userPath) {
    const id = userPath[1];
    const row = await env.DB.prepare('SELECT id FROM players WHERE id = ? AND household_id = ? AND deleted_at IS NULL').bind(id, hid).first();
    if (!row) return fail(404, 'No such player in this household.');
    const t = Date.now();
    if (method === 'PATCH') {
      const name = cleanName((await body(request)).name);
      if (!name) return fail(400, 'Give the player a name.');
      await env.DB.prepare('UPDATE players SET display_name = ?, updated_at = ? WHERE id = ?').bind(name, t, id).run();
      return json(await me(env, session.household));
    }
    if (method === 'DELETE') {
      if ((await usersOf(env, hid)).length <= 1) return fail(400, 'A household needs at least one player.');
      await env.DB.batch([
        env.DB.prepare('UPDATE players SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(t, t, id),
        ...forgetPlayer(env, id),
      ]);
      await forgetPlayerPictures(env, id).catch(() => {});
      return json(await me(env, session.household));
    }
  }

  if (path === '/password' && method === 'POST') {
    const b = await body(request);
    const h = await env.DB.prepare('SELECT pw_hash FROM households WHERE id = ?').bind(hid).first();
    if (!(await verifyPassword(String(b.current || ''), h.pw_hash))) return fail(401, 'Your current password isn’t right.');
    const p = checkPassword(b.next);
    if (p.error) return fail(400, p.error);
    const t = Date.now();
    await env.DB.batch([
      env.DB.prepare('UPDATE households SET pw_hash = ?, must_change = 0, updated_at = ? WHERE id = ?').bind(await hashPassword(p.password), t, hid),
      // Sign out every other device.
      env.DB.prepare('DELETE FROM sessions WHERE household_id = ? AND token_hash != ?').bind(hid, session.tokenHash),
    ]);
    return json(await me(env, { ...session.household, mustChange: false }));
  }

  if (path === '/delete' && method === 'POST') {
    const b = await body(request);
    const h = await env.DB.prepare('SELECT pw_hash FROM households WHERE id = ?').bind(hid).first();
    if (!(await verifyPassword(String(b.password || ''), h.pw_hash))) return fail(401, 'That password isn’t right.');
    const t = Date.now();
    for (const u of await usersOf(env, hid)) await forgetPlayerPictures(env, u.id).catch(() => {});
    await env.DB.batch([
      ...forgetHousehold(env, hid),
      env.DB.prepare(`UPDATE players SET display_name = 'Deleted player', household_id = NULL, deleted_at = COALESCE(deleted_at, ?), updated_at = ? WHERE household_id = ?`).bind(t, t, hid),
      env.DB.prepare('DELETE FROM sessions WHERE household_id = ?').bind(hid),
      env.DB.prepare('DELETE FROM households WHERE id = ?').bind(hid),
    ]);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, null) });
  }

  if (path.startsWith('/pictures/')) return handlePictures(request, env, hid, path);

  if (path === '/data' && method === 'GET') {
    return json(await getData(env, hid, new URL(request.url).searchParams.get('since')));
  }
  if (path === '/data' && method === 'POST') {
    const r = await putData(env, hid, (await body(request)).items);
    return r.error ? fail(400, r.error) : json(r);
  }

  return fail(404, 'Not found.');
}

export async function handleAccount(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/account/api/')) return null;
  // Only JSON from this site's own pages (with SameSite cookies, this keeps
  // other sites from posting as a signed-in household).
  // Drawing's pictures are sent as images, which a form can't post either.
  const type = request.headers.get('Content-Type') || '';
  const picture = request.method === 'PUT' && url.pathname.startsWith('/account/api/pictures/') && /^image\//.test(type);
  if (request.method !== 'GET' && !picture && !type.includes('application/json')) {
    return fail(415, 'Send JSON.');
  }
  try {
    await ensureSchema(env);
    return await handle(request, env, url.pathname.slice('/account/api'.length));
  } catch (err) {
    return fail(500, 'Something went wrong on the server.');
  }
}
