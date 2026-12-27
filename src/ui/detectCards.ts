import { detectCardRegion } from '../vision';
import type { NormBox } from './arTypes';

const CARD_ASPECT = 63 / 88;

export function canvasFromMedia(
  source: CanvasImageSource,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function cropNormBox(source: HTMLCanvasElement, box: NormBox): HTMLCanvasElement {
  const x = Math.max(0, Math.round(box.x * source.width));
  const y = Math.max(0, Math.round(box.y * source.height));
  const width = Math.max(1, Math.round(box.width * source.width));
  const height = Math.max(1, Math.round(box.height * source.height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, x, y, width, height, 0, 0, width, height);
  return canvas;
}

export function detectCardBoxes(
  source: HTMLCanvasElement,
  options: { fallbackFullFrame?: boolean } = {},
): NormBox[] {
  const multi = findCardComponents(source);
  if (multi.length >= 2) return multi;
  if (multi.length === 1) return multi;

  const region = detectCardRegion(source);
  const box = {
    x: region.x / source.width,
    y: region.y / source.height,
    width: region.width / source.width,
    height: region.height / source.height,
  };

  const coversMost = box.width * box.height > 0.55;
  if (coversMost || looksLikeCard(box.width * source.width, box.height * source.height)) {
    return [clampBox(box)];
  }

  if (options.fallbackFullFrame) {
    return [{ x: 0.04, y: 0.04, width: 0.92, height: 0.92 }];
  }

  return [];
}

function findCardComponents(source: HTMLCanvasElement): NormBox[] {
  const maxSide = 420;
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const scaled = canvasFromMedia(source, width, height);
  const ctx = scaled.getContext('2d');
  if (!ctx) return [];

  const { data } = ctx.getImageData(0, 0, width, height);
  const mask = new Uint8Array(width * height);

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const brightness = (r + g + b) / 3;
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);
    mask[p] = brightness > 34 && (saturation > 16 || brightness > 78) ? 1 : 0;
  }

  const visited = new Uint8Array(width * height);
  const boxes: NormBox[] = [];
  const minArea = width * height * 0.018;
  const maxArea = width * height * 0.62;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const start = y * width + x;
      if (!mask[start] || visited[start]) continue;

      let minX = x;
      let minY = y;
      let maxX = x;
      let maxY = y;
      let area = 0;
      const stack = [start];
      visited[start] = 1;

      while (stack.length) {
        const index = stack.pop()!;
        const cx = index % width;
        const cy = (index / width) | 0;
        area += 1;
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;

        const neighbors = [index - 1, index + 1, index - width, index + width];
        for (const next of neighbors) {
          if (next < 0 || next >= mask.length || visited[next] || !mask[next]) continue;
          const nx = next % width;
          if (Math.abs(nx - cx) + Math.abs(((next / width) | 0) - cy) !== 1) continue;
          visited[next] = 1;
          stack.push(next);
        }
      }

      const boxWidth = maxX - minX + 1;
      const boxHeight = maxY - minY + 1;
      if (area < minArea || area > maxArea) continue;
      if (!looksLikeCard(boxWidth, boxHeight)) continue;
      if (area / (boxWidth * boxHeight) < 0.42) continue;

      boxes.push(
        clampBox({
          x: minX / width,
          y: minY / height,
          width: boxWidth / width,
          height: boxHeight / height,
        }),
      );
    }
  }

  return suppressOverlaps(boxes).sort((a, b) => a.y - b.y || a.x - b.x);
}

function looksLikeCard(width: number, height: number): boolean {
  if (width < 18 || height < 24) return false;
  const aspect = width / height;
  return Math.abs(aspect - CARD_ASPECT) < 0.2 || Math.abs(aspect - 1 / CARD_ASPECT) < 0.2;
}

function suppressOverlaps(boxes: NormBox[]): NormBox[] {
  const kept: NormBox[] = [];
  const ranked = [...boxes].sort((a, b) => b.width * b.height - a.width * a.height);
  for (const box of ranked) {
    if (kept.some((other) => iou(box, other) > 0.35)) continue;
    kept.push(box);
  }
  return kept;
}

function iou(a: NormBox, b: NormBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

function clampBox(box: NormBox): NormBox {
  const x = Math.min(0.98, Math.max(0, box.x));
  const y = Math.min(0.98, Math.max(0, box.y));
  return {
    x,
    y,
    width: Math.min(1 - x, Math.max(0.04, box.width)),
    height: Math.min(1 - y, Math.max(0.04, box.height)),
  };
}
