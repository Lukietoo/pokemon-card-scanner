import { peekOverlayQuote, type OverlayQuote } from '../pricing';
import { nameSimilarity, parseCollectorNumber } from '../pricing/fuzzyMatch';
import type { OcrExtraction } from '../types';
import type { TrackedCard } from '../vision';
import type { ArDetection, DetectionStatus, NormBox } from './arTypes';
import { formatEraYear } from './cardEra';

export function ocrLookupInput(ocr?: OcrExtraction): { name?: string; collectorNumber?: string } | null {
  if (!ocr) return null;
  const name = ocr.name?.trim() || undefined;
  const collectorNumber = ocr.collectorNumber?.trim() || undefined;
  if (!name && !collectorNumber) return null;
  return { name, collectorNumber };
}

export function quoteKey(name?: string, collectorNumber?: string): string {
  return `${(name ?? '').trim().toLowerCase()}|${(collectorNumber ?? '').trim().toLowerCase()}`;
}

export function peekQuoteForOcr(ocr?: OcrExtraction): OverlayQuote | undefined {
  const input = ocrLookupInput(ocr);
  if (!input?.name || !input.collectorNumber) return undefined;
  return peekOverlayQuote(input.name, input.collectorNumber);
}

export function isPlausibleOcrName(name?: string): boolean {
  return (name ?? '').replace(/[^A-Za-z]/g, '').length >= 4;
}

export function isAmbiguousCardName(name?: string): boolean {
  const normalized = (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return normalized === 'charizard';
}

export function quoteMatchesOcr(quote: OverlayQuote, collectorNumber?: string, name?: string): boolean {
  const expected = parseCollectorNumber(collectorNumber);
  const actual = parseCollectorNumber(quote.number);
  if (expected.number && actual.number) {
    if (expected.number !== actual.number) return false;
    if (isPlausibleOcrName(name) && nameSimilarity(name!, quote.displayName) < 0.5) return false;
    return true;
  }
  if (!expected.number && isPlausibleOcrName(name) && !isAmbiguousCardName(name)) {
    return nameSimilarity(name!, quote.displayName) >= 0.86;
  }
  return false;
}

export function hasDisplayPrice(price?: number | null): boolean {
  return typeof price === 'number' && Number.isFinite(price) && price > 0;
}

export function isRenderableDetection(detection: Pick<ArDetection, 'status' | 'price'>): boolean {
  if (detection.status === 'scanning' || detection.status === 'unpriced') return true;
  return detection.status === 'matched' && hasDisplayPrice(detection.price);
}

export function boxIou(a: NormBox, b: NormBox): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const overlap = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.width * a.height + b.width * b.height - overlap;
  return union > 0 ? overlap / union : 0;
}

export function overlapsRejectedBox(box: NormBox, rejected: NormBox[], threshold = 0.38): boolean {
  return rejected.some((candidate) => boxIou(box, candidate) >= threshold);
}

export function detectionStatus(
  trackStatus: TrackedCard['status'] | 'photo-scanning' | 'photo-identified' | 'photo-unknown',
  quote: OverlayQuote | null | undefined,
  lookingUp: boolean,
): DetectionStatus {
  if (quote && hasDisplayPrice(quote.marketPrice)) return 'matched';
  if (quote && !lookingUp) return 'unpriced';
  if (trackStatus === 'unknown' || trackStatus === 'photo-unknown') return 'unmatched';
  if (quote === null && !lookingUp) return 'unmatched';
  if (trackStatus === 'identified' || trackStatus === 'photo-identified') {
    return lookingUp || quote === undefined ? 'scanning' : 'unmatched';
  }
  return 'scanning';
}

export function trackToDetection(
  track: TrackedCard,
  quote: OverlayQuote | null | undefined,
  lookingUp: boolean,
): ArDetection {
  const ocr = track.ocrResult;
  return {
    id: track.trackId,
    box: track.bbox,
    status: detectionStatus(track.status, quote, lookingUp),
    name: quote?.displayName ?? ocr?.name,
    setName: quote?.setName,
    eraYear: formatEraYear(quote?.cardId, quote?.setName),
    collectorNumber: quote?.number ?? ocr?.collectorNumber,
    price: quote?.marketPrice ?? null,
    priceSource: quote?.source === 'fallback' ? 'fallback' : quote?.cached ? 'cached' : quote?.source,
    cardId: quote?.cardId,
  };
}

export function photoBoxToDetection(
  id: string,
  box: NormBox,
  ocr: OcrExtraction | undefined,
  quote: OverlayQuote | null | undefined,
  lookingUp: boolean,
  identified: boolean,
): ArDetection {
  return {
    id,
    box,
    status: detectionStatus(identified ? 'photo-identified' : 'photo-scanning', quote, lookingUp),
    name: quote?.displayName ?? ocr?.name,
    setName: quote?.setName,
    eraYear: formatEraYear(quote?.cardId, quote?.setName),
    collectorNumber: quote?.number ?? ocr?.collectorNumber,
    price: quote?.marketPrice ?? null,
    priceSource: quote?.source === 'fallback' ? 'fallback' : quote?.cached ? 'cached' : quote?.source,
    cardId: quote?.cardId,
  };
}
