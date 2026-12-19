const cacheDurationMs = 2 * 60 * 1000;
const maxSearches = 256;

export function createKrogerProductSearch(loadProducts, now = Date.now) {
  const searches = new Map();
  let retryAt = 0;

  return function search(locationId, query) {
    const term = query.trim().replace(/\s+/g, ' ').slice(0, 150);
    const key = JSON.stringify([locationId, term.toLowerCase()]);
    const existing = searches.get(key);
    if (existing && existing.expiresAt > now()) return existing.promise;
    if (retryAt > now()) {
      return Promise.reject(new Error('Kroger product search is temporarily rate limited. Try again later.'));
    }

    searches.delete(key);
    if (searches.size >= maxSearches) searches.delete(searches.keys().next().value);
    const entry = { expiresAt: Infinity };
    entry.promise = Promise.resolve().then(() => loadProducts(locationId, term)).then((products) => {
      entry.expiresAt = now() + cacheDurationMs;
      return products;
    }, (error) => {
      if (searches.get(key) === entry) searches.delete(key);
      if (error.status === 429) {
        retryAt = Math.max(retryAt, now() + (error.retryAfterSeconds || 60) * 1000);
      }
      throw error;
    });
    searches.set(key, entry);
    return entry.promise;
  };
}
