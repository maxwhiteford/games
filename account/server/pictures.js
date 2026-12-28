// Pictures from Drawing, kept in R2 (the PICTURES bucket) so they follow
// each player to every device. The list of a player's drawings is ordinary
// saved data (game_data, game "drawing.v1", a "pic.<id>" key per drawing),
// so this only stores the images themselves:
//
//   PUT    /pictures/<player>/<drawing>/<version>?part=full|thumb   the image bytes
//   GET    /pictures/<player>/<drawing>/<version>?part=full|thumb
//   DELETE /pictures/<player>/<drawing>                              every version
//
// <version> is the drawing's updatedAt when it was saved, so a picture's
// address never changes once written. Saving a new version removes the ones
// older than the version in the player's list, which another device may still
// be about to fetch. Only the household a player belongs to can read or write them.

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ID = /^[\w-]{4,64}$/;
const VERSION = /^\d{1,16}$/;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const fail = (status, error) => json({ error }, status);
const prefix = (player, drawing) => `p/${player}/${drawing ? `${drawing}/` : ''}`;

async function inHousehold(env, householdId, playerId) {
  return !!(await env.DB.prepare('SELECT 1 FROM players WHERE id = ? AND household_id = ? AND deleted_at IS NULL').bind(playerId, householdId).first());
}

// Deletes everything under a prefix (a drawing, or a whole player).
export async function deletePictures(env, pre) {
  if (!env.PICTURES) return;
  for (let round = 0; round < 50; round++) {
    const list = await env.PICTURES.list({ prefix: pre, limit: 1000 });
    if (list.objects.length) await env.PICTURES.delete(list.objects.map((o) => o.key));
    if (!list.truncated) return;
  }
}

export const forgetPlayerPictures = (env, playerId) => deletePictures(env, prefix(playerId));

export async function handlePictures(request, env, householdId, path) {
  const m = path.match(/^\/pictures\/([\w-]+)\/([\w-]+)(?:\/(\d+))?$/);
  if (!m || !ID.test(m[1]) || !ID.test(m[2])) return fail(404, 'Not found.');
  if (!env.PICTURES) return fail(503, 'Pictures aren’t set up on this server.');
  const [, player, drawing, version] = m;
  if (!(await inHousehold(env, householdId, player))) return fail(403, 'That player isn’t in this household.');
  const part = new URL(request.url).searchParams.get('part') === 'thumb' ? 'thumb' : 'full';
  const method = request.method;

  if (method === 'DELETE' && !version) {
    await deletePictures(env, prefix(player, drawing));
    return json({ ok: true });
  }
  if (!version || !VERSION.test(version)) return fail(404, 'Not found.');
  const key = `${prefix(player, drawing)}${version}.${part}`;

  if (method === 'GET') {
    const obj = await env.PICTURES.get(key);
    if (!obj) return fail(404, 'That picture has gone (there is a newer one).');
    return new Response(obj.body, {
      headers: { 'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' },
    });
  }

  if (method === 'PUT') {
    const type = (request.headers.get('Content-Type') || '').split(';')[0].trim();
    if (!TYPES.has(type)) return fail(415, 'Send a PNG, JPEG or WebP picture.');
    const size = Number(request.headers.get('Content-Length') || 0);
    if (size > MAX_BYTES) return fail(413, 'That picture is too big to keep in step.');
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return fail(413, 'That picture is too big to keep in step.');
    await env.PICTURES.put(key, bytes, { httpMetadata: { contentType: type } });
    if (part === 'full') {
      // Nothing can point to versions older than the listed one any more. A
      // newer one may be another device's, about to be listed.
      const entry = await env.DB.prepare('SELECT value FROM game_data WHERE player_id = ? AND game = ? AND key = ?').bind(player, 'drawing.v1', `pic.${drawing}`).first();
      let current = 0;
      try { current = Number(JSON.parse(entry.value).v) || 0; } catch { /* not listed yet */ }
      const versionOf = (k) => Number(k.slice(prefix(player, drawing).length).split('.')[0]);
      const list = await env.PICTURES.list({ prefix: prefix(player, drawing), limit: 1000 });
      const old = list.objects.map((o) => o.key).filter((k) => versionOf(k) < current && versionOf(k) !== Number(version));
      if (old.length) await env.PICTURES.delete(old);
    }
    return json({ ok: true });
  }

  return fail(405, 'Not allowed.');
}
