import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryCache } from '../cache';

describe('MemoryCache size cap', () => {
  it('evicts the least recently used entry once full', () => {
    const cache = new MemoryCache<number>(60_000, 3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    assert.equal(cache.get('a')?.value, 1); // touch "a" so "b" is now the oldest
    cache.set('d', 4);
    assert.equal(cache.size, 3);
    assert.equal(cache.get('b'), undefined);
    assert.deepEqual(['a', 'c', 'd'].map((key) => cache.get(key)?.value), [1, 3, 4]);
  });

  it('overwrites an existing key without evicting anything', () => {
    const cache = new MemoryCache<number>(60_000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 10);
    assert.equal(cache.size, 2);
    assert.equal(cache.get('a')?.value, 10);
    assert.equal(cache.get('b')?.value, 2);
  });

  it('still returns expired entries as stale for fallback use', () => {
    const cache = new MemoryCache<number>(0, 2);
    cache.set('a', 1);
    assert.equal(cache.peek('a'), undefined);
    assert.equal(cache.get('a')?.fresh, false);
    assert.equal(cache.get('a')?.value, 1);
  });
});
