import { aspectLooksLikePokemonCard, scoreCardAppearance } from './cardGate';
import { type CropRegion, type RasterImage } from './imageOps';

export interface DetectedCard {
  bbox: CropRegion;
  corners: Array<{ x: number; y: number }>;
  score: number;
}

export interface DetectCardsOptions {
  maxCards?: number;
  minAreaRatio?: number;
  maxAreaRatio?: number;
}

const CARD_ASPECT = 63 / 88;

export function detectCardsFromRaster(source: RasterImage, options: DetectCardsOptions = {}): DetectedCard[] {
  const maxCards = options.maxCards ?? 9;
  const minAreaRatio = options.minAreaRatio ?? 0.01;
  const maxAreaRatio = options.maxAreaRatio ?? 0.72;
  const { width, height } = source;
  const frameArea = width * height;
  const mask = buildCardMask(source);
  closeMask(mask, width, height);
  openMask(mask, width, height);

  const components = connectedComponents(mask, width, height);
  const candidates: DetectedCard[] = [];

  for (const component of components) {
    const splits = splitMergedComponent(mask, width, height, component);
    for (const piece of splits) {
      const detected = componentToCard(piece, width, height, frameArea, minAreaRatio, maxAreaRatio);
      if (!detected) continue;
      const appearance = scoreCardAppearance(source, detected.bbox);
      if (!appearance.isCardLike) continue;
      detected.score = detected.score * 0.55 + appearance.cardConfidence * 0.45;
      candidates.push(detected);
    }
  }

  const kept = nonMaxSuppression(candidates, 0.28)
    .map((card) => expandCard(card, width, height, 0.035))
    .filter((card) => card.bbox.width * card.bbox.height < frameArea * maxAreaRatio)
    .slice(0, maxCards);
  kept.sort((a, b) => a.bbox.y - b.bbox.y || a.bbox.x - b.bbox.x);
  return kept;
}

export function normalizeDetection(card: DetectedCard, width: number, height: number): DetectedCard {
  return {
    score: card.score,
    bbox: {
      x: card.bbox.x / width,
      y: card.bbox.y / height,
      width: card.bbox.width / width,
      height: card.bbox.height / height,
    },
    corners: card.corners.map((corner) => ({ x: corner.x / width, y: corner.y / height })),
  };
}

function buildCardMask(source: RasterImage): Uint8Array {
  const { width, height, data } = source;
  const background = estimateBorderColor(source);
  const mask = new Uint8Array(width * height);

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = (y * width + x) * 4;
      const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
      const saturation = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
      const distance =
        Math.abs(data[i] - background[0]) + Math.abs(data[i + 1] - background[1]) + Math.abs(data[i + 2] - background[2]);
      const cardLike = distance > 48 || (saturation > 28 && distance > 26) || (brightness > 150 && distance > 36);
      if (cardLike) mask[y * width + x] = 1;
    }
  }
  return mask;
}

function closeMask(mask: Uint8Array, width: number, height: number): void {
  mask.set(erode(dilate(mask, width, height), width, height));
}

function openMask(mask: Uint8Array, width: number, height: number): void {
  mask.set(dilate(erode(mask, width, height), width, height));
}

function splitMergedComponent(
  mask: Uint8Array,
  width: number,
  height: number,
  component: Component,
): Component[] {
  const aspect = component.width / Math.max(1, component.height);
  const areaRatio = (component.width * component.height) / (width * height);
  const looksMerged =
    areaRatio > 0.2 ||
    component.width > width * 0.38 ||
    component.height > height * 0.5 ||
    aspect > CARD_ASPECT * 1.35 ||
    component.height / Math.max(1, component.width) > (1 / CARD_ASPECT) * 1.35;

  if (!looksMerged) return [component];

  const xCuts = projectionCuts(mask, width, component, 'x');
  const yCuts = projectionCuts(mask, width, component, 'y');
  if (xCuts.length <= 2 && yCuts.length <= 2 && xCuts.length + yCuts.length <= 4) {
    if (xCuts.length <= 2 && yCuts.length <= 2) return [component];
  }

  const pieces: Component[] = [];
  for (let yi = 0; yi < yCuts.length - 1; yi += 1) {
    for (let xi = 0; xi < xCuts.length - 1; xi += 1) {
      const piece = measureRegion(mask, width, xCuts[xi], yCuts[yi], xCuts[xi + 1], yCuts[yi + 1]);
      if (piece && piece.area > 12) pieces.push(piece);
    }
  }
  return pieces.length > 1 ? pieces : [component];
}

function projectionCuts(
  mask: Uint8Array,
  width: number,
  component: Component,
  axis: 'x' | 'y',
): number[] {
  const length = axis === 'x' ? component.width : component.height;
  const density = new Float64Array(length);
  for (let y = component.minY; y <= component.maxY; y += 1) {
    for (let x = component.minX; x <= component.maxX; x += 1) {
      if (!mask[y * width + x]) continue;
      density[axis === 'x' ? x - component.minX : y - component.minY] += 1;
    }
  }

  let max = 0;
  for (const value of density) if (value > max) max = value;
  const gapThreshold = Math.max(1, max * 0.22);
  const origin = axis === 'x' ? component.minX : component.minY;
  const cuts = [origin];
  let inGap = false;
  let gapStart = 0;

  for (let i = 1; i < length - 1; i += 1) {
    const gap = density[i] <= gapThreshold;
    if (gap && !inGap) {
      inGap = true;
      gapStart = i;
    } else if (!gap && inGap) {
      const gapWidth = i - gapStart;
      if (gapWidth >= 2) cuts.push(origin + Math.round((gapStart + i) / 2));
      inGap = false;
    }
  }
  cuts.push((axis === 'x' ? component.maxX : component.maxY) + 1);
  return uniqueSorted(cuts);
}

