import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CatalogCard } from '../../src/types';
import {
  nameSimilarity,
  parseCollectorNumber,
  rankCatalogMatches,
  scoreCatalogCard,
} from '../../src/pricing/fuzzyMatch';
import { lookupCacheKey, nameNumberKey } from '../../src/pricing/lookupKey';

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
  {
    id: 'base4-4',
    name: 'Charizard',
    number: '4',
    hp: '120',
    rarity: 'Rare Holo',
    setId: 'base4',
    setName: 'Base Set 2',
    printedTotal: 130,
    imageSmall: '',
    imageLarge: '',
  },
  {
    id: 'sv3pt5-199',
    name: 'Charizard ex',
    number: '199',
    hp: '330',
    rarity: 'Special Illustration Rare',
    setId: 'sv3pt5',
    setName: '151',
    printedTotal: 165,
    imageSmall: '',
    imageLarge: '',
  },
  {
    id: 'base1-58',
    name: 'Pikachu',
    number: '58',
    hp: '40',
    rarity: 'Common',
    setId: 'base1',
    setName: 'Base',
    printedTotal: 102,
    imageSmall: '',
    imageLarge: '',
  },
];

describe('fuzzy card-to-printing matching', () => {
  it('parses collector numbers with totals and leading zeros', () => {
    assert.deepEqual(parseCollectorNumber('4/102'), { number: '4', printedTotal: 102 });
    assert.deepEqual(parseCollectorNumber('004 / 102'), { number: '4', printedTotal: 102 });
    assert.deepEqual(parseCollectorNumber('GG69'), { number: 'GG69' });
    assert.deepEqual(parseCollectorNumber('199/165'), { number: '199', printedTotal: 165 });
    assert.deepEqual(parseCollectorNumber('4/62'), { number: '4', printedTotal: 62 });
    assert.deepEqual(parseCollectorNumber('004/062'), { number: '4', printedTotal: 62 });
    assert.deepEqual(parseCollectorNumber('TG05'), { number: 'TG5' });
    assert.deepEqual(parseCollectorNumber('TG01/TG30'), { number: 'TG1', printedTotal: 30 });
    assert.deepEqual(parseCollectorNumber('GG69/GG70'), { number: 'GG69', printedTotal: 70 });
    assert.deepEqual(parseCollectorNumber('RC29/RC32'), { number: 'RC29', printedTotal: 32 });
    assert.deepEqual(parseCollectorNumber('SV49/SV94'), { number: 'SV49', printedTotal: 94 });
    assert.deepEqual(parseCollectorNumber('SVP 085'), { number: 'SVP85' });
    assert.deepEqual(parseCollectorNumber('SVP085'), { number: 'SVP85' });
    assert.deepEqual(parseCollectorNumber('SWSH260'), { number: 'SWSH260' });
    assert.deepEqual(parseCollectorNumber('HGSS01'), { number: 'HGSS1' });
  });

  it('scores exact name and collector number above near misses', () => {
    const exact = scoreCatalogCard(catalog[0], { name: 'Charizard', collectorNumber: '4/102', hp: '120' });
    const wrongSet = scoreCatalogCard(catalog[1], { name: 'Charizard', collectorNumber: '4/102', hp: '120' });
    const pikachu = scoreCatalogCard(catalog[3], { name: 'Charizard', collectorNumber: '4/102' });
    assert.ok(exact > wrongSet);
    assert.ok(exact > pikachu);
  });

  it('ranks Base Charizard 4/102 ahead of Base Set 2 and 151 prints', () => {
    const matches = rankCatalogMatches(catalog, { name: 'Charizard', collectorNumber: '4/102' });
    assert.equal(matches[0]?.id, 'base1-4');
    assert.ok((matches[0]?.score ?? 0) > (matches[1]?.score ?? 0));
  });

  it('matches OCR-like Charizard ex 199/165 to the 151 SIR print', () => {
    const matches = rankCatalogMatches(catalog, {
      name: 'Charlzard ex',
      collectorNumber: '199/165',
      rawText: 'Charizard ex 199/165 HP 330',
    });
    assert.equal(matches[0]?.id, 'sv3pt5-199');
  });

  it('treats similar names as closer than unrelated names', () => {
    assert.ok(nameSimilarity('Charizard', 'Charizard') === 1);
    assert.ok(nameSimilarity('Charizard', 'Charlzard') > nameSimilarity('Charizard', 'Pikachu'));
  });

  it('normalizes name and number cache keys', () => {
    assert.equal(nameNumberKey('Charizard', '004/102'), nameNumberKey('charizard', '4/102'));
    assert.equal(lookupCacheKey({ name: 'Pikachu', collectorNumber: '58/102' }), 'pikachu|58|102');
  });
});
