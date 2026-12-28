// A player's drawings on this device, for the household page: whether they
// have any, and moving them when one player becomes another. Drawing keeps
// each player's pictures in their own IndexedDB (see drawing/js/store.js).

import { drawingsDb } from './household.js';
import { openStore } from '../drawing/js/store.js';

export async function hasDrawings(id, open = openStore) {
  return (await (await open(drawingsDb(id))).list()).length > 0;
}

// Moves every drawing, next to any the other player already has. None is
// removed until all are copied, so it can be tried again if it fails.
export async function moveDrawings(fromId, toId, open = openStore) {
  if (fromId === toId) return;
  const from = await open(drawingsDb(fromId));
  const list = await from.list();
  if (!list.length) return;
  const to = await open(drawingsDb(toId));
  if (!to.saved) throw new Error('The drawings couldn’t be moved.');
  for (const meta of list) {
    const blob = await from.image(meta.id);
    if (blob) await to.save(meta, blob);
  }
  for (const meta of list) await from.remove(meta.id);
}
