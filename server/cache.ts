export { InflightGroup, TtlCache, cachedLookup, type CacheHit } from '../src/pricing/ttlCache';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

/** Default cap per cache. Keys come from request input, so an unbounded map is a memory leak. */
export const DEFAULT_MAX_CACHE_ENTRIES = 2000;

/**
 * TTL cache that keeps expired entries as stale fallbacks, capped at `maxEntries` with
 * least-recently-used eviction (a Map iterates in insertion order, so re-inserting on access
 * keeps the oldest entry first).
 */
export class MemoryCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
    this.ttlMs = ttlMs;
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get(key: string): { value: T; storedAt: number; fresh: boolean } | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    this.store.delete(key);
    this.store.set(key, entry);
    const fresh = Date.now() < entry.expiresAt;
    return { value: entry.value, storedAt: entry.storedAt, fresh };
  }

  peek(key: string): T | undefined {
    const hit = this.get(key);
    return hit?.fresh ? hit.value : undefined;
  }

  set(key: string, value: T, ttlMs = this.ttlMs): void {
    const now = Date.now();
    this.store.delete(key);
    this.store.set(key, { value, storedAt: now, expiresAt: now + ttlMs });
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value as string;
      this.store.delete(oldest);
    }
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
