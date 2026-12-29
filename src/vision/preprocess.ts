import {
  clampRegion,
  detectCardRegionFromRaster,
  findTextBand,
  enhanceRasterForOcr,
  reduceGlare,
  type CropRegion,
  type RasterImage,
} from './imageOps';

export type { CropRegion };

export interface PreprocessedCard {
  cardCanvas: HTMLCanvasElement;
  originalCanvas: HTMLCanvasElement;
  titleCanvas: HTMLCanvasElement;
  hpCanvas: HTMLCanvasElement;
  numberCanvas: HTMLCanvasElement;
  previewDataUrl: string;
}

const CARD_ASPECT = 63 / 88;

export async function loadImageFromFile(file: File | Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  return image;
}

export function canvasFromImage(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(image, 0, 0, width, height);
  return canvas;
}

export function cropCanvas(source: HTMLCanvasElement, region: CropRegion): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.width));
  canvas.height = Math.max(1, Math.round(region.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(
    source,
    region.x,
    region.y,
    region.width,
    region.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}

export function detectCardRegion(source: HTMLCanvasElement): CropRegion {
  return detectCardRegionFromRaster(readRaster(source));
}

export function normalizeForOcr(source: HTMLCanvasElement, scale = 2): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, Math.round(source.width * scale));
  canvas.height = Math.max(24, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  writeRaster(canvas, enhanceRasterForOcr(readRaster(canvas), { binarize: scale >= 3 }));
  return canvas;
}

export function preprocessCardImage(image: HTMLImageElement | HTMLCanvasElement): PreprocessedCard {
  const source =
    image instanceof HTMLCanvasElement
      ? image
      : canvasFromImage(image, image.naturalWidth || image.width, image.naturalHeight || image.height);

  const prepared = reduceGlare(readRaster(source));
  const preparedCanvas = canvasFromRaster(prepared);
  const region = detectCardRegion(preparedCanvas);
  const cropped = cropCanvas(preparedCanvas, region);
  const cardCanvas = normalizeCardSize(cropped);
  const cardRaster = readRaster(cardCanvas);

  const titleFallback = clampRegion(
    {
      x: cardCanvas.width * 0.02,
      y: cardCanvas.height * 0.0,
      width: cardCanvas.width * 0.74,
      height: cardCanvas.height * 0.14,
    },
    cardCanvas.width,
    cardCanvas.height,
  );
  const hpFallback = clampRegion(
    {
      x: cardCanvas.width * 0.56,
      y: cardCanvas.height * 0.0,
      width: cardCanvas.width * 0.42,
      height: cardCanvas.height * 0.14,
    },
    cardCanvas.width,
    cardCanvas.height,
  );
  const numberFallback = clampRegion(
    {
      x: cardCanvas.width * 0.02,
      y: cardCanvas.height * 0.84,
      width: cardCanvas.width * 0.96,
      height: cardCanvas.height * 0.15,
    },
    cardCanvas.width,
    cardCanvas.height,
  );

  const titleBand = findTextBand(
    cardRaster,
    { x: 0, y: 0, width: cardCanvas.width * 0.78, height: cardCanvas.height * 0.2 },
    titleFallback,
  );
  const hpBand = findTextBand(
    cardRaster,
    { x: cardCanvas.width * 0.52, y: 0, width: cardCanvas.width * 0.48, height: cardCanvas.height * 0.2 },
    hpFallback,
  );
  const numberBand = findTextBand(
    cardRaster,
    { x: 0, y: cardCanvas.height * 0.8, width: cardCanvas.width, height: cardCanvas.height * 0.2 },
    numberFallback,
  );

  const titleCanvas = normalizeForOcr(cropCanvas(cardCanvas, pickBand(titleBand, titleFallback, cardCanvas)), 3);
  const hpCanvas = normalizeForOcr(cropCanvas(cardCanvas, pickBand(hpBand, hpFallback, cardCanvas)), 4);
  const numberCanvas = normalizeForOcr(cropCanvas(cardCanvas, pickBand(numberBand, numberFallback, cardCanvas)), 4);

  return {
    cardCanvas,
    originalCanvas: cropCanvas(source, region),
    titleCanvas,
    hpCanvas,
    numberCanvas,
    previewDataUrl: cardCanvas.toDataURL('image/jpeg', 0.86),
  };
}

export function captureFrame(
  video: HTMLVideoElement,
  frame: { x: number; y: number; width: number; height: number },
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frame.width));
  canvas.height = Math.max(1, Math.round(frame.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(video, frame.x, frame.y, frame.width, frame.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function pickBand(detected: CropRegion, fallback: CropRegion, canvas: HTMLCanvasElement): CropRegion {
  const detectedCenter = detected.y + detected.height / 2;
  const fallbackCenter = fallback.y + fallback.height / 2;
  const closeEnough = Math.abs(detectedCenter - fallbackCenter) < canvas.height * 0.06;
  const chosen = closeEnough ? detected : fallback;
  return clampRegion(
    {
      x: fallback.x,
      y: Math.min(chosen.y, fallback.y),
      width: fallback.width,
      height: Math.max(chosen.height, fallback.height),
    },
    canvas.width,
    canvas.height,
  );
}

function normalizeCardSize(source: HTMLCanvasElement): HTMLCanvasElement {
  const targetHeight = 880;
  const targetWidth = Math.round(targetHeight * CARD_ASPECT);
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  return canvas;
}

function readRaster(canvas: HTMLCanvasElement): RasterImage {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: image.data, width: image.width, height: image.height };
}

function writeRaster(canvas: HTMLCanvasElement, raster: RasterImage): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  const image = ctx.createImageData(raster.width, raster.height);
  image.data.set(raster.data);
  ctx.putImageData(image, 0, 0);
}

function canvasFromRaster(raster: RasterImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = raster.width;
  canvas.height = raster.height;
  writeRaster(canvas, raster);
  return canvas;
}

// Small text on foil backgrounds can disappear during glare removal. Retry directly
// on the original crop, isolating the printed line from the illustration and copyright.
export function detailCrop(
  original: HTMLCanvasElement,
  area: 'classicTitle' | 'modernTitle' | 'classicNumber' | 'modernNumber',
  isolateInk = true,
): HTMLCanvasElement {
  const [x, y, right, bottom] = {
    classicTitle: [0.06, 0.05, 0.615, 0.11],
    modernTitle: [0.18, 0.03, 0.64, 0.09],
    classicNumber: [0.84, 0.95, 0.95, 0.982],
    modernNumber: [0.158, 0.94, 0.275, 0.977],
  }[area];
  const canvas = document.createElement('canvas');
  const w = (right - x) * original.width;
  const h = (bottom - y) * original.height;
  const scale = Math.min(3, 1800 / original.width);
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(original, x * original.width, y * original.height, w, h, 0, 0, canvas.width, canvas.height);
  if (isolateInk && (area === 'classicNumber' || area === 'modernNumber')) {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const ink = area === 'classicNumber'
        ? Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 110
        : Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 205;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = ink ? 0 : 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}
