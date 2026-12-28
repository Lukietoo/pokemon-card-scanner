import { lookupOverlayQuote, type OverlayQuote } from '../pricing';
import type { OcrExtraction } from '../types';
import {
  detectCardsInFrame,
  preprocessCardImage,
  recognizeCard,
  type DetectedCard,
  warmupOcr,
} from '../vision';
import type { NormBox } from './arTypes';
import { ocrLookupInput, photoBoxToDetection, quoteMatchesOcr } from './overlayModel';
import type { ArDetection } from './arTypes';

export interface PhotoScanCard {
  id: string;
  box: NormBox;
  ocr?: OcrExtraction;
  quote?: OverlayQuote | null;
}

export function canvasFromImage(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, image.naturalWidth || image.width);
  canvas.height = Math.max(1, image.naturalHeight || image.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function detectPhotoCards(image: HTMLImageElement): DetectedCard[] {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const aspect = width / Math.max(1, height);
  const detected = detectCardsInFrame(image, { maxCards: 9 }).filter((card) => card.bbox.height >= card.bbox.width);
  const singleCardPhoto = aspect > 0.58 && aspect < 0.86;
  if (singleCardPhoto && detected.length <= 1) return [fullFrameCard()];
  if (detected.length) return detected;
  return [fullFrameCard()];
}

function fullFrameCard(): DetectedCard {
  return {
    bbox: { x: 0.02, y: 0.02, width: 0.96, height: 0.96 },
    corners: [
      { x: 0.02, y: 0.02 },
      { x: 0.98, y: 0.02 },
      { x: 0.98, y: 0.98 },
      { x: 0.02, y: 0.98 },
    ],
    score: 0.4,
  };
}

export function cropNormalizedBox(source: HTMLCanvasElement, box: NormBox): HTMLCanvasElement {
  const padX = box.width * 0.012;
  const padY = box.height * 0.012;
  const x = Math.max(0, (box.x - padX) * source.width);
  const y = Math.max(0, (box.y - padY) * source.height);
  const width = Math.min(source.width - x, (box.width + padX * 2) * source.width);
  const height = Math.min(source.height - y, (box.height + padY * 2) * source.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function identifyPhotoCard(
  source: HTMLCanvasElement,
  box: NormBox,
): Promise<{ ocr: OcrExtraction; quote: OverlayQuote | null }> {
  await warmupOcr();
  const crop = cropNormalizedBox(source, box);
  const ocr = await recognizeCard(preprocessCardImage(crop), crop);
  const input = ocrLookupInput(ocr);
  if (!input?.collectorNumber && !input?.name) return { ocr, quote: null };
  let quote = await lookupOverlayQuote({
    name: input.name,
    collectorNumber: input.collectorNumber,
  });
  if (!quote && input.collectorNumber) {
    quote = await lookupOverlayQuote({ collectorNumber: input.collectorNumber });
  }
  if (!quote && input.name && input.collectorNumber?.includes('/')) {
    quote = await lookupOverlayQuote({
      name: input.name,
      collectorNumber: input.collectorNumber.split('/')[0],
    });
  }
  if (quote && !quoteMatchesOcr(quote, input.collectorNumber, input.name)) {
    return { ocr, quote: null };
  }
  return { ocr, quote };
}

export function photoCardsToDetections(cards: PhotoScanCard[], lookingUpIds: Set<string>): ArDetection[] {
  return cards.map((card) =>
    photoBoxToDetection(
      card.id,
      card.box,
      card.ocr,
      card.quote,
      lookingUpIds.has(card.id),
      Boolean(card.ocr),
    ),
  );
}
