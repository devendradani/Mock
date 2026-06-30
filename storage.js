/* ============================================================
   VanRaksha — storage.js
   LocalStorage layer + background sync queue.
   All user progress writes go here first (instant, offline-safe),
   then a queue flush pushes them to Firestore when online.
   ============================================================ */

const LS_KEYS = {
  THEME: "vr_theme",
  ANSWERED: "vr_answered",          // { [questionId]: selectedIndex }
  BOOKMARKS: "vr_bookmarks",        // [questionId, ...]
  HISTORY: "vr_history",            // [{date, score, accuracy, ...}]
  SYNC_QUEUE: "vr_sync_queue",      // [{type, payload, ts}]
  LAST_CATEGORY: "vr_last_category"
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn("LS write failed", e); }
}

/* ── THEME ──────────────────────────────────────────────── */
export function getTheme() { return read(LS_KEYS.THEME, "light"); }
export function setTheme(theme) { write(LS_KEYS.THEME, theme); }

/* ── ANSWERED STATE (per-session quiz progress) ───────────*/
export function getAnswered() { return read(LS_KEYS.ANSWERED, {}); }
export function setAnswered(obj) { write(LS_KEYS.ANSWERED, obj); }
export function clearAnswered() { write(LS_KEYS.ANSWERED, {}); }

export function getLastCategory() { return read(LS_KEYS.LAST_CATEGORY, "all"); }
export function setLastCategory(cat) { write(LS_KEYS.LAST_CATEGORY, cat); }

/* ── BOOKMARKS (local mirror, synced in background) ───────*/
export function getLocalBookmarks() { return read(LS_KEYS.BOOKMARKS, []); }
export function setLocalBookmarks(arr) { write(LS_KEYS.BOOKMARKS, arr); }
export function toggleLocalBookmark(questionId) {
  const list = getLocalBookmarks();
  const idx = list.indexOf(questionId);
  const isNowBookmarked = idx === -1;
  if (isNowBookmarked) list.push(questionId); else list.splice(idx, 1);
  setLocalBookmarks(list);
  queueSync("bookmark", { questionId, bookmarked: isNowBookmarked });
  return isNowBookmarked;
}

/* ── TEST HISTORY (local-first; synced to Firestore in bg) ─*/
export function getLocalHistory() { return read(LS_KEYS.HISTORY, []); }
export function addLocalHistory(entry) {
  const list = getLocalHistory();
  list.unshift({ ...entry, syncedAt: null, savedAt: Date.now() });
  // keep last 200 locally
  write(LS_KEYS.HISTORY, list.slice(0, 200));
  queueSync("test_result", entry);
}

/* ── SYNC QUEUE ─────────────────────────────────────────── */
function getQueue() { return read(LS_KEYS.SYNC_QUEUE, []); }
function setQueue(q) { write(LS_KEYS.SYNC_QUEUE, q); }

export function queueSync(type, payload) {
  const q = getQueue();
  q.push({ type, payload, ts: Date.now(), attempts: 0 });
  setQueue(q);
}

/**
 * Flushes the sync queue against Firestore. Call this:
 *  - on app init
 *  - on 'online' window event
 *  - periodically (e.g. every 60s) while tab is open
 * Pass in the firebase.js functions needed so this module
 * stays decoupled from the Firebase SDK itself.
 */
export async function flushSyncQueue({ uid, displayName, saveTestResult, toggleBookmark, getLocalBookmarksRemote }) {
  if (!navigator.onLine || !uid) return { synced: 0, failed: 0 };
  const q = getQueue();
  if (q.length === 0) return { synced: 0, failed: 0 };

  const remaining = [];
  let synced = 0, failed = 0;

  for (const item of q) {
    try {
      if (item.type === "test_result") {
        await saveTestResult(uid, item.payload);
      } else if (item.type === "bookmark") {
        // toggleBookmark expects current state to flip; we pass the inverse
        // of desired state so the Firestore toggle lands on `bookmarked`
        await toggleBookmark(uid, item.payload.questionId, !item.payload.bookmarked);
      }
      synced++;
    } catch (err) {
      item.attempts = (item.attempts || 0) + 1;
      if (item.attempts < 5) {
        remaining.push(item);
      }
      failed++;
    }
  }
  setQueue(remaining);
  return { synced, failed };
}

export function getQueueLength() { return getQueue().length; }

/* Auto-flush wiring: call this once from app.js after auth resolves */
export function initAutoSync(flushFn) {
  window.addEventListener("online", flushFn);
  setInterval(flushFn, 60000);
  flushFn(); // attempt immediately
}
