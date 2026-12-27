import type { OcrExtraction } from '../types';
import { annotateOcrCardGate, looksLikeNonCardText } from './cardGate';
import { iou } from './detectCards';

export type TrackedCardStatus = 'detecting' | 'scanning' | 'identified' | 'unknown';

export interface NormalizedBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface TrackedCard {
  trackId: string;
  bbox: NormalizedBBox;
  corners?: NormalizedPoint[];
  status: TrackedCardStatus;
  ocrResult?: OcrExtraction;
  isPokemonCard?: boolean;
  cardConfidence?: number;
}

export interface TrackDetection {
  bbox: NormalizedBBox;
  corners?: NormalizedPoint[];
  score?: number;
}

export interface CardTrackerOptions {
  iouThreshold?: number;
  maxCentroidDistance?: number;
  graceFrames?: number;
  smoothAlpha?: number;
  deadband?: number;
}

interface InternalTrack {
  trackId: string;
  bbox: NormalizedBBox;
  corners?: NormalizedPoint[];
  status: TrackedCardStatus;
  ocrResult?: OcrExtraction;
  isPokemonCard?: boolean;
  cardConfidence?: number;
  missed: number;
  hits: number;
  lastOcrAt: number;
}

export class CardTracker {
  private tracks: InternalTrack[] = [];
  private nextId = 1;
  private readonly iouThreshold: number;
  private readonly maxCentroidDistance: number;
  private readonly graceFrames: number;
  private readonly smoothAlpha: number;
  private readonly deadband: number;

  constructor(options: CardTrackerOptions = {}) {
    this.iouThreshold = options.iouThreshold ?? 0.22;
    this.maxCentroidDistance = options.maxCentroidDistance ?? 0.12;
    this.graceFrames = options.graceFrames ?? 10;
    this.smoothAlpha = options.smoothAlpha ?? 0.38;
    this.deadband = options.deadband ?? 0.004;
  }

  update(detections: TrackDetection[]): TrackedCard[] {
    const normalized = detections.map((detection) => ({
      ...detection,
      bbox: clampNormalizedBBox(detection.bbox),
      corners: detection.corners?.map(clampNormalizedPoint),
    }));

    const unmatchedTracks = new Set(this.tracks.map((_, index) => index));
    const unmatchedDetections = new Set(normalized.map((_, index) => index));
    const pairs: Array<{ track: number; detection: number; score: number }> = [];

    for (let t = 0; t < this.tracks.length; t += 1) {
      for (let d = 0; d < normalized.length; d += 1) {
        const overlap = iou(this.tracks[t].bbox, normalized[d].bbox);
        const distance = centroidDistance(this.tracks[t].bbox, normalized[d].bbox);
        if (overlap >= this.iouThreshold || distance <= this.maxCentroidDistance) {
          pairs.push({ track: t, detection: d, score: overlap * 2 + (1 - distance) });
        }
      }
    }

    pairs.sort((a, b) => b.score - a.score);
    for (const pair of pairs) {
      if (!unmatchedTracks.has(pair.track) || !unmatchedDetections.has(pair.detection)) continue;
      unmatchedTracks.delete(pair.track);
      unmatchedDetections.delete(pair.detection);
      const track = this.tracks[pair.track];
      const detection = normalized[pair.detection];
      track.bbox = smoothBBox(track.bbox, detection.bbox, this.smoothAlpha, this.deadband);
      track.corners = detection.corners ?? bboxCorners(track.bbox);
      track.missed = 0;
      track.hits += 1;
    }

    for (const index of unmatchedDetections) {
      const detection = normalized[index];
      this.tracks.push({
        trackId: `card-${this.nextId}`,
        bbox: detection.bbox,
        corners: detection.corners ?? bboxCorners(detection.bbox),
        status: 'detecting',
        isPokemonCard: false,
        cardConfidence: detection.score ?? 0,
        missed: 0,
        hits: 1,
        lastOcrAt: 0,
      });
      this.nextId += 1;
    }

    for (const index of unmatchedTracks) {
      this.tracks[index].missed += 1;
    }

    this.tracks = this.tracks.filter((track) => track.missed <= this.graceFrames);
    return this.snapshot();
  }

  markScanning(trackId: string): void {
    const track = this.tracks.find((entry) => entry.trackId === trackId);
    if (!track) return;
    if (track.status !== 'identified') track.status = 'scanning';
  }

