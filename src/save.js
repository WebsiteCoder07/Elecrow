// ============================================================
// VESPER BAY — persistence (localStorage save slots)
// ============================================================

const KEY = 'vesperbay_save_v1';

export const Save = {
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  },
  write(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  },
  clear() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  },
  hasSave() {
    try { return !!localStorage.getItem(KEY); } catch (e) { return false; }
  },
};
