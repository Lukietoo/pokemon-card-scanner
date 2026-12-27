export interface CacheHit<T> {
  value: T;
  storedAt: number;
  expiresAt: number;
  fresh: boolean;
}

export class TtlCache<T> {
  private readonly store = new Map<string, { value: T; storedAt: number; expiresAt: number }>();
  private readonly defaultTtlMs: number;
  private readonly now: () => number;

  constructor(defaultTtlMs: number, now: () => number = Date.now) {
    this.defaultTtlMs = defaultTtlMs;
    this.now = now;
  }

  get(key: string): CacheHit<T> | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    return {
      value: entry.value,
      storedAt: entry.storedAt,
      expiresAt: entry.expiresAt,
      fresh: this.now() < entry.expiresAt,
    };
  }

  peek(key: string): T | undefined {
    const hit = this.get(key);
    return hit?.fresh ? hit.value : undefined;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    const storedAt = this.now();
    this.store.set(key, { value, storedAt, expiresAt: storedAt + ttlMs });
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

export class InflightGroup<T> {
  private readonly pending = new Map<string, Promise<T>>();

  has(key: string): boolean {
    return this.pending.has(key);
  }

  run(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing;
    const promise = factory().finally(() => {
      this.pending.delete(key);
    });
    this.pending.set(key, promise);
    return promise;
  }

  clear(): void {
    this.pending.clear();
  }

  get size(): number {
    return this.pending.size;
  }
}

export async function cachedLookup<T>(options: {
  cache: TtlCache<T>;
  inflight: InflightGroup<T>;
  key: string;
  loader: () => Promise<T>;
  ttlMs?: number;
}): Promise<{ value: T; cached: boolean }> {
  const fresh = options.cache.peek(options.key);
  if (fresh !== undefined) return { value: fresh, cached: true };

  const value = await options.inflight.run(options.key, async () => {
    const raced = options.cache.peek(options.key);
    if (raced !== undefined) return raced;
    const loaded = await options.loader();
    options.cache.set(options.key, loaded, options.ttlMs);
    return loaded;
  });

  return { value, cached: false };
}
