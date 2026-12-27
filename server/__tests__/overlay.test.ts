import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CardMatch, CardPriceQuote } from '../../src/types';
import { applyConditionMultiplier, CONDITION_MULTIPLIERS } from '../../src/pricing/condition';
import { formatOverlayQuote } from '../../src/pricing/overlay';
import { totalVideoSession } from '../../src/pricing/sessionTotal';

const quote: CardPriceQuote = {
  cardId: 'base1-4',
  source: 'fallback',
  provider: 'local-fallback',
  fetchedAt: '2026-12-27T12:00:00.000Z',
  tcgplayer: {
    variants: {
      holofoil: { market: 954.65, low: 499.99, mid: 587.98, high: 3499.1 },
    },
  },
};

const match: CardMatch = {
  id: 'base1-4',
  name: 'Charizard',
  number: '4',
  printedTotal: 102,
  collectorNumber: '4/102',
  hp: '120',
  rarity: 'Rare Holo',
  setId: 'base1',
  setName: 'Base',
  imageSmall: '',
  imageLarge: '',
  score: 100,
  price: quote,
};

describe('overlay quote formatting', () => {
  it('returns the compact AR overlay shape', () => {
    const overlay = formatOverlayQuote(match);
    assert.deepEqual(
      {
        displayName: overlay.displayName,
        setName: overlay.setName,
        number: overlay.number,
        marketPrice: overlay.marketPrice,
        lowPrice: overlay.lowPrice,
        highPrice: overlay.highPrice,
        variant: overlay.variant,
        source: overlay.source,
        fetchedAt: overlay.fetchedAt,
      },
      {
        displayName: 'Charizard',
        setName: 'Base',
        number: '4/102',
        marketPrice: 954.65,
        lowPrice: 499.99,
        highPrice: 3499.1,
        variant: 'holofoil',
        source: 'fallback',
        fetchedAt: '2026-12-27T12:00:00.000Z',
      },
    );
  });

  it('prefers holofoil market over a missing normal price', () => {
    const overlay = formatOverlayQuote(match, quote);
    assert.equal(overlay.variant, 'holofoil');
    assert.equal(overlay.marketPrice, 954.65);
  });
});

describe('condition multipliers', () => {
  it('applies the published Near Mint through Damaged scale', () => {
    assert.equal(CONDITION_MULTIPLIERS.nearMint, 1);
    assert.equal(applyConditionMultiplier(100, 'nearMint'), 100);
    assert.equal(applyConditionMultiplier(100, 'lightlyPlayed'), 85);
    assert.equal(applyConditionMultiplier(100, 'moderatelyPlayed'), 70);
    assert.equal(applyConditionMultiplier(100, 'heavilyPlayed'), 50);
    assert.equal(applyConditionMultiplier(100, 'damaged'), 30);
  });
});

describe('video session totals', () => {
  it('deduplicates tracked card IDs across repeated video frames', () => {
    const total = totalVideoSession([
      { cardId: 'base1-4', marketPrice: 954.65 },
      { cardId: 'base1-4', marketPrice: 954.65 },
      { cardId: 'swsh7-215', marketPrice: 2264.7 },
    ]);
    assert.equal(total.uniqueCount, 2);
    assert.equal(total.cardCount, 2);
    assert.equal(total.totalValue, 3219.35);
  });

  it('sums quantities when dedupe is disabled', () => {
    const total = totalVideoSession(
      [
        { cardId: 'base1-58', marketPrice: 5.76, quantity: 3 },
        { cardId: 'sv3pt5-199', marketPrice: 323.37, quantity: 1 },
      ],
      { dedupeTrackedIds: false },
    );
    assert.equal(total.cardCount, 4);
    assert.equal(total.uniqueCount, 2);
    assert.equal(total.totalValue, 340.65);
  });

  it('falls back to name and number when card IDs are missing', () => {
    const total = totalVideoSession([
      { name: 'Gengar', number: '5/62', marketPrice: 223.38 },
      { name: 'gengar', number: '05/62', marketPrice: 223.38 },
    ]);
    assert.equal(total.uniqueCount, 1);
    assert.equal(total.totalValue, 223.38);
  });
});
