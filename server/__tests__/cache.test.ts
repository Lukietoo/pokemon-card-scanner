import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InflightGroup, TtlCache, cachedLookup } from '../../src/pricing/ttlCache';
import { clearOverlayCache, lookupOverlayQuote, peekOverlayQuote, rememberOverlayQuote } from '../../src/pricing/overlay';
import { clearPricingClientCache, lookupCards, peekLookup } from '../../src/pricing/client';

describe('TTL cache and in-flight deduplication', () => {
  it('returns fresh entries synchronously and expires them after TTL', () => {
    let now = 1_000;
    const cache = new TtlCache<string>(50, () => now);
    cache.set('charizard|4|102', 'hit');
    assert.equal(cache.peek('charizard|4|102'), 'hit');
    now = 1_049;
    assert.equal(cache.peek('charizard|4|102'), 'hit');
    now = 1_050;
    assert.equal(cache.peek('charizard|4|102'), undefined);
    assert.equal(cache.get('charizard|4|102')?.fresh, false);
  });

  it('deduplicates concurrent loaders for the same key', async () => {
    const inflight = new InflightGroup<number>();
    let calls = 0;
    const loader = () =>
      inflight.run('same-card', async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return 42;
      });

    const [a, b, c] = await Promise.all([loader(), loader(), loader()]);
    assert.deepEqual([a, b, c], [42, 42, 42]);
    assert.equal(calls, 1);
  });

  it('serves cachedLookup from memory after the first load', async () => {
    const cache = new TtlCache<string>(1_000);
    const inflight = new InflightGroup<string>();
    let calls = 0;
    const load = () =>
      cachedLookup({
        cache,
        inflight,
        key: 'pikachu|58|102',
        loader: async () => {
          calls += 1;
          return 'quote';
        },
      });

    const first = await load();
    const second = await load();
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(second.value, 'quote');
    assert.equal(calls, 1);
  });

  it('peeks overlay quotes synchronously after rememberOverlayQuote', () => {
    clearOverlayCache();
    rememberOverlayQuote('Charizard', '4/102', {
      displayName: 'Charizard',
      setName: 'Base',
      number: '4/102',
      marketPrice: 954.65,
      lowPrice: 499.99,
      highPrice: 3499.1,
      variant: 'holofoil',
      source: 'fallback',
      fetchedAt: '2026-12-27T00:00:00.000Z',
      cardId: 'base1-4',
    });
    const peeked = peekOverlayQuote('charizard', '004/102');
    assert.equal(peeked?.marketPrice, 954.65);
    assert.equal(peeked?.displayName, 'Charizard');
  });

  it('deduplicates concurrent overlay lookups for the same name and number', async () => {
    clearOverlayCache();
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async (input: string | URL) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      const url = String(input);
      assert.match(url, /\/api\/overlay/);
      return new Response(
        JSON.stringify({
          displayName: 'Umbreon VMAX',
          setName: 'Evolving Skies',
          number: '215/203',
          marketPrice: 2264.7,
          lowPrice: 1699.99,
          highPrice: 24381.45,
          variant: 'holofoil',
          source: 'live',
          fetchedAt: '2026-12-27T00:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const [a, b] = await Promise.all([
        lookupOverlayQuote({ name: 'Umbreon VMAX', number: '215/203' }),
        lookupOverlayQuote({ name: 'Umbreon VMAX', collectorNumber: '215/203' }),
      ]);
      assert.equal(a?.marketPrice, 2264.7);
      assert.equal(b?.marketPrice, 2264.7);
      assert.equal(calls, 1);
      const cached = peekOverlayQuote('Umbreon VMAX', '215/203');
      assert.equal(cached?.setName, 'Evolving Skies');
    } finally {
      globalThis.fetch = originalFetch;
      clearOverlayCache();
    }
  });

  it('deduplicates concurrent lookupCards calls for the same query', async () => {
    clearPricingClientCache();
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return new Response(
        JSON.stringify({
          query: { name: 'Pikachu', collectorNumber: '58/102' },
          liveApiAvailable: false,
          matches: [
            {
              id: 'base1-58',
              name: 'Pikachu',
              number: '58',
              collectorNumber: '58/102',
              setId: 'base1',
              setName: 'Base',
              imageSmall: '',
              imageLarge: '',
              score: 100,
              price: {
                cardId: 'base1-58',
                source: 'fallback',
                provider: 'local-fallback',
                fetchedAt: '2026-12-27T00:00:00.000Z',
                tcgplayer: { variants: { normal: { market: 5.76, low: 1.88, high: 1000 } } },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const query = { name: 'Pikachu', collectorNumber: '58/102' };
      const [a, b] = await Promise.all([lookupCards(query), lookupCards(query)]);
      assert.equal(a.matches[0]?.id, 'base1-58');
      assert.equal(b.matches[0]?.id, 'base1-58');
      assert.equal(calls, 1);
      assert.equal(peekLookup(query)?.matches[0]?.name, 'Pikachu');
    } finally {
      globalThis.fetch = originalFetch;
      clearPricingClientCache();
    }
  });
});
