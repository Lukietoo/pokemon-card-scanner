/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eraForCard, formatEraYear, setIdFromCardId } from './cardEra';

describe('card era labels', () => {
  it('reads set id from overlay card ids and maps era/year', () => {
    assert.equal(setIdFromCardId('base1-4'), 'base1');
    assert.equal(setIdFromCardId('sv3pt5-199'), 'sv3pt5');
    assert.deepEqual(eraForCard('base1-4', 'Base'), { era: 'WOTC', year: '1999' });
    assert.equal(formatEraYear('sv3pt5-199', '151'), 'Scarlet & Violet 2023');
    assert.equal(formatEraYear(undefined, 'Base'), 'WOTC 1999');
    assert.equal(formatEraYear('hgss4-12', 'HS—Triumphant'), 'HeartGold & SoulSilver 2010');
  });
});
