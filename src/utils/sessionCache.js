/**
 * Bounded short-TTL in-memory cache for verified auth sessions.
 * Cuts redundant Atlas findById round-trips during rapid interactions while
 * staying safe via instant invalidation on logout, revoke, suspend, disable,
 * and password changes.
 */
const DEFAULT_TTL_MS = 15 * 1000;
const MAX_ENTRIES = 500;

function createSessionCache(ttlMs = DEFAULT_TTL_MS, maxEntries = MAX_ENTRIES) {
  const store = new Map();

  function keyOf(namespace, sessionId) {
    return `${namespace}:${String(sessionId)}`;
  }

  function pruneIfNeeded() {
    if (store.size < maxEntries) return;
    const now = Date.now();
    for (const [k, v] of store.entries()) {
      if (v.expiresAt <= now) store.delete(k);
    }
    while (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }
  }

  function get(namespace, sessionId) {
    if (!sessionId) return null;
    const k = keyOf(namespace, sessionId);
    const entry = store.get(k);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      store.delete(k);
      return null;
    }
    return entry.value;
  }

  function set(namespace, sessionId, ownerId, value) {
    if (!sessionId || !ownerId || !value) return;
    pruneIfNeeded();
    store.set(keyOf(namespace, sessionId), {
      namespace,
      ownerId: String(ownerId),
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  function invalidateBySession(namespace, sessionId) {
    if (!sessionId) return;
    store.delete(keyOf(namespace, sessionId));
  }

  function invalidateByOwner(namespace, ownerId) {
    if (!ownerId) return;
    const target = String(ownerId);
    for (const [k, entry] of store.entries()) {
      if (entry.namespace === namespace && entry.ownerId === target) {
        store.delete(k);
      }
    }
  }

  function clear() {
    store.clear();
  }

  function size() {
    return store.size;
  }

  return { get, set, invalidateBySession, invalidateByOwner, clear, size };
}

module.exports = createSessionCache();
module.exports.createSessionCache = createSessionCache;
