import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { CatalogCard } from '../../src/types';
import { ERA_LABELS, eraForCardId, type TcgEra } from '../../src/pricing/eras';
import {
  collectorNumbersMatch,
  parseCollectorNumber,
  rankCatalogMatches,
} from '../../src/pricing/fuzzyMatch';
import { lookupCacheKey, nameNumberKey } from '../../src/pricing/lookupKey';
import { clearOverlayCache, lookupOverlayQuote } from '../../src/pricing/overlay';
import { PriceService, type FallbackRecord } from '../priceService';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function loadMatchCatalog(): Promise<{ catalog: CatalogCard[]; fallbackPrices: Record<string, FallbackRecord> }> {
  const catalog = JSON.parse(await readFile(path.join(ROOT, 'server/data/catalog.json'), 'utf8')) as CatalogCard[];
  const fallbackPrices = JSON.parse(
    await readFile(path.join(ROOT, 'server/data/fallback-prices.json'), 'utf8'),
  ) as Record<string, FallbackRecord>;
  const seen = new Set(catalog.map((card) => card.id));
  const extra = Object.values(fallbackPrices)
    .filter((record) => !seen.has(record.id))
    .map((record) => ({
      id: record.id,
      name: record.name,
      number: record.number,
      hp: record.hp ?? null,
      rarity: record.rarity ?? null,
      setId: record.id.split('-')[0] ?? record.id,
      setName: record.setName ?? 'Unknown set',
      printedTotal: record.printedTotal ?? null,
      imageSmall: record.images?.small ?? '',
      imageLarge: record.images?.large ?? record.images?.small ?? '',
    }));
  return { catalog: [...catalog, ...extra], fallbackPrices };
}

function offlineService(catalog: CatalogCard[], fallbackPrices: Record<string, FallbackRecord>): PriceService {
  return new PriceService({
    catalog,
    fallbackPrices,
    searchLive: async () => [],
    getLiveCard: async () => {
      throw new Error('offline');
    },
    getSecondaryQuote: async () => {
      throw new Error('offline');
    },
  });
}

const ERA_CASES: Array<{
  era: TcgEra;
  name: string;
  collectorNumber: string;
  id: string;
}> = [
  { era: 'wotc', name: 'Charizard', collectorNumber: '4/102', id: 'base1-4' },
  { era: 'wotc', name: 'Shining Charizard', collectorNumber: '107/105', id: 'neo4-107' },
  { era: 'wotc', name: 'Lugia', collectorNumber: '9/111', id: 'neo1-9' },
  { era: 'ex', name: 'Charizard ★ δ', collectorNumber: '100/101', id: 'ex15-100' },
  { era: 'ex', name: 'Rayquaza ★', collectorNumber: '107/107', id: 'ex8-107' },
  { era: 'ex', name: 'Umbreon ★', collectorNumber: '17/17', id: 'pop5-17' },
  { era: 'dp-platinum', name: 'Garchomp C LV.X', collectorNumber: '145/147', id: 'pl3-145' },
  { era: 'dp-platinum', name: 'Charizard', collectorNumber: '103/100', id: 'dp7-103' },
  { era: 'dp-platinum', name: 'Milotic', collectorNumber: 'SH7', id: 'pl3-SH7' },
  { era: 'hgss', name: 'Umbreon', collectorNumber: '86/90', id: 'hgss3-86' },
  { era: 'hgss', name: 'Rayquaza', collectorNumber: 'SL10', id: 'col1-SL10' },
  { era: 'hgss', name: 'Lugia', collectorNumber: 'SL7', id: 'col1-SL7' },
  { era: 'bw', name: 'Charizard', collectorNumber: '136/135', id: 'bw8-136' },
  { era: 'bw', name: 'Rayquaza', collectorNumber: '128/124', id: 'bw6-128' },
  { era: 'bw', name: 'Mewtwo-EX', collectorNumber: '98/99', id: 'bw4-98' },
  { era: 'xy', name: 'Charizard', collectorNumber: '11/108', id: 'xy12-11' },
  { era: 'xy', name: 'Pikachu', collectorNumber: 'RC29/RC32', id: 'g1-RC29' },
  { era: 'xy', name: 'M Charizard-EX', collectorNumber: '107/106', id: 'xy2-107' },
  { era: 'sm', name: 'Latias & Latios-GX', collectorNumber: '170/181', id: 'sm9-170' },
  { era: 'sm', name: 'Charizard-GX', collectorNumber: 'SV49/SV94', id: 'sma-SV49' },
  { era: 'sm', name: 'Pikachu', collectorNumber: '241/236', id: 'sm12-241' },
  { era: 'swsh', name: 'Umbreon VMAX', collectorNumber: '215/203', id: 'swsh7-215' },
  { era: 'swsh', name: 'Giratina VSTAR', collectorNumber: 'GG69/GG70', id: 'swsh12pt5gg-GG69' },
  { era: 'swsh', name: 'Charizard V', collectorNumber: 'SWSH260', id: 'swshp-SWSH260' },
  { era: 'sv', name: 'Charizard ex', collectorNumber: '199/165', id: 'sv3pt5-199' },
  { era: 'sv', name: 'Umbreon ex', collectorNumber: '161/131', id: 'sv8pt5-161' },
  { era: 'sv', name: "Team Rocket's Mewtwo ex", collectorNumber: '231/182', id: 'sv10-231' },
  { era: 'sv', name: 'Pikachu with Grey Felt Hat', collectorNumber: 'SVP 085', id: 'svp-85' },
  { era: 'mega', name: 'Mega Charizard X ex', collectorNumber: '125/94', id: 'me2-125' },
  { era: 'mega', name: 'Mega Rayquaza ex', collectorNumber: '138/103', id: 'me6-138' },
];

