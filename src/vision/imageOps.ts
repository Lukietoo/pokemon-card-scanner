export interface RasterImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

const LUMA_R = 0.299;
const LUMA_G = 0.587;
const LUMA_B = 0.114;

export function cloneRaster(source: RasterImage): RasterImage {
  return {
    data: new Uint8ClampedArray(source.data),
    width: source.width,
    height: source.height,
  };
}

export function createRaster(width: number, height: number, fill = 0): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill !== 0) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill;
      data[i + 1] = fill;
      data[i + 2] = fill;
      data[i + 3] = 255;
    }
  } else {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  return { data, width, height };
}

export function luminanceAt(data: Uint8ClampedArray, index: number): number {
  return data[index] * LUMA_R + data[index + 1] * LUMA_G + data[index + 2] * LUMA_B;
}

export function toGrayscale(source: RasterImage): RasterImage {
  const output = cloneRaster(source);
  const pixels = output.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const value = Math.round(luminanceAt(pixels, i));
    pixels[i] = value;
    pixels[i + 1] = value;
    pixels[i + 2] = value;
    pixels[i + 3] = 255;
  }
  return output;
}

export function percentileContrastStretch(source: RasterImage, lowPct = 0.02, highPct = 0.98): RasterImage {
  const gray = toGrayscale(source);
  const histogram = new Uint32Array(256);
  const pixelCount = gray.width * gray.height;
  for (let i = 0; i < gray.data.length; i += 4) histogram[gray.data[i]] += 1;

  const lowTarget = Math.max(1, Math.floor(pixelCount * lowPct));
  const highTarget = Math.max(lowTarget + 1, Math.ceil(pixelCount * highPct));
  let seen = 0;
  let low = 0;
  let high = 255;
  for (let value = 0; value < 256; value += 1) {
    seen += histogram[value];
    if (seen >= lowTarget) {
      low = value;
      break;
    }
  }
  seen = 0;
  for (let value = 0; value < 256; value += 1) {
    seen += histogram[value];
    if (seen >= highTarget) {
      high = value;
      break;
    }
  }

  const range = Math.max(1, high - low);
  for (let i = 0; i < gray.data.length; i += 4) {
    const stretched = Math.round(((gray.data[i] - low) / range) * 255);
    const clipped = stretched < 0 ? 0 : stretched > 255 ? 255 : stretched;
    gray.data[i] = clipped;
    gray.data[i + 1] = clipped;
    gray.data[i + 2] = clipped;
  }
  return gray;
}

export function boxBlur(source: RasterImage, radius = 1): RasterImage {
  if (radius <= 0) return cloneRaster(source);
  const { width, height, data } = source;
  const output = createRaster(width, height);
  const window = radius * 2 + 1;
  const area = window * window;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let oy = -radius; oy <= radius; oy += 1) {
        const yy = clamp(y + oy, 0, height - 1);
        for (let ox = -radius; ox <= radius; ox += 1) {
          const xx = clamp(x + ox, 0, width - 1);
          const i = (yy * width + xx) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
      }
      const o = (y * width + x) * 4;
      output.data[o] = Math.round(r / area);
      output.data[o + 1] = Math.round(g / area);
      output.data[o + 2] = Math.round(b / area);
    }
  }
  return output;
}

export function unsharpMask(source: RasterImage, amount = 0.85, radius = 1): RasterImage {
  const blurred = boxBlur(source, radius);
  const output = cloneRaster(source);
  for (let i = 0; i < output.data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      const sharp = source.data[i + c] + amount * (source.data[i + c] - blurred.data[i + c]);
      output.data[i + c] = sharp < 0 ? 0 : sharp > 255 ? 255 : Math.round(sharp);
    }
  }
  return output;
}

export function reduceGlare(source: RasterImage, lumaThreshold = 232, chromaThreshold = 42): RasterImage {
  const { width, height, data } = source;
  const mask = new Uint8Array(width * height);

  for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]);
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    const luma = luminanceAt(data, i);
    if (luma >= lumaThreshold && max - min <= chromaThreshold) mask[p] = 1;
  }

  dropLargeHighlightRegions(mask, width, Math.max(24, Math.round(width * height * 0.012)));
  const dilated = dilateMask(mask, width, height, 1);
  const output = cloneRaster(source);
  const radius = 3;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      if (!dilated[p]) continue;
      const replacement = neighborhoodMedian(source, dilated, x, y, radius);
      if (!replacement) continue;
      const i = p * 4;
      output.data[i] = replacement[0];
      output.data[i + 1] = replacement[1];
      output.data[i + 2] = replacement[2];
    }
  }
  return output;
}

