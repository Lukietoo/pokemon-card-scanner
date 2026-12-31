import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  lookupOverlayQuote,
  peekOverlayQuote,
  totalVideoSession,
  type OverlayQuote,
} from '../pricing';
import { formatUsd } from '../pricing/condition';
import {
  attachMediaStream,
  createDemoCardStream,
  createVideoCardTracker,
  loadImageFromFile,
  type DemoCardStream,
  type DemoStreamMode,
  type TrackedCard,
  type VideoCardTracker,
} from '../vision';
import { ArOverlay } from './ArOverlay';
import type { ArDetection, ArSource, NormBox } from './arTypes';
import {
  classifyCameraError,
  friendlyDeviceLabel,
  listVideoInputs,
  nextVideoInput,
  startUiCamera,
  stopUiCamera,
  type CameraIssue,
  type UiCameraSession,
  type VideoInputDevice,
} from './cameraDevices';
import { mediaContentRect } from './mediaLayout';
import { validateVideoUpload } from './validateVideoUpload';
import {
  hasDisplayPrice,
  isAmbiguousCardName,
  isPlausibleOcrName,
  isRenderableDetection,
  ocrLookupInput,
  overlapsRejectedBox,
  quoteKey,
  quoteMatchesOcr,
  trackToDetection,
} from './overlayModel';
import {
  canvasFromImage,
  detectPhotoCards,
  identifyPhotoCard,
  photoCardsToDetections,
  type PhotoScanCard,
} from './scanPhoto';

const DEMO_MODES: DemoStreamMode[] = ['single', 'spread', 'binder'];
const LIVE_IDLE_STATUS = 'Live Camera · Point at a Pokémon card or binder page';

