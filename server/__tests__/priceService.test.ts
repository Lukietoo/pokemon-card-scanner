import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CardMatch, CardPriceQuote, CatalogCard } from '../../src/types';
import { PriceService, type FallbackRecord } from '../priceService';
import { fetchJson, tcgdexIdFromPokemonTcg, UPSTREAM_TIMEOUT_MS, UpstreamError } from '../pokemonTcg';

const catalog: CatalogCard[] = [
  {
    id: 'base1-4',
    name: 'Charizard',
    number: '4',
    hp: '120',
    rarity: 'Rare Holo',
    setId: 'base1',
    setName: 'Base',
    printedTotal: 102,
    imageSmall: '',
    imageLarge: '',
  },
];

const fallbackPrices: Record<string, FallbackRecord> = {
  'base1-4': {
    id: 'base1-4',
    name: 'Charizard',
    number: '4',
    hp: '120',
    rarity: 'Rare Holo',
    setName: 'Base',
    printedTotal: 102,
    tcgplayer: {
      prices: {
        holofoil: { market: 954.65, low: 499.99, mid: 587.98, high: 3499.1 },
      },
    },
  },
  'swsh12pt5gg-GG69': {
    id: 'swsh12pt5gg-GG69',
    name: 'Giratina VSTAR',
    number: 'GG69',
    hp: '280',
    rarity: 'Rare Secret',
    setName: 'Crown Zenith Galarian Gallery',
    printedTotal: 70,
    tcgplayer: {
      prices: {
        holofoil: { market: 312.45, low: 249.99, mid: 309, high: 899 },
      },
    },
  },
};

function liveQuote(cardId: string, market: number): CardPriceQuote {
  return {
    cardId,
    source: 'live',
    provider: 'pokemontcg',
    fetchedAt: '2026-12-27T12:00:00.000Z',
    tcgplayer: { variants: { holofoil: { market, low: market - 10, high: market + 50 } } },
  };
}

function liveMatch(cardId: string, name: string): CardMatch {
  return {
    id: cardId,
    name,
    number: '4',
    collectorNumber: '4/102',
    setId: 'base1',
    setName: 'Base',
    imageSmall: '',
    imageLarge: '',
    score: 100,
  };
}

