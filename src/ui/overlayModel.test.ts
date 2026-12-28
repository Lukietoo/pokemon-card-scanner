/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectionStatus,
  isRenderableDetection,
  overlapsRejectedBox,
  ocrLookupInput,
  quoteMatchesOcr,
  trackToDetection,
} from './overlayModel';

describe('ocrLookupInput', () => {
  it('requires a name or collector number before pricing', () => {
    assert.equal(ocrLookupInput(undefined), null);
    assert.equal(ocrLookupInput({ rawText: '', confidence: 10 }), null);
    assert.deepEqual(ocrLookupInput({ rawText: 'Charizard 4/102', name: 'Charizard', collectorNumber: '4/102', confidence: 90 }), {
      name: 'Charizard',
      collectorNumber: '4/102',
    });
  });
});

describe('trackToDetection', () => {
  it('maps a priced identified track onto a floating badge payload', () => {
    const detection = trackToDetection(
      {
        trackId: 'card-1',
        bbox: { x: 0.2, y: 0.1, width: 0.3, height: 0.5 },
        status: 'identified',
        ocrResult: { rawText: 'Charizard', name: 'Charizard', collectorNumber: '4/102', confidence: 88 },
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
        fetchedAt: '2026-12-27T00:00:00.000Z',
        cardId: 'base1-4',
      },
      false,
    );

    assert.equal(detection.status, 'matched');
    assert.equal(detection.price, 954.65);
    assert.equal(detection.name, 'Charizard');
    assert.equal(detection.priceSource, 'fallback');
    assert.equal(detection.setName, 'Base');
    assert.equal(detection.eraYear, 'WOTC 1999');
    assert.equal(isRenderableDetection(detection), true);
  });

  it('keeps unidentified tracks in scanning state', () => {
    assert.equal(detectionStatus('detecting', undefined, false), 'scanning');
    assert.equal(detectionStatus('unknown', null, false), 'unmatched');
    assert.equal(isRenderableDetection({ status: 'scanning', price: null }), true);
    assert.equal(isRenderableDetection({ status: 'unmatched', price: null }), false);
    assert.equal(isRenderableDetection({ status: 'matched', price: 0 }), false);
    assert.equal(isRenderableDetection({ status: 'matched', price: null }), false);
    assert.equal(
      overlapsRejectedBox(
        { x: 0.2, y: 0.2, width: 0.3, height: 0.4 },
        [{ x: 0.22, y: 0.21, width: 0.3, height: 0.4 }],
      ),
      true,
    );
    assert.equal(
      detectionStatus(
        'unknown',
        {
          displayName: 'Pikachu',
          setName: 'Base',
          number: '58/102',
          marketPrice: 5.76,
          lowPrice: 1.88,
          highPrice: 1000,
          variant: 'normal',
          source: 'fallback',
          fetchedAt: '2026-12-27T00:00:00.000Z',
        },
        false,
      ),
      'matched',
    );
  });

  it('rejects overlay quotes whose collector number does not match OCR', () => {
    const quote = {
      displayName: 'Raticate',
      setName: 'Base',
      number: '40/102',
      marketPrice: 1.2,
      lowPrice: 0.5,
      highPrice: 3,
      variant: 'normal' as const,
      source: 'fallback' as const,
      fetchedAt: '2026-12-27T00:00:00.000Z',
    };
    assert.equal(quoteMatchesOcr(quote, '15/102'), false);
    assert.equal(quoteMatchesOcr({ ...quote, displayName: 'Charizard', number: '4/102' }, '4/102'), true);
    assert.equal(quoteMatchesOcr({ ...quote, displayName: 'Umbreon VMAX', number: '215/203' }, '215/208'), true);
    assert.equal(
      quoteMatchesOcr({ ...quote, displayName: 'Raichu', number: '14/62' }, '14/62', 'Dragonite'),
      false,
    );
    assert.equal(
      quoteMatchesOcr({ ...quote, displayName: 'Charizard', number: '4/102' }, undefined, 'Charizard'),
      false,
    );
    assert.equal(
      quoteMatchesOcr({ ...quote, displayName: 'Pikachu', number: '58/102' }, undefined, 'Pikachu'),
      true,
    );
  });
});

describe('identified but unpriced', () => {
  const quote = {
    displayName: 'Charizard', setName: 'Base', number: '4/102',
    marketPrice: null, lowPrice: null, highPrice: null,
    variant: 'holofoil' as const, source: 'fallback' as const,
    fetchedAt: '2026-12-28T00:00:00Z', cardId: 'base1-4',
  };
  it('preserves verified card identity without inventing a price', () => {
    for (const price of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(detectionStatus('photo-identified', { ...quote, marketPrice: price }, false), 'unpriced');
      assert.equal(isRenderableDetection({status: 'unpriced', price}), true);
    }
    assert.equal(detectionStatus('photo-identified', null, false), 'unmatched');
    assert.equal(detectionStatus('photo-identified', quote, true), 'scanning');
  });
});
