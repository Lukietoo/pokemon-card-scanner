interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

export class MemoryCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(key: string): { value: T; storedAt: number; fresh: boolean } | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    const fresh = Date.now() < entry.expiresAt;
    return { value: entry.value, storedAt: entry.storedAt, fresh };
  }

  set(key: string, value: T): void {
    const now = Date.now();
    this.store.set(key, { value, storedAt: now, expiresAt: now + this.ttlMs });
  }
}