const NON_CARD_INPUTS = [
  'iPhone 16 Pro',
  'Starbucks',
  'Chapter 4',
  'Receipt Total $12.50',
  'Hello World',
  'Exit Only',
  'xkq9z plm2',
  'asdf qwer',
];

describe('expanded fallback catalog coverage', () => {
  it('contains 200+ iconic cards spanning every era from WOTC through 2026', async () => {
    const { fallbackPrices } = await loadMatchCatalog();
    const ids = Object.keys(fallbackPrices);
    assert.ok(ids.length >= 200, `expected 200+ fallback cards, got ${ids.length}`);

    const eras = new Set(ids.map((id) => eraForCardId(id)).filter(Boolean));
    for (const era of Object.keys(ERA_LABELS) as TcgEra[]) {
      assert.ok(eras.has(era), `fallback catalog is missing era ${era}`);
    }

    for (const record of Object.values(fallbackPrices)) {
      const prices = record.tcgplayer?.prices ?? {};
      const hasPrice = Object.values(prices).some(
        (block) =>
          typeof block?.market === 'number' ||
          typeof block?.mid === 'number' ||
          typeof block?.low === 'number' ||
          typeof block?.high === 'number',
      );
      assert.ok(hasPrice, `${record.id} is missing market pricing`);
      assert.ok(record.number, `${record.id} is missing a collector number`);
      assert.ok(record.setName, `${record.id} is missing a set name`);
    }
  });
});

