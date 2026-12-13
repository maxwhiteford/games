// Everything the game saves, kept in this browser's localStorage.
// Keys are versioned so the format can change later without losing data.

const PREFIX = 'hangman.v1.';
const MAX_LOG = 5000;

export const PLAYER_COLORS = [
  { bg: '#FF6B57', ink: '#1D2B53' },
  { bg: '#7B5CF0', ink: '#FFFFFF' },
  { bg: '#3DDC97', ink: '#1D2B53' },
  { bg: '#4EA8FF', ink: '#1D2B53' },
  { bg: '#FF9F43', ink: '#1D2B53' },
  { bg: '#FF8FD0', ink: '#1D2B53' },
];

export const DEFAULT_SETTINGS = { picture: 'balloons', sounds: true, clues: true, buildGallows: false };

/** Wraps a Storage (or a plain in-memory stand-in when storage is blocked). */
export function createStore(storage = safeStorage(), now = () => Date.now()) {
  const read = (key, fallback) => {
    try {
      const raw = storage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => {
    try {
      if (value === null) storage.removeItem(PREFIX + key);
      else storage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Storage full or blocked: the game still works, it just won't remember.
    }
  };

  const api = {
    settings: () => ({ ...DEFAULT_SETTINGS, ...read('settings', {}) }),
    saveSettings: (s) => write('settings', s),

    players: () => read('players', []),
    savePlayers: (list) => write('players', list),

    /** Find a saved player by name (any letter case) or add a new one. */
    playerByName(name) {
      const clean = String(name).trim().replace(/\s+/g, ' ').slice(0, 16);
      const list = api.players();
      const found = list.find((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (found) return found;
      const used = new Set(list.map((p) => p.color));
      const color = PLAYER_COLORS.findIndex((_, i) => !used.has(i));
      const p = { id: newId(), name: clean, color: color === -1 ? list.length % PLAYER_COLORS.length : color, createdAt: now() };
      api.savePlayers([...list, p]);
      return p;
    },
    touchPlayers(ids) {
      const t = now();
      api.savePlayers(api.players().map((p) => (ids.includes(p.id) ? { ...p, lastPlayed: t } : p)));
    },
    recentPlayers() {
      return [...api.players()].sort((a, b) => (b.lastPlayed || b.createdAt) - (a.lastPlayed || a.createdAt));
    },

    log: () => read('log', []),
    addLog(entries) {
      const log = [...api.log(), ...entries];
      write('log', log.slice(-MAX_LOG));
    },

    /** Drop the words from a game that was quit, so its stars don't count. */
    removeGameLog(gameId) {
      write('log', api.log().filter((e) => e.gameId !== gameId));
    },

    games: () => read('games', []),
    addGame(g) {
      write('games', [...api.games(), g].slice(-1000));
    },

    current: () => read('current', null),
    saveCurrent: (g) => write('current', g ? { ...g, savedAt: now() } : null),

    resetScores() {
      write('log', null);
      write('games', null);
    },
    forgetPlayers() {
      api.resetScores();
      write('players', null);
      write('current', null);
    },
  };
  return api;
}

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    const k = PREFIX + 'probe';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return memoryStorage();
  }
}

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
