/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectCardsFromRaster, normalizeDetection } from './detectCards';
import { createRaster, type RasterImage } from './imageOps';

describe('detectCardsFromRaster', () => {
  it('finds a single card on a tabletop', () => {
    const raster = paintScene(360, 480, [{ x: 90, y: 70, width: 160, height: 224 }]);
    const cards = detectCardsFromRaster(raster);
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].bbox, { x: 90, y: 70, width: 160, height: 224 });
    assert.ok(cards[0].bbox.width / cards[0].bbox.height > 0.55);
    assert.ok(cards[0].bbox.width / cards[0].bbox.height < 0.9);
  });

  it('finds every card on a 3x3 binder page without merging boxes', () => {
    const boxes = gridBoxes(3, 3, 360, 480);
    const raster = paintScene(360, 480, boxes);
    const cards = detectCardsFromRaster(raster, { maxCards: 9 });
    assert.equal(cards.length, 9);
    const normalized = cards.map((card) => normalizeDetection(card, raster.width, raster.height));
    for (const card of normalized) {
      assert.ok(card.bbox.x >= 0 && card.bbox.y >= 0);
      assert.ok(card.bbox.x + card.bbox.width <= 1.001);
      assert.ok(card.bbox.y + card.bbox.height <= 1.001);
    }
  });

  it('finds a 2x2 spread as four independent cards', () => {
    const boxes = gridBoxes(2, 2, 400, 400);
    const cards = detectCardsFromRaster(paintScene(400, 400, boxes), { maxCards: 9 });
    assert.equal(cards.length, 4);
  });
});

function gridBoxes(cols: number, rows: number, width: number, height: number) {
  const gap = 10;
  const maxWidth = Math.floor((width * 0.86 - gap * (cols - 1)) / cols);
  const maxHeight = Math.floor((height * 0.86 - gap * (rows - 1)) / rows);
  const cardHeight = Math.min(maxHeight, Math.round(maxWidth * (88 / 63)));
  const cardWidth = Math.round(cardHeight * (63 / 88));
  const gridWidth = cols * cardWidth + (cols - 1) * gap;
  const gridHeight = rows * cardHeight + (rows - 1) * gap;
  const originX = Math.round((width - gridWidth) / 2);
  const originY = Math.round((height - gridHeight) / 2);
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      boxes.push({
        x: originX + col * (cardWidth + gap),
        y: originY + row * (cardHeight + gap),
        width: cardWidth,
        height: cardHeight,
      });
    }
  }
  return boxes;
}

function paintScene(
  width: number,
  height: number,
  cards: Array<{ x: number; y: number; width: number; height: number }>,
): RasterImage {
  const raster = createRaster(width, height, 28);
  for (const card of cards) paintPokemonCard(raster, card);
  return raster;
}

function paintPokemonCard(
  raster: RasterImage,
  card: { x: number; y: number; width: number; height: number },
): void {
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
  fillRect(
    raster,
    card.x + 10,
    card.y + Math.round(card.height * 0.28),
    Math.round(card.width * 0.35),
    Math.round(card.height * 0.22),
    [48, 96, 180],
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