describe('price service resilience', () => {
  it('falls back to the bundled dataset when the live API rate-limits', async () => {
    const service = new PriceService({
      catalog,
      fallbackPrices,
      searchLive: async () => {
        throw new UpstreamError('HTTP 429', 'rate-limit', 429);
      },
      getLiveCard: async () => {
        throw new UpstreamError('HTTP 429', 'rate-limit', 429);
      },
      getSecondaryQuote: async () => {
        throw new UpstreamError('HTTP 429', 'rate-limit', 429);
      },
    });

    const quote = await service.resolvePrice('base1-4');
    assert.equal(quote.source, 'fallback');
    assert.equal(quote.provider, 'local-fallback');
    assert.equal(quote.tcgplayer?.variants.holofoil?.market, 954.65);
    assert.equal(service.stats().upstreamCoolingDown, true);
  });

  it('uses TCGdex when Pokémon TCG API fails and TCGdex returns variants', async () => {
    const service = new PriceService({
      catalog,
      fallbackPrices,
      getLiveCard: async () => {
        throw new UpstreamError('HTTP 502', 'server', 502);
      },
      getSecondaryQuote: async (cardId) => ({
        cardId,
        source: 'live',
        provider: 'tcgdex',
        fetchedAt: '2026-12-27T12:00:00.000Z',
        tcgplayer: { variants: { holofoil: { market: 1019.67, low: 490, high: 3499.1 } } },
      }),
    });

    const quote = await service.resolvePrice('base1-4');
    assert.equal(quote.provider, 'tcgdex');
    assert.equal(quote.tcgplayer?.variants.holofoil?.market, 1019.67);
  });

  it('keeps using TCGdex for other cards while Pokémon TCG is rate-limited', async () => {
    let primaryCalls = 0;
    const secondaryCalls: string[] = [];
    const service = new PriceService({
      catalog,
      fallbackPrices,
      getLiveCard: async () => {
        primaryCalls += 1;
        throw new UpstreamError('HTTP 429', 'rate-limit', 429);
      },
      getSecondaryQuote: async (cardId) => {
        secondaryCalls.push(cardId);
        return { ...liveQuote(cardId, 42), provider: 'tcgdex' };
      },
    });

    const first = await service.resolvePrice('base1-4');
    const second = await service.resolvePrice('swsh12pt5gg-GG69');
    assert.equal(first.provider, 'tcgdex');
    assert.equal(second.provider, 'tcgdex');
    assert.equal(second.source, 'live');
    assert.equal(second.tcgplayer?.variants.holofoil?.market, 42);
    assert.equal(primaryCalls, 1);
    assert.deepEqual(secondaryCalls, ['base1-4', 'swsh12pt5gg-GG69']);
    assert.deepEqual(service.stats().providersCoolingDown, { pokemontcg: true, tcgdex: false });
  });

  it('still gives a live AR overlay quote after primary search rate-limits', async () => {
    let primaryCardCalls = 0;
    const service = new PriceService({
      catalog,
      fallbackPrices,
      searchLive: async () => { throw new UpstreamError('HTTP 429', 'rate-limit', 429); },
      getLiveCard: async (cardId) => {
        primaryCardCalls += 1;
        return { match: liveMatch(cardId, 'Charizard'), quote: liveQuote(cardId, 100) };
      },
      getSecondaryQuote: async (cardId) => ({ ...liveQuote(cardId, 42), provider: 'tcgdex' }),
    });

    const overlay = await service.overlay('Charizard', '4/102');
    assert.equal(overlay?.marketPrice, 42);
    assert.equal(overlay?.source, 'live');
    assert.equal(primaryCardCalls, 0);
  });

  it('a missing card does not suppress other Pokémon TCG requests', async () => {
    const primaryCalls: string[] = [];
    const service = new PriceService({
      catalog,
      fallbackPrices,
      getLiveCard: async (cardId) => {
        primaryCalls.push(cardId);
        if (cardId === 'missing-card') throw new UpstreamError('HTTP 404', 'http', 404);
        return { match: liveMatch(cardId, 'Charizard'), quote: liveQuote(cardId, 980) };
      },
      getSecondaryQuote: async () => {
        throw new UpstreamError('HTTP 404', 'http', 404);
      },
    });

    assert.equal((await service.resolvePrice('missing-card')).source, 'fallback');
    const next = await service.resolvePrice('base1-4');
    assert.equal(next.provider, 'pokemontcg');
    assert.equal(next.source, 'live');
    assert.deepEqual(primaryCalls, ['missing-card', 'base1-4']);
  });

  it('resumes Pokémon TCG after its own cooldown while TCGdex is still cooling down', async () => {
    let now = 0;
    let primaryCalls = 0;
    let secondaryCalls = 0;
    const service = new PriceService({
      catalog,
      fallbackPrices,
      now: () => now,
      getLiveCard: async (cardId) => {
        primaryCalls += 1;
        if (now === 0) throw new UpstreamError('HTTP 502', 'server', 502);
        return { match: liveMatch(cardId, 'Charizard'), quote: liveQuote(cardId, 980) };
      },
      getSecondaryQuote: async () => {
        secondaryCalls += 1;
        throw new UpstreamError('HTTP 429', 'rate-limit', 429);
      },
    });

    assert.equal((await service.resolvePrice('missing-card')).source, 'fallback');
    now = 20_001;
    const next = await service.resolvePrice('base1-4');
    assert.equal(next.provider, 'pokemontcg');
    assert.equal(next.source, 'live');
    assert.equal(primaryCalls, 2);
    assert.equal(secondaryCalls, 1);
  });

  it('returns cached live quotes on the next lookup without another upstream call', async () => {
    let liveCalls = 0;
    const service = new PriceService({
      catalog,
      fallbackPrices,
      getLiveCard: async (cardId) => {
        liveCalls += 1;
        return { match: liveMatch(cardId, 'Charizard'), quote: liveQuote(cardId, 980) };
      },
    });

    const first = await service.resolvePrice('base1-4');
    const second = await service.resolvePrice('base1-4');
    assert.equal(first.source, 'live');
    assert.equal(second.source, 'cached');
    assert.equal(second.tcgplayer?.variants.holofoil?.market, 980);
    assert.equal(liveCalls, 1);
  });

  it('deduplicates concurrent price lookups for the same card', async () => {
    let liveCalls = 0;
    const service = new PriceService({
      catalog,
      fallbackPrices,
      getLiveCard: async (cardId) => {
        liveCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { match: liveMatch(cardId, 'Charizard'), quote: liveQuote(cardId, 980) };
      },
    });

    const [a, b, c] = await Promise.all([
      service.resolvePrice('base1-4'),
      service.resolvePrice('base1-4'),
      service.resolvePrice('base1-4'),
    ]);
    assert.equal(a.tcgplayer?.variants.holofoil?.market, 980);
    assert.equal(b.cardId, 'base1-4');
    assert.equal(c.source, 'live');
    assert.equal(liveCalls, 1);
  });

  it('builds a compact overlay quote from name and number, including fallback-only prints', async () => {
    const service = new PriceService({
      catalog,
      fallbackPrices,
      searchLive: async () => [],
      getLiveCard: async () => {
        throw new UpstreamError('timeout', 'timeout');
      },
      getSecondaryQuote: async () => {
        throw new UpstreamError('timeout', 'timeout');
      },
    });

    const overlay = await service.overlay('Charizard', '4/102');
    assert.equal(overlay?.displayName, 'Charizard');
    assert.equal(overlay?.number, '4/102');
    assert.equal(overlay?.marketPrice, 954.65);
    assert.equal(overlay?.source, 'fallback');

    const giratina = await service.overlay('Giratina VSTAR', 'GG69/GG70');
    assert.equal(giratina?.displayName, 'Giratina VSTAR');
    assert.equal(giratina?.marketPrice, 312.45);

    const peeked = service.peekOverlay('Charizard', '4/102');
    assert.equal(peeked?.marketPrice, 954.65);
  });

  it('maps Pokémon TCG ids onto TCGdex ids', () => {
    assert.equal(tcgdexIdFromPokemonTcg('sv3pt5-199'), 'sv03.5-199');
    assert.equal(tcgdexIdFromPokemonTcg('swsh12pt5gg-GG69'), 'swsh12.5gg-GG69');
    assert.equal(tcgdexIdFromPokemonTcg('base1-4'), 'base1-4');
  });
});