export function localContrastEnhance(source: RasterImage, windowRatio = 1 / 12, gain = 1.35): RasterImage {
  const gray = toGrayscale(source);
  const { width, height, data } = gray;
  const window = Math.max(9, Math.round(Math.min(width, height) * windowRatio) | 1);
  const radius = Math.floor(window / 2);
  const integral = buildIntegral(gray);
  const output = cloneRaster(gray);

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const mean = integralSum(integral, width, x0, y0, x1, y1) / count;
      const i = (y * width + x) * 4;
      const enhanced = mean + (data[i] - mean) * gain;
      const clipped = enhanced < 0 ? 0 : enhanced > 255 ? 255 : Math.round(enhanced);
      output.data[i] = clipped;
      output.data[i + 1] = clipped;
      output.data[i + 2] = clipped;
    }
  }
  return output;
}

export function adaptiveThreshold(source: RasterImage, windowRatio = 1 / 10, bias = 8): RasterImage {
  const gray = toGrayscale(source);
  const { width, height, data } = gray;
  const window = Math.max(11, Math.round(Math.min(width, height) * windowRatio) | 1);
  const radius = Math.floor(window / 2);
  const integral = buildIntegral(gray);
  const output = cloneRaster(gray);

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const mean = integralSum(integral, width, x0, y0, x1, y1) / count;
      const i = (y * width + x) * 4;
      const bit = data[i] < mean - bias ? 0 : 255;
      output.data[i] = bit;
      output.data[i + 1] = bit;
      output.data[i + 2] = bit;
    }
  }
  return output;
}

export function blendRasters(base: RasterImage, overlay: RasterImage, overlayWeight: number): RasterImage {
  const output = cloneRaster(base);
  const weight = clamp(overlayWeight, 0, 1);
  for (let i = 0; i < output.data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      output.data[i + c] = Math.round(base.data[i + c] * (1 - weight) + overlay.data[i + c] * weight);
    }
  }
  return output;
}

export function enhanceRasterForOcr(source: RasterImage, options?: { binarize?: boolean }): RasterImage {
  const deglared = reduceGlare(source);
  const stretched = percentileContrastStretch(deglared);
  const contrasted = localContrastEnhance(stretched, 1 / 10, 1.12);
  const sharpened = unsharpMask(contrasted, 0.28, 1);
  if (!options?.binarize) return sharpened;
  const binary = adaptiveThreshold(sharpened);
  return blendRasters(sharpened, binary, 0.28);
}

export function detectCardRegionFromRaster(source: RasterImage): CropRegion {
  const { width, height, data } = source;
  const aspect = width / height;
  const cardAspect = 63 / 88;
  if (Math.abs(aspect - cardAspect) < 0.08 || Math.abs(aspect - 1 / cardAspect) < 0.08) {
    return { x: 0, y: 0, width, height };
  }

  const background = estimateBorderColor(source);
  const mask = new Uint8Array(width * height);
  let found = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
      const saturation = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
      const distance =
        Math.abs(data[i] - background[0]) + Math.abs(data[i + 1] - background[1]) + Math.abs(data[i + 2] - background[2]);
      const cardLike = distance > 42 || (brightness > 28 && (saturation > 18 || brightness > 70));
      if (cardLike) {
        mask[y * width + x] = 1;
        found += 1;
      }
    }
  }

  if (found < 40) return { x: 0, y: 0, width, height };

  const colCounts = new Uint32Array(width);
  const rowCounts = new Uint32Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      colCounts[x] += 1;
      rowCounts[y] += 1;
    }
  }

  const minCol = Math.max(2, Math.round(height * 0.04));
  const minRow = Math.max(2, Math.round(width * 0.04));
  const xSpan = densestSpan(colCounts, minCol);
  const ySpan = densestSpan(rowCounts, minRow);
  if (!xSpan || !ySpan) return { x: 0, y: 0, width, height };

  const padX = Math.round((xSpan.end - xSpan.start) * 0.025);
  const padY = Math.round((ySpan.end - ySpan.start) * 0.025);
  const x = Math.max(0, xSpan.start - padX);
  const y = Math.max(0, ySpan.start - padY);
  return {
    x,
    y,
    width: Math.min(width - x, xSpan.end - xSpan.start + padX * 2),
    height: Math.min(height - y, ySpan.end - ySpan.start + padY * 2),
  };
}

export function findTextBand(
  source: RasterImage,
  search: CropRegion,
  fallback: CropRegion,
): CropRegion {
  const x0 = clamp(Math.round(search.x), 0, source.width - 1);
  const y0 = clamp(Math.round(search.y), 0, source.height - 1);
  const x1 = clamp(Math.round(search.x + search.width), x0 + 1, source.width);
  const y1 = clamp(Math.round(search.y + search.height), y0 + 1, source.height);
  const rowScores = new Float64Array(y1 - y0);

  for (let y = y0; y < y1; y += 1) {
    let edges = 0;
    let ink = 0;
    for (let x = x0 + 1; x < x1; x += 1) {
      const i = (y * source.width + x) * 4;
      const prev = (y * source.width + (x - 1)) * 4;
      const luma = luminanceAt(source.data, i);
      edges += Math.abs(luma - luminanceAt(source.data, prev));
      if (luma < 140) ink += 1;
    }
    rowScores[y - y0] = edges + ink * 6;
  }

  const band = densestFloatSpan(rowScores, Math.max(4, Math.round((y1 - y0) * 0.18)));
  if (!band) return fallback;

  const pad = Math.max(2, Math.round((band.end - band.start) * 0.35));
  const top = clamp(y0 + band.start - pad, 0, source.height - 1);
  const bottom = clamp(y0 + band.end + pad, top + 1, source.height);
  return {
    x: fallback.x,
    y: top,
    width: fallback.width,
    height: Math.max(fallback.height * 0.7, bottom - top),
  };
}