  applyOcr(trackId: string, ocr: OcrExtraction | undefined, at = Date.now()): void {
    const track = this.tracks.find((entry) => entry.trackId === trackId);
    if (!track) return;
    track.lastOcrAt = at;
    if (!ocr) {
      if (track.status !== 'identified') {
        track.ocrResult = undefined;
        track.status = 'unknown';
      }
      return;
    }

    const gated = annotateOcrCardGate(ocr);
    track.cardConfidence = gated.cardConfidence;
    if (!gated.isPokemonCard) {
      track.isPokemonCard = false;
      const readable = gated.rawText.replace(/[^A-Za-z0-9]/g, '').length >= 8;
      if (looksLikeNonCardText(gated.rawText) || (readable && gated.confidence >= 48 && gated.cardConfidence < 0.28)) {
        this.dropTrack(trackId);
        return;
      }
      if (track.status !== 'identified') {
        track.ocrResult = gated;
        track.status = 'unknown';
      }
      return;
    }

    if (gated.collectorNumber || (gated.name && gated.name.replace(/[^A-Za-z]/g, '').length >= 4 && gated.confidence >= 55)) {
      if (track.status === 'identified' && track.ocrResult && !shouldReplaceOcr(track.ocrResult, gated)) {
        return;
      }
      track.ocrResult = gated;
      track.isPokemonCard = true;
      track.cardConfidence = gated.cardConfidence;
      track.status = 'identified';
      return;
    }
    if (track.status !== 'identified') {
      track.ocrResult = gated;
      track.isPokemonCard = true;
      track.status = 'unknown';
    }
  }

  dropTrack(trackId: string): void {
    this.tracks = this.tracks.filter((track) => track.trackId !== trackId);
  }

  tracksNeedingOcr(now: number, intervalMs: number): InternalTrack[] {
    return this.tracks
      .filter((track) => track.missed === 0)
      .filter((track) => {
        const wait = track.status === 'identified' ? Math.max(intervalMs * 3, 2800) : intervalMs;
        return now - track.lastOcrAt >= wait || track.status === 'detecting';
      })
      .sort((a, b) => a.lastOcrAt - b.lastOcrAt);
  }

  snapshot(): TrackedCard[] {
    return this.tracks.map((track) => ({
      trackId: track.trackId,
      bbox: { ...track.bbox },
      corners: track.corners?.map((corner) => ({ ...corner })),
      status: track.status,
      ocrResult: track.ocrResult,
      isPokemonCard: track.isPokemonCard,
      cardConfidence: track.cardConfidence,
    }));
  }

  reset(): void {
    this.tracks = [];
    this.nextId = 1;
  }
}

export function createCardTracker(options?: CardTrackerOptions): CardTracker {
  return new CardTracker(options);
}

export function clampNormalizedBBox(bbox: NormalizedBBox): NormalizedBBox {
  const x = clamp01(bbox.x);
  const y = clamp01(bbox.y);
  const width = clamp01(Math.min(bbox.width, 1 - x));
  const height = clamp01(Math.min(bbox.height, 1 - y));
  return { x, y, width, height };
}

export function smoothBBox(
  previous: NormalizedBBox,
  next: NormalizedBBox,
  alpha: number,
  deadband: number,
): NormalizedBBox {
  const mixed = {
    x: previous.x + (next.x - previous.x) * alpha,
    y: previous.y + (next.y - previous.y) * alpha,
    width: previous.width + (next.width - previous.width) * alpha,
    height: previous.height + (next.height - previous.height) * alpha,
  };
  if (
    Math.abs(next.x - previous.x) < deadband &&
    Math.abs(next.y - previous.y) < deadband &&
    Math.abs(next.width - previous.width) < deadband &&
    Math.abs(next.height - previous.height) < deadband
  ) {
    return clampNormalizedBBox(previous);
  }
  return clampNormalizedBBox(mixed);
}

export function bboxCorners(bbox: NormalizedBBox): NormalizedPoint[] {
  return [
    { x: bbox.x, y: bbox.y },
    { x: bbox.x + bbox.width, y: bbox.y },
    { x: bbox.x + bbox.width, y: bbox.y + bbox.height },
    { x: bbox.x, y: bbox.y + bbox.height },
  ];
}

function centroidDistance(a: NormalizedBBox, b: NormalizedBBox): number {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

function clampNormalizedPoint(point: NormalizedPoint): NormalizedPoint {
  return { x: clamp01(point.x), y: clamp01(point.y) };
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function shouldReplaceOcr(previous: OcrExtraction | undefined, next: OcrExtraction): boolean {
  if (!previous) return true;
  const previousNumber = normalizeCollector(previous.collectorNumber);
  const nextNumber = normalizeCollector(next.collectorNumber);
  if (previousNumber && nextNumber && previousNumber === nextNumber) {
    return (next.confidence ?? 0) >= (previous.confidence ?? 0) - 4;
  }
  if (previousNumber && nextNumber && previousNumber !== nextNumber) {
    return true;
  }
  if (!previousNumber && nextNumber) return true;
  if (previousNumber && !nextNumber) return false;
  return (next.confidence ?? 0) >= (previous.confidence ?? 0) + 8;
}

function normalizeCollector(value?: string): string {
  return (value ?? '').replace(/\s+/g, '').toLowerCase();
}
