/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyPokemonCardText, scoreCardAppearance } from './cardGate';
import { detectCardsFromRaster } from './detectCards';
import { createRaster, type RasterImage } from './imageOps';
import { parseOcrText } from './parseOcr';
import { createCardTracker } from './tracker';

describe('card vs non-card gate', () => {
  it('rejects blank paper, desk blobs, and wrong-aspect rectangles', () => {
    const blank = createRaster(360, 480, 236);
    fillRect(blank, 90, 70, 160, 224, [242, 242, 238]);
    assert.equal(detectCardsFromRaster(blank).length, 0);

    const desk = createRaster(360, 480, 42);
    fillRect(desk, 40, 80, 210, 90, [96, 72, 48]);
    assert.equal(detectCardsFromRaster(desk).length, 0);

    const square = createRaster(360, 480, 28);
    fillRect(square, 80, 80, 180, 180, [232, 196, 64]);
    fillRect(square, 88, 88, 164, 164, [214, 72, 48]);
    assert.equal(detectCardsFromRaster(square).length, 0);
  });

  it('rejects skin-tone face regions and unstructured monitor rectangles', () => {
    const face = createRaster(320, 420, 30);
    fillRect(face, 80, 50, 150, 210, [214, 164, 132]);
    const faceScore = scoreCardAppearance(face, { x: 80, y: 50, width: 150, height: 210 });
    assert.equal(faceScore.isCardLike, false);
    assert.ok(faceScore.skinRatio > 0.4);

    const monitor = createRaster(480, 280, 18);
    fillRect(monitor, 40, 30, 400, 220, [22, 24, 28]);
    fillRect(monitor, 52, 42, 376, 196, [48, 92, 168]);
    assert.equal(detectCardsFromRaster(monitor).length, 0);
  });

  it('accepts a framed Pokémon card rectangle', () => {
    const raster = createRaster(360, 480, 28);
    paintCard(raster, { x: 90, y: 70, width: 160, height: 224 });
    const cards = detectCardsFromRaster(raster);
    assert.equal(cards.length, 1);
    const appearance = scoreCardAppearance(raster, cards[0].bbox);
    assert.equal(appearance.isCardLike, true);
    assert.ok(appearance.cardConfidence >= 0.5);
  });

  it('rejects non-Pokémon OCR text from books, phones, and monitors', () => {
    const book = classifyPokemonCardText({
      rawText: 'Chapter 4 Introduction ISBN 978-0-123456-78-9 Paperback',
      name: 'Introduction',
    });
    assert.equal(book.isPokemonCard, false);
    assert.equal(book.rejectedAsNonCard, true);

    const phone = classifyPokemonCardText({
      rawText: 'iPhone Settings Wi-Fi Bluetooth Volume',
      name: 'Settings',
    });
    assert.equal(phone.isPokemonCard, false);

    const monitor = classifyPokemonCardText({
      rawText: 'HDMI Monitor DisplayPort 1920x1080',
    });
    assert.equal(monitor.isPokemonCard, false);
  });

  it('accepts real Pokémon card OCR signals and exposes gate fields', () => {
    const parsed = parseOcrText({
      titleText: 'Charizard HP 120',
      hpText: 'HP 120',
      numberText: '4/102',
      fullText: 'Stage 2 Weakness Resistance Retreat',
      confidence: 88,
    });
    assert.equal(parsed.isPokemonCard, true);
    assert.ok(parsed.cardConfidence > 0.5);
    assert.equal(parsed.collectorNumber, '4/102');
    assert.equal(parsed.name, 'Charizard');

    const trainer = classifyPokemonCardText({
      rawText: 'Professor Oak Trainer Supporter 88/102',
      collectorNumber: '88/102',
    });
    assert.equal(trainer.isPokemonCard, true);
  });

  it('does not identify or keep non-card OCR tracks', () => {
    const tracker = createCardTracker();
    tracker.update([{ bbox: { x: 0.2, y: 0.2, width: 0.18, height: 0.26 } }]);
    const trackId = tracker.snapshot()[0].trackId;
    tracker.applyOcr(trackId, {
      rawText: 'Chapter 4 Introduction ISBN 978-0-123456-78-9',
      name: 'Introduction',
      confidence: 80,
    });
    assert.equal(tracker.snapshot().length, 0);
  });
});

function paintCard(raster: RasterImage, card: { x: number; y: number; width: number; height: number }): void {
  fillRect(raster, card.x, card.y, card.width, card.height, [232, 196, 64]);
  fillRect(raster, card.x + 4, card.y + 4, card.width - 8, card.height - 8, [247, 241, 222]);
  fillRect(raster, card.x + 6, card.y + 6, card.width - 12, Math.round(card.height * 0.13), [255, 253, 246]);
  fillRect(
    raster,
    card.x + 8,
    card.y + Math.round(card.height * 0.18),
    card.width - 16,
    Math.round(card.height * 0.58),
    [214, 72, 48],
  );
  fillRect(raster, card.x + 6, card.y + Math.round(card.height * 0.84), card.width - 12, Math.round(card.height * 0.13), [
    255, 253, 246,
  ]);
}

function fillRect(
  raster: RasterImage,
  x: number,
  y: number,
  width: number,
  height: number,
  color: [number, number, number],
): void {
  for (let yy = y; yy < y + height; yy += 1) {
    for (let xx = x; xx < x + width; xx += 1) {
      if (xx < 0 || yy < 0 || xx >= raster.width || yy >= raster.height) continue;
      const i = (yy * raster.width + xx) * 4;
      raster.data[i] = color[0];
      raster.data[i + 1] = color[1];
      raster.data[i + 2] = color[2];
      raster.data[i + 3] = 255;
    }
  }
}
