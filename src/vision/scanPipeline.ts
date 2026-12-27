import type { ScannedCardResult } from '../types';
import { lookupCards } from '../pricing/client';
import { recognizeCard } from './ocr';
import { needsCandidateRefinement } from './parseOcr';
import { loadImage, loadImageFromFile, preprocessCardImage } from './preprocess';

export async function scanImageSource(
  source: HTMLImageElement | HTMLCanvasElement | File | string,
  origin: ScannedCardResult['source'],
): Promise<ScannedCardResult> {
  const image = await resolveImage(source);
  const preprocessed = preprocessCardImage(image);
  const ocr = await recognizeCard(preprocessed);
  const lookup = await lookupCards({
    name: ocr.name,
    collectorNumber: ocr.collectorNumber,
    hp: ocr.hp,
    rawText: ocr.rawText,
  });

  const needsRefinement = needsCandidateRefinement(ocr) || (lookup.matches[0]?.score ?? 0) < 70;

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source: origin,
    previewDataUrl: preprocessed.previewDataUrl,
    ocr,
    matches: lookup.matches,
    selectedMatchId: lookup.matches[0]?.id,
    needsRefinement,
    status: lookup.matches.length ? 'matched' : 'unmatched',
  };
}

async function resolveImage(source: HTMLImageElement | HTMLCanvasElement | File | string) {
  if (typeof source === 'string') return loadImage(source);
  if (source instanceof File) return loadImageFromFile(source);
  return source;
}