function componentToCard(
  component: Component,
  frameWidth: number,
  frameHeight: number,
  frameArea: number,
  minAreaRatio: number,
  maxAreaRatio: number,
): DetectedCard | undefined {
  const bbox = {
    x: component.minX,
    y: component.minY,
    width: component.width,
    height: component.height,
  };
  const areaRatio = (bbox.width * bbox.height) / frameArea;
  if (areaRatio < minAreaRatio || areaRatio > maxAreaRatio) return undefined;
  if (bbox.width < 10 || bbox.height < 12) return undefined;
  if (bbox.width > frameWidth * 0.92 && bbox.height > frameHeight * 0.92) return undefined;

  const aspect = bbox.width / bbox.height;
  if (!aspectLooksLikePokemonCard(bbox.width, bbox.height)) return undefined;
  const portrait = aspect <= 1;

  const fill = component.area / Math.max(1, bbox.width * bbox.height);
  if (fill < 0.42) return undefined;

  const aspectScore = portrait
    ? 1 - Math.min(1, Math.abs(aspect - CARD_ASPECT) / 0.28)
    : 1 - Math.min(1, Math.abs(aspect - 1 / CARD_ASPECT) / 0.35);
  const score = fill * 0.55 + aspectScore * 0.45;
  if (score < 0.38) return undefined;

  const x2 = Math.min(frameWidth, bbox.x + bbox.width);
  const y2 = Math.min(frameHeight, bbox.y + bbox.height);
  return {
    bbox: { x: bbox.x, y: bbox.y, width: x2 - bbox.x, height: y2 - bbox.y },
    corners: [
      { x: bbox.x, y: bbox.y },
      { x: x2, y: bbox.y },
      { x: x2, y: y2 },
      { x: bbox.x, y: y2 },
    ],
    score,
  };
}

function expandCard(card: DetectedCard, frameWidth: number, frameHeight: number, ratio: number): DetectedCard {
  const padX = card.bbox.width * ratio;
  const padY = card.bbox.height * ratio;
  const x = Math.max(0, card.bbox.x - padX);
  const y = Math.max(0, card.bbox.y - padY);
  const width = Math.min(frameWidth - x, card.bbox.width + padX * 2);
  const height = Math.min(frameHeight - y, card.bbox.height + padY * 2);
  return {
    score: card.score,
    bbox: { x, y, width, height },
    corners: [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
    ],
  };
}

function nonMaxSuppression(cards: DetectedCard[], iouThreshold: number): DetectedCard[] {
  const sorted = cards.slice().sort((a, b) => b.score - a.score);
  const kept: DetectedCard[] = [];
  for (const card of sorted) {
    if (kept.some((other) => iou(card.bbox, other.bbox) > iouThreshold)) continue;
    kept.push(card);
  }
  return kept;
}

export function iou(a: CropRegion, b: CropRegion): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union <= 0 ? 0 : inter / union;
}

interface Component {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  area: number;
}

function connectedComponents(mask: Uint8Array, width: number, height: number): Component[] {
  const seen = new Uint8Array(mask.length);
  const components: Component[] = [];
  const stack: number[] = [];

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let area = 0;
    stack.push(start);
    seen[start] = 1;

    while (stack.length) {
      const index = stack.pop()!;
      const x = index % width;
      const y = (index - x) / width;
      area += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;

      const neighbors = [index - 1, index + 1, index - width, index + width];
      for (const next of neighbors) {
        if (next < 0 || next >= mask.length) continue;
        const nx = next % width;
        if (Math.abs(nx - x) + Math.abs((next - nx) / width - y) !== 1) continue;
        if (!mask[next] || seen[next]) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }

    components.push({
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      area,
    });
  }
  return components;
}

function measureRegion(
  mask: Uint8Array,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Component | undefined {
  let minX = x1;
  let minY = y1;
  let maxX = x0;
  let maxY = y0;
  let area = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (!mask[y * width + x]) continue;
      area += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (area < 8 || maxX < minX || maxY < minY) return undefined;
  return { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1, area };
}

function erode(mask: Uint8Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array(mask.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (
        mask[y * width + x] &&
        mask[y * width + x - 1] &&
        mask[y * width + x + 1] &&
        mask[(y - 1) * width + x] &&
        mask[(y + 1) * width + x]
      ) {
        output[y * width + x] = 1;
      }
    }
  }
  return output;
}

function dilate(mask: Uint8Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array(mask.length);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      if (
        mask[y * width + x] ||
        mask[y * width + x - 1] ||
        mask[y * width + x + 1] ||
        mask[(y - 1) * width + x] ||
        mask[(y + 1) * width + x]
      ) {
        output[y * width + x] = 1;
      }
    }
  }
  return output;
}

function estimateBorderColor(source: RasterImage): [number, number, number] {
  const { width, height, data } = source;
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  const sample = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    count += 1;
  };
  for (let x = 0; x < width; x += 2) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += 2) {
    sample(0, y);
    sample(width - 1, y);
  }
  return [r / count, g / count, b / count];
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}
