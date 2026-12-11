/**
 * Persistence — local, versioned save slots per world, plus global settings.
 * Everything lives in localStorage; failures are silent (private mode etc).
 */
const PREFIX = 'pocketworlds:';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* ignore */ }
}

export const DEFAULT_SETTINGS = {
  quality: 'auto',        // auto | high | medium | low
  sensitivity: 1.35,
  lighting: 'auto',       // auto | day | night
  sound: false,
  hideUI: false,
  keepAwake: false,
  seenIntro: false,
  hintsShown: 0,
};

export const Persistence = {
  loadSettings() { return { ...DEFAULT_SETTINGS, ...read('settings', {}) }; },
  saveSettings(s) { write('settings', s); },
  loadWorld(id) { return read('world:' + id, null); },
  saveWorld(id, state) { write('world:' + id, { ...state, savedAt: Date.now() }); },
  clearWorld(id) { try { localStorage.removeItem(PREFIX + 'world:' + id); } catch { /* ignore */ } },
};
