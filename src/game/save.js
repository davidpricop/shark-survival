// Autosave in this browser (localStorage): the raft and its stations, inventory, stats,
// time survived and the tutorial step. Every call is guarded: private browsing or full
// storage can refuse, and the game simply runs without saving.
const KEY = 'shark-survival-save-v1';
const SETTINGS = 'shark-survival-settings';
const DEFAULTS = { sound: true, sens: 1 };

export function loadGame() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.v === 1 && Array.isArray(s.raft?.tiles) && s.raft.tiles.length ? s : null;
  } catch { return null; }
}

export function saveGame(data) {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, ...data })); } catch { /* not saved */ }
}

export function clearGame() {
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS) || '{}') }; } catch { return { ...DEFAULTS }; }
}

export function saveSettings(s) {
  try { localStorage.setItem(SETTINGS, JSON.stringify(s)); } catch { /* not saved */ }
}