describe('era collector-number matching', () => {
  it('normalizes leading zeros and subset prefixes across cache keys', () => {
    assert.equal(nameNumberKey('Charizard', '004/102'), nameNumberKey('Charizard', '4/102'));
    assert.equal(nameNumberKey('Gengar', '05/62'), nameNumberKey('Gengar', '5/62'));
    assert.equal(nameNumberKey('Pikachu', '025/165'), nameNumberKey('Pikachu', '25/165'));
    assert.equal(nameNumberKey('Flareon', 'TG05'), nameNumberKey('Flareon', 'TG5'));
    assert.equal(nameNumberKey('Hisuian Voltorb', 'GG01'), nameNumberKey('Hisuian Voltorb', 'GG1'));
    assert.equal(lookupCacheKey({ name: 'Giratina VSTAR', collectorNumber: 'GG69/GG70' }), 'giratina vstar|GG69|70');
    assert.ok(collectorNumbersMatch('SVP085', 'SVP 085', 'svp'));
    assert.ok(collectorNumbersMatch('SVP085', '085', 'svp'));
    assert.ok(collectorNumbersMatch('SWSH260', 'SWSH260', 'swshp'));
    assert.deepEqual(parseCollectorNumber('SM167'), { number: 'SM167' });
    assert.deepEqual(parseCollectorNumber('XY121'), { number: 'XY121' });
    assert.deepEqual(parseCollectorNumber('BW50'), { number: 'BW50' });
    assert.deepEqual(parseCollectorNumber('DP01'), { number: 'DP1' });
    assert.deepEqual(parseCollectorNumber('SL10'), { number: 'SL10' });
  });

  it('matches iconic printings from every era using noisy OCR names and numbers', async () => {
    const { catalog } = await loadMatchCatalog();
    for (const testCase of ERA_CASES) {
      const matches = rankCatalogMatches(catalog, {
        name: testCase.name,
        collectorNumber: testCase.collectorNumber,
      });
      assert.equal(matches[0]?.id, testCase.id, `${testCase.era} ${testCase.name} ${testCase.collectorNumber}`);
    }

    const typo = rankCatalogMatches(catalog, { name: 'Charlzard', collectorNumber: '004/102' });
    assert.equal(typo[0]?.id, 'base1-4');
    const pikachu = rankCatalogMatches(catalog, { name: 'Plkachu', collectorNumber: '58/102' });
    assert.equal(pikachu[0]?.id, 'base1-58');
    const gallery = rankCatalogMatches(catalog, { name: 'Flareon', collectorNumber: 'TG01/TG30' });
    assert.equal(gallery[0]?.id, 'swsh9tg-TG01');
  });
});

describe('strict non-card rejection', () => {
  it('returns no fallback matches for non-Pokémon OCR text', async () => {
    const { catalog } = await loadMatchCatalog();
    for (const text of NON_CARD_INPUTS) {
      assert.deepEqual(rankCatalogMatches(catalog, { name: text }), [], text);
      assert.deepEqual(rankCatalogMatches(catalog, { rawText: text }), [], text);
    }
  });

  it('returns empty lookup matches and a null overlay quote for non-card queries', async () => {
    const { catalog, fallbackPrices } = await loadMatchCatalog();
    const service = offlineService(catalog, fallbackPrices);

    for (const text of NON_CARD_INPUTS) {
      const lookup = await service.lookup({ name: text });
      assert.equal(lookup.matches.length, 0, text);
      const overlay = await service.overlay(text);
      assert.equal(overlay, null, text);
    }

    const charizard = await service.overlay('Charlzard', '4/102');
    assert.equal(charizard?.displayName, 'Charizard');
    assert.equal(charizard?.number, '4/102');
  });

  it('does not accept live API hits that fail card verification', async () => {
    const { catalog, fallbackPrices } = await loadMatchCatalog();
    const service = new PriceService({
      catalog,
      fallbackPrices,
      searchLive: async () => [
        {
          id: 'base1-4',
          name: 'Charizard',
          number: '4',
          printedTotal: 102,
          collectorNumber: '4/102',
          setId: 'base1',
          setName: 'Base',
          imageSmall: '',
          imageLarge: '',
          score: 100,
        },
      ],
      getLiveCard: async () => {
        throw new Error('offline');
      },
      getSecondaryQuote: async () => {
        throw new Error('offline');
      },
    });

    const lookup = await service.lookup({ name: 'Starbucks' });
    assert.equal(lookup.matches.length, 0);
    assert.equal(await service.overlay('Starbucks'), null);
  });

  it('returns null from lookupOverlayQuote for non-card names', async () => {
    clearOverlayCache();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/api/overlay')) {
        return new Response(JSON.stringify({ error: 'No overlay quote for that name and number' }), { status: 404 });
      }
      return new Response(JSON.stringify({ query: {}, matches: [], liveApiAvailable: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      for (const text of NON_CARD_INPUTS) {
        assert.equal(await lookupOverlayQuote({ name: text }), null, text);
      }
    } finally {
      globalThis.fetch = originalFetch;
      clearOverlayCache();
    }
  });
});