export function clampRegion(region: CropRegion, width: number, height: number): CropRegion {
  const x = clamp(region.x, 0, Math.max(0, width - 1));
  const y = clamp(region.y, 0, Math.max(0, height - 1));
  return {
    x,
    y,
    width: clamp(region.width, 1, width - x),
    height: clamp(region.height, 1, height - y),
  };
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

function densestSpan(counts: Uint32Array, minCount: number): { start: number; end: number } | undefined {
  let start = -1;
  let end = -1;
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i] >= minCount) {
      if (start < 0) start = i;
      end = i + 1;
    }
  }
  if (start < 0 || end <= start) return undefined;
  return { start, end };
}

function densestFloatSpan(scores: Float64Array, minLength: number): { start: number; end: number } | undefined {
  if (!scores.length) return undefined;
  let max = 0;
  let sum = 0;
  for (const score of scores) {
    if (score > max) max = score;
    sum += score;
  }
  if (max <= 0) return undefined;
  const threshold = Math.max(max * 0.38, sum / scores.length);
  let bestStart = 0;
  let bestEnd = 0;
  let bestScore = -1;
  let runStart = -1;
  let runScore = 0;

  const consider = (start: number, end: number, score: number) => {
    if (end - start < minLength) return;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
      bestEnd = end;
    }
  };

  for (let i = 0; i < scores.length; i += 1) {
    if (scores[i] >= threshold) {
      if (runStart < 0) {
        runStart = i;
        runScore = 0;
      }
      runScore += scores[i];
    } else if (runStart >= 0) {
      consider(runStart, i, runScore);
      runStart = -1;
    }
  }
  if (runStart >= 0) consider(runStart, scores.length, runScore);
  if (bestScore < 0) return undefined;
  return { start: bestStart, end: bestEnd };
}

function dropLargeHighlightRegions(mask: Uint8Array, width: number, maxArea: number): void {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    const pixels: number[] = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const index = stack.pop()!;
      pixels.push(index);
      const x = index % width;
      const y = (index - x) / width;
      const neighbors = [index - 1, index + 1, index - width, index + width];
      for (const next of neighbors) {
        if (next < 0 || next >= mask.length || seen[next] || !mask[next]) continue;
        const nx = next % width;
        if (Math.abs(nx - x) + Math.abs((next - nx) / width - y) !== 1) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    if (pixels.length > maxArea) {
      for (const index of pixels) mask[index] = 0;
    }
  }
}

function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const output = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let hit = 0;
      for (let oy = -radius; oy <= radius && !hit; oy += 1) {
        const yy = y + oy;
        if (yy < 0 || yy >= height) continue;
        for (let ox = -radius; ox <= radius; ox += 1) {
          const xx = x + ox;
          if (xx < 0 || xx >= width) continue;
          if (mask[yy * width + xx]) {
            hit = 1;
            break;
          }
        }
      }
      output[y * width + x] = hit;
    }
  }
  return output;
}

function neighborhoodMedian(
  source: RasterImage,
  mask: Uint8Array,
  x: number,
  y: number,
  radius: number,
): [number, number, number] | undefined {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let oy = -radius; oy <= radius; oy += 1) {
    const yy = y + oy;
    if (yy < 0 || yy >= source.height) continue;
    for (let ox = -radius; ox <= radius; ox += 1) {
      const xx = x + ox;
      if (xx < 0 || xx >= source.width) continue;
      if (mask[yy * source.width + xx]) continue;
      const i = (yy * source.width + xx) * 4;
      rs.push(source.data[i]);
      gs.push(source.data[i + 1]);
      bs.push(source.data[i + 2]);
    }
  }
  if (!rs.length) return undefined;
  return [median(rs), median(gs), median(bs)];
}

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function buildIntegral(gray: RasterImage): Float64Array {
  const { width, height, data } = gray;
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 1; y <= height; y += 1) {
    let rowSum = 0;
    for (let x = 1; x <= width; x += 1) {
      rowSum += data[((y - 1) * width + (x - 1)) * 4];
      integral[y * (width + 1) + x] = integral[(y - 1) * (width + 1) + x] + rowSum;
    }
  }
  return integral;
}

function integralSum(integral: Float64Array, width: number, x0: number, y0: number, x1: number, y1: number): number {
  const stride = width + 1;
  const a = integral[y0 * stride + x0];
  const b = integral[y0 * stride + (x1 + 1)];
  const c = integral[(y1 + 1) * stride + x0];
  const d = integral[(y1 + 1) * stride + (x1 + 1)];
  return d - b - c + a;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
