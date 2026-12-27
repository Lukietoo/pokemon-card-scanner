export { SAMPLE_CARDS } from './samples';
export type { SampleCardImage } from './samples';
export { startCamera, stopCamera, oppositeFacing, alignmentFrame } from './camera';
export type { CameraFacing, CameraSession } from './camera';
export {
  captureFrame,
  detectCardRegion,
  loadImage,
  loadImageFromFile,
  normalizeForOcr,
  preprocessCardImage,
} from './preprocess';
export { extractCollectorNumber, extractHp, extractName, needsCandidateRefinement, parseOcrText } from './parseOcr';
export { recognizeCard, recognizeCardLive, terminateOcr, warmupOcr } from './ocr';
export { scanImageSource } from './scanPipeline';
export { detectCardsFromRaster } from './detectCards';
export type { DetectedCard } from './detectCards';
export {
  CardTracker,
  bboxCorners,
  clampNormalizedBBox,
  createCardTracker,
  smoothBBox,
} from './tracker';
export type {
  CardTrackerOptions,
  NormalizedBBox,
  NormalizedPoint,
  TrackDetection,
  TrackedCard,
  TrackedCardStatus,
} from './tracker';
export {
  attachMediaStream,
  attachVideoFile,
  createVideoCardTracker,
  detectCardsInFrame,
} from './videoTracker';
export type { VideoCardTracker, VideoCardTrackerOptions, VideoSource } from './videoTracker';
export { DEMO_CARDS, createDemoCardStream } from './demoStream';
export type { DemoCardSpec, DemoCardStream, DemoCardStreamOptions, DemoStreamMode } from './demoStream';