export function ArScanner() {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileVideoRef = useRef<HTMLVideoElement>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraRequest = useRef<AbortController | null>(null);
  const cameraRef = useRef<UiCameraSession | null>(null);
  const trackerRef = useRef<VideoCardTracker | null>(null);
  const trackerUnsubRef = useRef<(() => void) | null>(null);
  const demoRef = useRef<DemoCardStream | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const pendingUploadRef = useRef<AbortController | null>(null);
  const quotesRef = useRef(new Map<string, OverlayQuote | null>());
  const lookingUpRef = useRef(new Set<string>());
  const pricedKeysRef = useRef(new Map<string, string>());
  const scanGenRef = useRef(0);
  const sourceRef = useRef<ArSource>('idle');
  const selectedDeviceRef = useRef<string | undefined>(undefined);
  const rejectedBoxesRef = useRef<Array<{ box: NormBox; until: number }>>([]);

  const [source, setSource] = useState<ArSource>('idle');
  const [demoMode, setDemoMode] = useState<DemoStreamMode>('binder');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [tracks, setTracks] = useState<TrackedCard[]>([]);
  const [photoCards, setPhotoCards] = useState<PhotoScanCard[]>([]);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [status, setStatus] = useState('Choose Live Camera, Upload, or Demo.');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [cameraIssue, setCameraIssue] = useState<CameraIssue | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<VideoInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [demoUsesCanvas, setDemoUsesCanvas] = useState(false);

  sourceRef.current = source;
  selectedDeviceRef.current = selectedDeviceId;

  const fit: 'cover' | 'contain' = source === 'camera' ? 'cover' : 'contain';
  const contentRect = useMemo(
    () => mediaContentRect(viewport.width, viewport.height, mediaSize.width, mediaSize.height, fit),
    [fit, mediaSize.height, mediaSize.width, viewport.height, viewport.width],
  );

  const detections: ArDetection[] = useMemo(() => {
    void quoteVersion;
    if (source === 'photo') {
      return photoCardsToDetections(photoCards, lookingUpRef.current);
    }
    const rejected = liveRejectedBoxes(rejectedBoxesRef.current);
    return tracks.map((track) => {
      const quote = quotesRef.current.get(track.trackId);
      const detection = trackToDetection(track, quote, lookingUpRef.current.has(track.trackId));
      if (
        track.status !== 'identified' &&
        detection.status === 'scanning' &&
        overlapsRejectedBox(detection.box, rejected)
      ) {
        return { ...detection, status: 'unmatched' as const };
      }
      return detection;
    });
  }, [photoCards, quoteVersion, source, tracks]);

  const visibleDetections = useMemo(() => detections.filter(isRenderableDetection), [detections]);

  const unpricedCount = visibleDetections.filter((item) => item.status === 'unpriced').length;
  const sessionTotal = useMemo(
    () =>
      totalVideoSession(
        visibleDetections
          .filter((item) => item.status === 'matched')
          .map((item) => ({
            trackId: item.id,
            cardId: item.cardId,
            name: item.name,
            number: item.collectorNumber,
            marketPrice: item.price,
          })),
      ),
    [visibleDetections],
  );

  const refreshCameraDevices = useCallback(async () => {
    try {
      const devices = await listVideoInputs();
      setCameraDevices(devices);
      const activeId = cameraRef.current?.deviceId ?? selectedDeviceRef.current;
      if (activeId && devices.some((device) => device.deviceId === activeId)) {
        setSelectedDeviceId(activeId);
      } else if (activeId) {
        setSelectedDeviceId(undefined);
      }
    } catch {
      setCameraDevices([]);
    }
  }, []);

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const stopTracker = useCallback(() => {
    trackerUnsubRef.current?.();
    trackerUnsubRef.current = null;
    trackerRef.current?.stop();
    trackerRef.current = null;
    setTracks([]);
  }, []);

  const stopDemo = useCallback(() => {
    demoRef.current?.stop();
    demoRef.current = null;
    setDemoUsesCanvas(false);
    const canvas = demoCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const stopLiveCamera = useCallback(() => {
    cameraRequest.current?.abort();
    cameraRequest.current = null;
    stopUiCamera(cameraRef.current);
    cameraRef.current = null;
    setCameraReady(false);
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const resetQuotes = useCallback(() => {
    quotesRef.current.clear();
    lookingUpRef.current.clear();
    pricedKeysRef.current.clear();
    setQuoteVersion((value) => value + 1);
  }, []);

  const resetMedia = useCallback(() => {
    pendingUploadRef.current?.abort();
    pendingUploadRef.current = null;
    setUploadError(null);
    scanGenRef.current += 1;
    stopTracker();
    stopDemo();
    stopLiveCamera();
    revokeObjectUrl();
    resetQuotes();
    rejectedBoxesRef.current = [];
    setPhotoUrl(null);
    setPhotoCards([]);
    setMediaSize({ width: 0, height: 0 });
    setVideoPaused(true);
    setVideoTime(0);
    setVideoDuration(0);
    setCameraIssue(null);
    setCameraStarting(false);
    setCameraReady(false);
    const fileVideo = fileVideoRef.current;
    if (fileVideo) {
      fileVideo.pause();
      fileVideo.removeAttribute('src');
      fileVideo.load();
    }
  }, [resetQuotes, revokeObjectUrl, stopDemo, stopLiveCamera, stopTracker]);

  const requestQuote = useCallback((id: string, name?: string, collectorNumber?: string) => {
    const inputName = isPlausibleOcrName(name) ? name?.trim() : undefined;
    const inputNumber = collectorNumber?.trim();
    if (!inputName && !inputNumber) return;
    if (!inputNumber && inputName && isAmbiguousCardName(inputName)) return;

    const key = quoteKey(inputName, inputNumber);
    const existing = quotesRef.current.get(id);
    if (pricedKeysRef.current.get(id) && pricedKeysRef.current.get(id) !== key) {
      quotesRef.current.delete(id);
    }
    if (pricedKeysRef.current.get(id) === key && existing && quoteMatchesOcr(existing, inputNumber, inputName)) return;

    const peeked = inputName ? peekOverlayQuote(inputName, inputNumber) : undefined;
    if (peeked && quoteMatchesOcr(peeked, inputNumber, inputName)) {
      quotesRef.current.set(id, peeked);
      pricedKeysRef.current.set(id, key);
      lookingUpRef.current.delete(id);
      setQuoteVersion((value) => value + 1);
      return;
    }

    if (lookingUpRef.current.has(id) && pricedKeysRef.current.get(id) === key) return;
    lookingUpRef.current.add(id);
    pricedKeysRef.current.set(id, key);
    const generation = scanGenRef.current;
    void resolveOverlayQuote(inputName, inputNumber).then((quote) => {
      if (scanGenRef.current !== generation) return;
      const accepted = quote && quoteMatchesOcr(quote, inputNumber, inputName) ? quote : null;
      quotesRef.current.set(id, accepted);
      lookingUpRef.current.delete(id);
      setQuoteVersion((value) => value + 1);
    });
  }, []);

  const handleTracks = useCallback(
    (next: TrackedCard[]) => {
      if (!trackerRef.current) return;
      setTracks(next);
      const liveIds = new Set(next.map((track) => track.trackId));
      for (const id of [...quotesRef.current.keys()]) {
        if (!liveIds.has(id)) {
          quotesRef.current.delete(id);
          lookingUpRef.current.delete(id);
          pricedKeysRef.current.delete(id);
        }
      }
      for (const track of next) {
        const input = ocrLookupInput(track.ocrResult);
        if (input) requestQuote(track.trackId, input.name, input.collectorNumber);
      }

      const mapped = next.map((track) => {
        const quote = quotesRef.current.get(track.trackId);
        return {
          track,
          detection: trackToDetection(track, quote, lookingUpRef.current.has(track.trackId)),
        };
      });
      rememberRejectedDetections(
        mapped.map((item) => item.detection),
        rejectedBoxesRef.current,
      );
      const rejected = liveRejectedBoxes(rejectedBoxesRef.current);
      const visible = mapped
        .map(({ track, detection }) =>
          track.status !== 'identified' &&
          detection.status === 'scanning' &&
          overlapsRejectedBox(detection.box, rejected)
            ? { ...detection, status: 'unmatched' as const }
            : detection,
        )
        .filter(isRenderableDetection);

      if (!visible.length) {
        if (sourceRef.current === 'camera') setStatus(LIVE_IDLE_STATUS);
        else if (sourceRef.current === 'video') setStatus('Play the video or scrub to a frame with cards.');
        else if (sourceRef.current === 'demo') setStatus('Locking onto demo cards…');
        return;
      }
      const identified = visible.filter((item) => item.status === 'matched' || item.status === 'unpriced').length;
      setStatus(
        visible.length > 1
          ? `Tracking ${visible.length} cards${identified ? ` · ${identified} identified` : ''}`
          : identified
            ? visible[0].status === 'unpriced' ? 'Card identified · price unavailable' : 'Card locked'
            : 'Scanning…',
      );
    },
    [requestQuote],
  );

  const startTracker = useCallback(
    (media: HTMLVideoElement | HTMLCanvasElement) => {
      stopTracker();
      const tracker = createVideoCardTracker({
        maxCards: 9,
        detectWidth: 420,
        ocrIntervalMs: 900,
        enableOcr: true,
      });
      tracker.attach(media);
      trackerRef.current = tracker;
      trackerUnsubRef.current = tracker.subscribe((next) => {
        if (trackerRef.current !== tracker) return;
        handleTracks(next);
      });
      tracker.start();
    },
    [handleTracks, stopTracker],
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => setViewport({ width: stage.clientWidth, height: stage.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    void refreshCameraDevices();
    const media = navigator.mediaDevices;
    const onDeviceChange = () => {
      void refreshCameraDevices();
    };
    media?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      pendingUploadRef.current?.abort();
      media?.removeEventListener?.('devicechange', onDeviceChange);
      stopTracker();
      stopDemo();
      stopLiveCamera();
      revokeObjectUrl();
    };
  }, [refreshCameraDevices, revokeObjectUrl, stopDemo, stopLiveCamera, stopTracker]);

  async function startLiveCamera(deviceId = selectedDeviceRef.current) {
    resetMedia();
    const request = new AbortController();
    cameraRequest.current = request;
    setSource('camera');
    setCameraStarting(true);
    setStatus('Connecting camera…');
    try {
      const session = await startUiCamera({
        deviceId,
        facing: 'environment',
        signal: request.signal,
      });
      const video = videoRef.current;
      if (request.signal.aborted || !video) {
        stopUiCamera(session);
        return;
      }
      cameraRef.current = session;
      if (session.deviceId) setSelectedDeviceId(session.deviceId);
      await attachMediaStream(video, session.stream);
      if (request.signal.aborted) return;
      setMediaSize({ width: video.videoWidth || 1280, height: video.videoHeight || 720 });
      startTracker(video);
      await refreshCameraDevices();
      if (request.signal.aborted) return;
      setCameraStarting(false);
      setCameraReady(true);
      setCameraIssue(null);
      setStatus(LIVE_IDLE_STATUS);
    } catch (error) {
      if (request.signal.aborted) return;
      stopLiveCamera();
      setCameraStarting(false);
      setCameraReady(false);
      setSource('camera');
      setCameraIssue(classifyCameraError(error));
      setStatus(classifyCameraError(error).title);
      await refreshCameraDevices();
    }
  }

  async function startDemo(mode: DemoStreamMode = demoMode) {
    resetMedia();
    setSource('demo');
    setDemoMode(mode);
    setStatus(`Starting ${mode} demo…`);
    const video = videoRef.current;
    const canvasHost = demoCanvasRef.current;
    if (!video) return;

    const portrait = window.innerHeight > window.innerWidth;
    const demo = createDemoCardStream({
      mode,
      width: portrait ? 720 : 1280,
      height: portrait ? 1280 : 720,
      fps: 30,
    });
    demoRef.current = demo;
    demo.start();

    try {
      if (demo.stream) {
        await demo.attachTo(video);
        await waitForVideo(video);
        if (demoRef.current !== demo) return;
        setDemoUsesCanvas(false);
        setMediaSize({ width: video.videoWidth || demo.canvas.width, height: video.videoHeight || demo.canvas.height });
        startTracker(video);
      } else if (canvasHost) {
        canvasHost.width = demo.canvas.width;
        canvasHost.height = demo.canvas.height;
        setDemoUsesCanvas(true);
        setMediaSize({ width: demo.canvas.width, height: demo.canvas.height });
        const pump = () => {
          if (demoRef.current !== demo) return;
          const ctx = canvasHost.getContext('2d');
          ctx?.drawImage(demo.canvas, 0, 0);
          requestAnimationFrame(pump);
        };
        pump();
        startTracker(demo.canvas);
      }
      setStatus(`${labelForMode(mode)} demo running`);
    } catch (error) {
      if (demoRef.current !== demo) return;
      setSource('idle');
      setStatus(error instanceof Error ? error.message : 'Unable to start the demo stream.');
    }
  }

  function switchDemoMode(mode: DemoStreamMode) {
    const demo = demoRef.current;
    if (!demo || source !== 'demo') {
      void startDemo(mode);
      return;
    }
    pendingUploadRef.current?.abort();
    pendingUploadRef.current = null;
    setUploadError(null);
    demo.setMode(mode);
    setDemoMode(mode);
    scanGenRef.current += 1;
    resetQuotes();
    const media = demoUsesCanvas ? demo.canvas : videoRef.current;
    if (media) startTracker(media);
    setStatus(`${labelForMode(mode)} demo running`);
  }

  async function handleUpload(file: File) {
    pendingUploadRef.current?.abort();
    const request = new AbortController();
    pendingUploadRef.current = request;
    setUploadError(null);
    if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)) {
      const url = URL.createObjectURL(file);
      try {
        await validateVideoUpload(url, request.signal);
      } catch {
        URL.revokeObjectURL(url);
        if (!request.signal.aborted) setUploadError("Couldn't open this video. Try a readable MP4 or WebM.");
        return;
      }
      const video = fileVideoRef.current;
      if (request.signal.aborted || !video) {
        URL.revokeObjectURL(url);
        return;
      }
      resetMedia();
      const generation = scanGenRef.current;
      objectUrlRef.current = url;
      setSource('video');
      setStatus('Video loaded. Tracking runs while it plays.');
      video.srcObject = null;
      video.src = url;
      video.playsInline = true;
      video.muted = true;
      await video.play().catch(() => undefined);
      await waitForVideo(video);
      if (generation !== scanGenRef.current) return;
      setVideoPaused(video.paused);
      setMediaSize({ width: video.videoWidth, height: video.videoHeight });
      startTracker(video);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setUploadError("Couldn't open this file. Choose a photo or video.");
      return;
    }

    let prepared: { canvas: HTMLCanvasElement; preview: string; found: ReturnType<typeof detectPhotoCards> };
    try {
      const image = await loadImageFromFile(file);
      if (request.signal.aborted) return;
      const canvas = canvasFromImage(image);
      prepared = { canvas, preview: canvas.toDataURL('image/jpeg', 0.9), found: detectPhotoCards(image) };
    } catch {
      if (!request.signal.aborted) setUploadError("Couldn't open this photo. Try a readable JPEG or PNG.");
      return;
    }
    if (request.signal.aborted) return;
    const { canvas, preview, found } = prepared;
    resetMedia();
    const generation = scanGenRef.current;
    setSource('photo');
    setPhotoUrl(preview);
    setMediaSize({ width: canvas.width, height: canvas.height });

    const nextCards: PhotoScanCard[] = found.map((card, index) => ({
      id: `photo-${index + 1}`,
      box: card.bbox,
    }));
    setPhotoCards(nextCards);
    setStatus(found.length > 1 ? `Scanning ${found.length} cards…` : 'Scanning…');

    for (const card of nextCards) {
      if (scanGenRef.current !== generation) return;
      lookingUpRef.current.add(card.id);
      setQuoteVersion((value) => value + 1);
      try {
        const identified = await identifyPhotoCard(canvas, card.box);
        if (scanGenRef.current !== generation) return;
        lookingUpRef.current.delete(card.id);
        setPhotoCards((current) =>
          current.map((item) =>
            item.id === card.id ? { ...item, ocr: identified.ocr, quote: identified.quote } : item,
          ),
        );
        if (identified.quote) quotesRef.current.set(card.id, identified.quote);
      } catch {
        if (scanGenRef.current !== generation) return;
        lookingUpRef.current.delete(card.id);
        setPhotoCards((current) =>
          current.map((item) => (item.id === card.id ? { ...item, quote: null } : item)),
        );
      }
    }

    if (scanGenRef.current === generation) {
      const matched = nextCards.map((card) => quotesRef.current.get(card.id)).filter((quote) => quote != null);
      const priced = matched.filter((quote) => hasDisplayPrice(quote.marketPrice)).length;
      const unavailable = matched.length - priced;
      setStatus(unavailable
        ? matched.length === 1 ? 'Card identified · price unavailable' : `${matched.length} identified · ${unavailable} without prices`
        : priced > 1 ? `${priced} cards priced` : priced === 1 ? 'Card locked' : 'No Pokémon cards found.');
    }
  }

  function toggleVideoPlayback() {
    const video = fileVideoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  }

  function replayVideo() {
    const video = fileVideoRef.current;
    if (!video) return;
    video.currentTime = 0;
    void video.play();
  }

  function cycleCamera() {
    const next = nextVideoInput(cameraDevices, selectedDeviceId);
    if (!next) {
      void startLiveCamera();
      return;
    }
    setSelectedDeviceId(next.deviceId);
    void startLiveCamera(next.deviceId);
  }

  const liveVisible = (source === 'camera' || source === 'demo') && !demoUsesCanvas && !cameraIssue;
  const demoCanvasVisible = source === 'demo' && demoUsesCanvas;
  const cameraLive = source === 'camera' && cameraReady && !cameraIssue && !cameraStarting;
  const showReticle = cameraLive && visibleDetections.length === 0;
  const showCameraHud = source === 'camera';
  const statusText = uploadError ?? (cameraIssue ? cameraIssue.title : cameraStarting ? 'Connecting camera…' : status);

  return (
    <div className="ar-shell">
      <div className="ar-stage" ref={stageRef}>
        <video
          ref={videoRef}
          className={`ar-media ${source === 'camera' ? 'cover' : 'contain'}${liveVisible ? ' visible' : ''}`}
          playsInline
          muted
          autoPlay
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            setMediaSize({ width: video.videoWidth, height: video.videoHeight });
          }}
        />
        <canvas
          ref={demoCanvasRef}
          className={`ar-media contain${demoCanvasVisible ? ' visible' : ''}`}
        />
        <video
          ref={fileVideoRef}
          className={source === 'video' ? 'ar-media contain visible' : 'ar-media contain'}
          playsInline
          muted
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            setMediaSize({ width: video.videoWidth, height: video.videoHeight });
            setVideoDuration(video.duration || 0);
          }}
          onTimeUpdate={(event) => setVideoTime(event.currentTarget.currentTime)}
          onPlay={() => setVideoPaused(false)}
          onPause={() => setVideoPaused(true)}
          onEnded={() => setVideoPaused(true)}
        />
        {photoUrl && source === 'photo' ? (
          <img
            className="ar-media contain visible"
            src={photoUrl}
            alt="Uploaded card photo"
            onLoad={(event) => {
              const image = event.currentTarget;
              setMediaSize({ width: image.naturalWidth, height: image.naturalHeight });
            }}
          />
        ) : null}

        {source === 'idle' ? (
          <div className="ar-idle">
            <p className="ar-kicker">Pokémon AR Price Scanner</p>
            <h1>Point, upload, or run the demo</h1>
            <p>Live prices lock onto every card in frame.</p>
            <button type="button" className="ar-connect" onClick={() => void startLiveCamera()}>
              Connect camera
            </button>
          </div>
        ) : null}

        {source === 'camera' && cameraStarting ? (
          <div className="ar-recovery" data-testid="camera-connecting">
            <p className="ar-kicker">Live Camera</p>
            <h2>Connecting camera…</h2>
            <p>Allow access if the browser asks, then hold a card in frame.</p>
          </div>
        ) : null}

        {source === 'camera' && cameraIssue ? (
          <div className="ar-recovery" data-testid="camera-recovery">
            <p className="ar-kicker">Live Camera</p>
            <h2>{cameraIssue.title}</h2>
            <p>{cameraIssue.detail}</p>
            <div className="ar-recovery-actions">
              <button type="button" className="ar-connect" onClick={() => void startLiveCamera()}>
                Retry
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()}>
                Switch to Upload
              </button>
              <button type="button" onClick={() => void startDemo(demoMode)}>
                Switch to Demo
              </button>
            </div>
          </div>
        ) : null}

        {showReticle ? (
          <div className="ar-reticle" data-testid="live-reticle" aria-hidden="true">
            <span className="ar-reticle-corner tl" />
            <span className="ar-reticle-corner tr" />
            <span className="ar-reticle-corner bl" />
            <span className="ar-reticle-corner br" />
          </div>
        ) : null}

        <ArOverlay
          detections={detections}
          contentRect={contentRect}
          viewportWidth={viewport.width}
          viewportHeight={viewport.height}
        />

        <div className="ar-total" aria-live="polite" data-testid="on-screen-total">
          <span>{unpricedCount ? 'Known total' : 'On-screen total'}</span>
          <strong>{unpricedCount && !sessionTotal.cardCount ? '—' : formatUsd(sessionTotal.totalValue)}</strong>
          <em>
            {unpricedCount
              ? `${sessionTotal.cardCount} priced · ${unpricedCount} unpriced`
              : `${sessionTotal.cardCount} card${sessionTotal.cardCount === 1 ? '' : 's'}`}
          </em>
        </div>

        {source === 'video' ? (
          <div className="ar-video-controls">
            <button type="button" onClick={toggleVideoPlayback}>
              {videoPaused ? 'Play' : 'Pause'}
            </button>
            <input
              type="range"
              min={0}
              max={videoDuration || 0}
              step={0.05}
              value={Math.min(videoTime, videoDuration || 0)}
              aria-label="Scrub video"
              onChange={(event) => {
                const video = fileVideoRef.current;
                if (!video) return;
                video.currentTime = Number(event.target.value);
                setVideoTime(video.currentTime);
              }}
            />
            <button type="button" onClick={replayVideo}>
              Replay
            </button>
          </div>
        ) : null}

        <div className="ar-hud">
          <button
            type="button"
            className={source === 'camera' ? 'active' : ''}
            onClick={() => {
              if (!cameraLive && !cameraStarting) {
                void startLiveCamera();
                return;
              }
              resetMedia();
              setSource('idle');
              setStatus('Camera stopped');
            }}
          >
            {cameraLive || cameraStarting ? 'Stop camera' : 'Live Camera'}
          </button>
          {showCameraHud ? (
            <div className="ar-camera-picker" data-testid="camera-device-selector">
              <label className="sr-only" htmlFor="camera-device">
                Camera
              </label>
              <select
                id="camera-device"
                value={selectedDeviceId ?? ''}
                aria-label="Camera device"
                onChange={(event) => {
                  const deviceId = event.target.value || undefined;
                  setSelectedDeviceId(deviceId);
                  void startLiveCamera(deviceId);
                }}
              >
                {cameraDevices.length ? (
                  cameraDevices.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {friendlyDeviceLabel(device, index)}
                    </option>
                  ))
                ) : (
                  <option value="">Camera</option>
                )}
              </select>
              <button type="button" className="ar-cycle" onClick={cycleCamera} aria-label="Switch camera">
                Switch
              </button>
            </div>
          ) : null}
          <button
            type="button"
            className={source === 'photo' || source === 'video' ? 'active' : ''}
            onClick={() => fileInputRef.current?.click()}
          >
            Upload
          </button>
          <button type="button" className={source === 'demo' ? 'active' : ''} onClick={() => void startDemo(demoMode)}>
            Demo
          </button>
          {source === 'demo'
            ? DEMO_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={demoMode === mode ? 'active' : ''}
                  data-testid={`demo-mode-${mode}`}
                  onClick={() => switchDemoMode(mode)}
                >
                  {labelForMode(mode)}
                </button>
              ))
            : null}
        </div>

        <p
          className={`ar-status${showReticle ? ' live' : ''}`}
          aria-live="polite"
          data-testid="live-status-pill"
        >
          {showReticle && !uploadError ? LIVE_IDLE_STATUS : statusText}
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleUpload(file);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}

