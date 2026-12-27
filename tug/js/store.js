// What Tug of War saves, for each player in the household, on this device:
//   tug.v1.setup     the sums they chose last time { kinds, tables, size }
//   tug.v1.levels    { <what they practised>: { level, form, at } }
//   tug.v1.misses    sums they got wrong, to bring back: [{ kind, a, b }]
//   tug.v1.settings  { sounds } (the player who opened the game)

import { userStorage } from '../../account/household.js';
import { cleanSetup, setupKey, KINDS } from './engine.js';

const KEEP_LEVELS = 20;
const KIND_IDS = KINDS.map((k) => k.id);
const isSum = (s) => s && KIND_IDS.includes(s.kind) && Number.isInteger(s.a) && Number.isInteger(s.b);

export const playerStore = (id) => userStorage('tug.v1', id);

export function loadSetup(box) {
  const saved = box?.get('setup');
  return saved ? cleanSetup(saved) : null;
}

/** Everything the rules need to know about a player: see createGame(). */
export function loadPlayer(box, setup) {
  const seen = box?.get('levels')?.[setupKey(setup)] || {};
  const misses = box?.get('misses');
  return {
    setup,
    level: Number.isFinite(seen.level) ? seen.level : undefined,
    form: Number.isFinite(seen.form) ? seen.form : undefined,
    misses: Array.isArray(misses) ? misses.filter(isSum) : [],
  };
}

/** Saves how a player is getting on. Called after each of their turns. */
export function savePlayer(box, p, now = Date.now()) {
  if (!box) return; // a guest
  const all = { ...(box.get('levels') || {}), [setupKey(p.setup)]: { level: p.level, form: p.form, at: now } };
  const newest = Object.entries(all).sort((x, y) => (y[1].at || 0) - (x[1].at || 0)).slice(0, KEEP_LEVELS);
  box.set('levels', Object.fromEntries(newest));
  box.set('misses', p.misses);
}