describe('upstream timeouts', () => {
  it('aborts slow upstream requests with AbortController', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input: string | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error('missing abort signal'));
          return;
        }
        signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as typeof fetch;

    try {
      await assert.rejects(() => fetchJson('https://example.test/slow', 40), (error: unknown) => {
        assert.ok(error instanceof UpstreamError);
        assert.equal(error.kind, 'timeout');
        return true;
      });
      assert.ok(UPSTREAM_TIMEOUT_MS <= 3000);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('server cache bounds', () => {
  it('keeps caches bounded when every request is a new query', async () => {
    const service = new PriceService({
      catalog,
      fallbackPrices,
      searchLive: async () => [],
      maxCacheEntries: 50,
    });
    // A public /api/lookup or /api/overlay caller controls the cache key; unique junk must not grow memory forever.
    for (let i = 0; i < 300; i += 1) {
      await service.lookup({ name: `Missingno ${i}`, collectorNumber: `${i}/999` });
      await service.overlay(`Missingno ${i}`, `${i}/999`);
    }
    const stats = service.stats();
    assert.ok(stats.lookupCacheSize <= 50, `lookup cache grew to ${stats.lookupCacheSize}`);
    assert.ok(stats.overlayCacheSize <= 50, `overlay cache grew to ${stats.overlayCacheSize}`);
  });
});