function labelForMode(mode: DemoStreamMode): string {
  if (mode === 'single') return 'Single';
  if (mode === 'spread') return 'Spread';
  return 'Binder';
}

async function resolveOverlayQuote(name?: string, collectorNumber?: string): Promise<OverlayQuote | null> {
  const primary = await lookupOverlayQuote({ name, collectorNumber });
  if (primary) return primary;
  const bareNumber = collectorNumber?.split('/')[0]?.trim();
  if (name && bareNumber && bareNumber !== collectorNumber) {
    const byNameAndNumber = await lookupOverlayQuote({ name, collectorNumber: bareNumber });
    if (byNameAndNumber) return byNameAndNumber;
  }
  if (collectorNumber) return lookupOverlayQuote({ collectorNumber });
  return null;
}

function liveRejectedBoxes(entries: Array<{ box: NormBox; until: number }>): NormBox[] {
  const now = Date.now();
  return entries.filter((entry) => entry.until > now).map((entry) => entry.box);
}

function rememberRejectedDetections(
  detections: ArDetection[],
  store: Array<{ box: NormBox; until: number }>,
): void {
  const now = Date.now();
  for (let index = store.length - 1; index >= 0; index -= 1) {
    if (store[index].until <= now) store.splice(index, 1);
  }
  for (const detection of detections) {
    if (detection.status !== 'unmatched') continue;
    const existing = store.find((entry) => overlapsRejectedBox(detection.box, [entry.box]));
    if (existing) {
      existing.box = detection.box;
      existing.until = now + 4500;
    } else {
      store.push({ box: detection.box, until: now + 4500 });
    }
  }
}

function waitForVideo(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('loadeddata', done);
      video.removeEventListener('playing', done);
      resolve();
    };
    video.addEventListener('loadeddata', done);
    video.addEventListener('playing', done);
    window.setTimeout(done, 800);
  });
}
