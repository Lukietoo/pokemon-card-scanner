export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PreprocessedCard {
  cardCanvas: HTMLCanvasElement;
  titleCanvas: HTMLCanvasElement;
  hpCanvas: HTMLCanvasElement;
  numberCanvas: HTMLCanvasElement;
  previewDataUrl: string;
}

const CARD_ASPECT = 63 / 88;

export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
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
  const aspect = source.width / source.height;
  if (Math.abs(aspect - CARD_ASPECT) < 0.08 || Math.abs(aspect - 1 / CARD_ASPECT) < 0.08) {
    return { x: 0, y: 0, width: source.width, height: source.height };
  }

  const ctx = source.getContext('2d');
  if (!ctx) return { x: 0, y: 0, width: source.width, height: source.height };
  const { data, width, height } = ctx.getImageData(0, 0, source.width, source.height);

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = 0;

  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
      const saturation = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
      if (brightness > 28 && (saturation > 18 || brightness > 70)) {
        found += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (found < 40 || maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, width: source.width, height: source.height };
  }

  const padX = Math.round((maxX - minX) * 0.02);
  const padY = Math.round((maxY - minY) * 0.02);
  return {
    x: Math.max(0, minX - padX),
    y: Math.max(0, minY - padY),
    width: Math.min(width, maxX - minX + padX * 2),
    height: Math.min(height, maxY - minY + padY * 2),
  };
}

export function normalizeForOcr(source: HTMLCanvasElement, scale = 2): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  let min = 255;
  let max = 0;
  const gray = new Uint8ClampedArray(canvas.width * canvas.height);

  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    const value = Math.round(pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114);
    gray[p] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }

  const range = Math.max(1, max - min);
  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    const stretched = Math.round(((gray[p] - min) / range) * 255);
    const contrasted = stretched < 140 ? Math.max(0, stretched - 18) : Math.min(255, stretched + 22);
    pixels[i] = contrasted;
    pixels[i + 1] = contrasted;
    pixels[i + 2] = contrasted;
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function preprocessCardImage(image: HTMLImageElement | HTMLCanvasElement): PreprocessedCard {
  const source =
    image instanceof HTMLCanvasElement
      ? image
      : canvasFromImage(image, image.naturalWidth || image.width, image.naturalHeight || image.height);

  const region = detectCardRegion(source);
  const cropped = cropCanvas(source, region);
  const cardCanvas = normalizeCardSize(cropped);

  const titleCanvas = normalizeForOcr(
    cropCanvas(cardCanvas, {
      x: cardCanvas.width * 0.04,
      y: cardCanvas.height * 0.015,
      width: cardCanvas.width * 0.68,
      height: cardCanvas.height * 0.1,
    }),
    3,
  );
  const hpCanvas = normalizeForOcr(
    cropCanvas(cardCanvas, {
      x: cardCanvas.width * 0.62,
      y: cardCanvas.height * 0.01,
      width: cardCanvas.width * 0.36,
      height: cardCanvas.height * 0.11,
    }),
    3,
  );
  const numberCanvas = normalizeForOcr(
    cropCanvas(cardCanvas, {
      x: cardCanvas.width * 0.03,
      y: cardCanvas.height * 0.9,
      width: cardCanvas.width * 0.94,
      height: cardCanvas.height * 0.09,
    }),
    3,
  );

  return {
    cardCanvas,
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
