// A tiny in-memory cache for values that are read on busy pages and may be a
// little stale (the band directory, front-page lists). Each server instance
// keeps its own copy; nothing here needs to be exact.

const store = new Map();

/** Return the cached value for `key`, or compute it with `load()` and keep it for `ttlMs`. */
export async function cached(key, ttlMs, load) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await load();
  store.set(key, { at: Date.now(), value });
  return value;
}

/** Forget one key, or everything whose key starts with `prefix`. */
export function forget(prefix) {
  for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key);
}
