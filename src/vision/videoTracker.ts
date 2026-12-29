import type { OcrExtraction } from '../types';
import { detectCardsFromRaster, normalizeDetection, type DetectedCard } from './detectCards';
import { recognizeCardLive, warmupOcr } from './ocr';
import { preprocessCardImage } from './preprocess';
import {
  createCardTracker,
  type CardTracker,
  type TrackedCard,
  type TrackedCardStatus,
} from './tracker';
import type { RasterImage } from './imageOps';
import { openCameraStream, type LiveCameraOptions } from './camera';
import { annotateOcrCardGate, looksLikeNonCardText } from './cardGate';

export type VideoSource = HTMLVideoElement | HTMLCanvasElement;

export interface VideoCardTrackerOptions {
  maxCards?: number;
  detectWidth?: number;
  ocrIntervalMs?: number;
  enableOcr?: boolean;
  onUpdate?: (tracks: TrackedCard[]) => void;
}

export interface VideoCardTracker {
  attach(source: VideoSource): void;
  start(): void;
  stop(): void;
  subscribe(listener: (tracks: TrackedCard[]) => void): () => void;
  getTracks(): TrackedCard[];
  isRunning(): boolean;
}

export function createVideoCardTracker(options: VideoCardTrackerOptions = {}): VideoCardTracker {
  return new VideoCardTrackerEngine(options);
}

export function detectCardsInFrame(
  source: VideoSource | HTMLImageElement,
  options?: { maxCards?: number; detectWidth?: number },
): DetectedCard[] {
  const raster = rasterFromSource(source, options?.detectWidth ?? 360);
  return detectCardsFromRaster(raster, { maxCards: options?.maxCards ?? 9 }).map((card) =>
    normalizeDetection(card, raster.width, raster.height),
  );
}

class VideoCardTrackerEngine implements VideoCardTracker {
  private source: VideoSource | null = null;
  private running = false;
  private raf = 0;
  private tracks: TrackedCard[] = [];
  private readonly tracker: CardTracker;
  private readonly listeners = new Set<(tracks: TrackedCard[]) => void>();
  private readonly detectCanvas: HTMLCanvasElement;
  private readonly cropCanvasEl: HTMLCanvasElement;
  private ocrBusy = false;
  private readonly maxCards: number;
  private readonly detectWidth: number;
  private readonly ocrIntervalMs: number;
  private readonly enableOcr: boolean;

  constructor(options: VideoCardTrackerOptions) {
    this.maxCards = options.maxCards ?? 9;
    this.detectWidth = options.detectWidth ?? 420;
    this.ocrIntervalMs = options.ocrIntervalMs ?? 1400;
    this.enableOcr = options.enableOcr ?? true;
    this.tracker = createCardTracker({ graceFrames: 12 });
    this.detectCanvas = document.createElement('canvas');
    this.cropCanvasEl = document.createElement('canvas');
    if (options.onUpdate) this.listeners.add(options.onUpdate);
  }

  attach(source: VideoSource): void {
    this.source = source;
  }

  start(): void {
    if (this.running) return;
    if (!this.source) throw new Error('Attach a video or canvas source before starting the tracker.');
    this.running = true;
    if (this.enableOcr) void warmupOcr();
    const loop = () => {
      if (!this.running) return;
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  subscribe(listener: (tracks: TrackedCard[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.tracks);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getTracks(): TrackedCard[] {
    return this.tracks;
  }

  isRunning(): boolean {
    return this.running;
  }

  private tick(): void {
    const source = this.source;
    if (!source || !sourceReady(source)) return;

    const raster = drawSourceToRaster(source, this.detectCanvas, this.detectWidth);
    const detections = detectCardsFromRaster(raster, { maxCards: this.maxCards }).map((card) =>
      normalizeDetection(card, raster.width, raster.height),
    );
    this.tracks = this.tracker.update(
      detections.map((card) => ({ bbox: card.bbox, corners: card.corners, score: card.score })),
    );
    this.emit();
    if (this.enableOcr) void this.pumpOcr(source);
  }

  private async pumpOcr(source: VideoSource): Promise<void> {
    if (this.ocrBusy) return;
    const next = this.tracker.tracksNeedingOcr(Date.now(), this.ocrIntervalMs)[0];
    if (!next) return;
    this.ocrBusy = true;
    this.tracker.markScanning(next.trackId);
    this.tracks = this.tracker.snapshot();
    this.emit();

    try {
      const crop = cropNormalizedCard(source, next.bbox, this.cropCanvasEl);
      const preprocessed = preprocessCardImage(crop);
      const ocr = annotateOcrCardGate(await recognizeCardLive(preprocessed));
      if (!ocr.isPokemonCard && looksLikeNonCardText(ocr.rawText)) {
        this.tracker.dropTrack(next.trackId);
      } else {
        this.tracker.applyOcr(next.trackId, ocr);
      }
    } catch {
      this.tracker.applyOcr(next.trackId, undefined);
    } finally {
      this.ocrBusy = false;
      this.tracks = this.tracker.snapshot();
      this.emit();
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.tracks);
  }
}

export async function attachVideoFile(video: HTMLVideoElement, file: File | Blob | string): Promise<void> {
  if (typeof file === 'string') {
    video.srcObject = null;
    video.src = file;
  } else {
    video.srcObject = null;
    video.src = URL.createObjectURL(file);
  }
  video.playsInline = true;
  video.muted = true;
  await video.play();
}

export async function attachMediaStream(
  video: HTMLVideoElement,
  streamOrDevice?: MediaStream | string | LiveCameraOptions,
): Promise<MediaStream> {
  const stream = await resolveMediaStream(streamOrDevice);
  video.srcObject = stream;
  video.playsInline = true;
  video.muted = true;
  await video.play();
  return stream;
}

async function resolveMediaStream(streamOrDevice?: MediaStream | string | LiveCameraOptions): Promise<MediaStream> {
  if (isMediaStream(streamOrDevice)) return streamOrDevice;
  if (typeof streamOrDevice === 'string') return openCameraStream({ deviceId: streamOrDevice });
  return openCameraStream(streamOrDevice ?? {});
}

function isMediaStream(value: unknown): value is MediaStream {
  return Boolean(value && typeof value === 'object' && 'getTracks' in value && typeof (value as MediaStream).getTracks === 'function');
}

function sourceReady(source: VideoSource): boolean {
  if (source instanceof HTMLVideoElement) {
    return source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0;
  }
  return source.width > 0 && source.height > 0;
}

function sourceSize(source: VideoSource | HTMLImageElement): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight };
  if (source instanceof HTMLImageElement) {
    return { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height };
  }
  return { width: source.width, height: source.height };
}

function rasterFromSource(source: VideoSource | HTMLImageElement, detectWidth: number): RasterImage {
  const canvas = document.createElement('canvas');
  return drawSourceToRaster(source, canvas, detectWidth);
}

function drawSourceToRaster(
  source: VideoSource | HTMLImageElement,
  canvas: HTMLCanvasElement,
  detectWidth: number,
): RasterImage {
  const size = sourceSize(source);
  const scale = detectWidth / Math.max(1, size.width);
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: image.data, width: image.width, height: image.height };
}

function cropNormalizedCard(
  source: VideoSource,
  bbox: { x: number; y: number; width: number; height: number },
  canvas: HTMLCanvasElement,
): HTMLCanvasElement {
  const size = sourceSize(source);
  // The detector already locates the print. Including the tabletop shifts
  // the title and collector number away from their OCR bands.
  // Match the inset used for a full-frame photo (2% minus 1.2% of 96%).
  const rim = 0.02 - 0.012 * 0.96;
  const x = (bbox.x + rim * bbox.width) * size.width;
  const y = (bbox.y + rim * bbox.height) * size.height;
  const width = bbox.width * size.width * (1 - 2 * rim);
  const height = bbox.height * size.height * (1 - 2 * rim);
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export type { TrackedCard, TrackedCardStatus, OcrExtraction };
