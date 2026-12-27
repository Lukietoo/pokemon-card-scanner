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
  startCamera,
  stopCamera,
  warmupOcr,
  type CameraSession,
  type DemoCardStream,
  type DemoStreamMode,
  type TrackedCard,
  type VideoCardTracker,
} from '../vision';
import { ArOverlay } from './ArOverlay';
import type { ArDetection, ArSource } from './arTypes';
import { mediaContentRect } from './mediaLayout';
import {
  isAmbiguousCardName,
  isPlausibleOcrName,
  ocrLookupInput,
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

export function ArScanner() {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileVideoRef = useRef<HTMLVideoElement>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<CameraSession | null>(null);
  const trackerRef = useRef<VideoCardTracker | null>(null);
  const trackerUnsubRef = useRef<(() => void) | null>(null);
  const demoRef = useRef<DemoCardStream | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const quotesRef = useRef(new Map<string, OverlayQuote | null>());
  const lookingUpRef = useRef(new Set<string>());
  const pricedKeysRef = useRef(new Map<string, string>());
  const scanGenRef = useRef(0);
  const sourceRef = useRef<ArSource>('idle');

  const [source, setSource] = useState<ArSource>('idle');
  const [demoMode, setDemoMode] = useState<DemoStreamMode>('binder');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [tracks, setTracks] = useState<TrackedCard[]>([]);
  const [photoCards, setPhotoCards] = useState<PhotoScanCard[]>([]);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [status, setStatus] = useState('Choose Live Camera, Upload, or Demo.');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [demoUsesCanvas, setDemoUsesCanvas] = useState(false);

  sourceRef.current = source;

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
    return tracks.map((track) => {
      const quote = quotesRef.current.get(track.trackId);
      return trackToDetection(track, quote, lookingUpRef.current.has(track.trackId));
    });
  }, [photoCards, quoteVersion, source, tracks]);

  const sessionTotal = useMemo(
    () =>
      totalVideoSession(
        detections.map((item) => ({
          trackId: item.id,
          cardId: item.cardId,
          name: item.name,
          number: item.collectorNumber,
          marketPrice: item.status === 'matched' ? item.price : null,
        })),
      ),
    [detections],
  );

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
    stopCamera(cameraRef.current);
    cameraRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const resetQuotes = useCallback(() => {
    quotesRef.current.clear();
    lookingUpRef.current.clear();
    pricedKeysRef.current.clear();
    setQuoteVersion((value) => value + 1);
  }, []);

  const resetMedia = useCallback(() => {
    scanGenRef.current += 1;
    stopTracker();
    stopDemo();
    stopLiveCamera();
    revokeObjectUrl();
    resetQuotes();
    setPhotoUrl(null);
    setPhotoCards([]);
    setMediaSize({ width: 0, height: 0 });
    setVideoPaused(true);
    setVideoTime(0);
    setVideoDuration(0);
    setCameraError(null);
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
      if (!next.length) {
        if (sourceRef.current === 'camera') setStatus('Point the camera at one or more cards.');
        else if (sourceRef.current === 'video') setStatus('Play the video or scrub to a frame with cards.');
        else if (sourceRef.current === 'demo') setStatus('Locking onto demo cards…');
        return;
      }
      const identified = next.filter((track) => track.status === 'identified').length;
      setStatus(
        next.length > 1
          ? `Tracking ${next.length} cards${identified ? ` · ${identified} identified` : ''}`
          : identified
            ? 'Card locked'
            : 'Identifying card…',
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
    void warmupOcr();
    return () => {
      stopTracker();
      stopDemo();
      stopLiveCamera();
      revokeObjectUrl();
    };
  }, [revokeObjectUrl, stopDemo, stopLiveCamera, stopTracker]);

  async function startLiveCamera() {
    resetMedia();
    setSource('camera');
    setStatus('Starting rear camera…');
    try {
      const session = await startCamera('environment');
      cameraRef.current = session;
      const video = videoRef.current;
      if (!video) return;
      await attachMediaStream(video, session.stream);
      setMediaSize({ width: video.videoWidth || 1280, height: video.videoHeight || 720 });
      startTracker(video);
      setStatus('Live camera ready. Hold a card in frame.');
    } catch (error) {
      setSource('idle');
      setCameraError(error instanceof Error ? error.message : 'Unable to start the camera.');
      setStatus('Camera unavailable. Try Upload or Demo.');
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
    demo.setMode(mode);
    setDemoMode(mode);
    scanGenRef.current += 1;
    resetQuotes();
    const media = demoUsesCanvas ? demo.canvas : videoRef.current;
    if (media) startTracker(media);
    setStatus(`${labelForMode(mode)} demo running`);
  }

  async function handleUpload(file: File) {
    resetMedia();
    if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)) {
      const url = URL.createObjectURL(file);
      objectUrlRef.current = url;
      setSource('video');
      setPhotoUrl(null);
      setStatus('Video loaded. Tracking runs while it plays.');
      const video = fileVideoRef.current;
      if (!video) return;
      video.srcObject = null;
      video.src = url;
      video.playsInline = true;
      video.muted = true;
      await video.play().catch(() => undefined);
      await waitForVideo(video);
      setVideoPaused(video.paused);
      setMediaSize({ width: video.videoWidth, height: video.videoHeight });
      startTracker(video);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setStatus('Upload a photo or a video file.');
      return;
    }

    const generation = scanGenRef.current;
    setSource('photo');
    setStatus('Reading photo…');
    const image = await loadImageFromFile(file);
    if (scanGenRef.current !== generation) return;
    const canvas = canvasFromImage(image);
    setPhotoUrl(canvas.toDataURL('image/jpeg', 0.9));
    setMediaSize({ width: canvas.width, height: canvas.height });

    const found = detectPhotoCards(image);
    const nextCards: PhotoScanCard[] = found.map((card, index) => ({
      id: `photo-${index + 1}`,
      box: card.bbox,
    }));
    setPhotoCards(nextCards);
    setStatus(found.length > 1 ? `Scanning ${found.length} cards…` : 'Identifying card…');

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
      setStatus(found.length > 1 ? `${found.length} cards priced` : 'Card locked');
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

  const liveVisible = (source === 'camera' || source === 'demo') && !demoUsesCanvas;
  const demoCanvasVisible = source === 'demo' && demoUsesCanvas;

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
          </div>
        ) : null}

        <ArOverlay
          detections={detections}
          contentRect={contentRect}
          viewportWidth={viewport.width}
          viewportHeight={viewport.height}
        />

        <div className="ar-total" aria-live="polite" data-testid="on-screen-total">
          <span>On-screen total</span>
          <strong>{formatUsd(sessionTotal.totalValue)}</strong>
          <em>
            {sessionTotal.cardCount} card{sessionTotal.cardCount === 1 ? '' : 's'}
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
          <button type="button" className={source === 'camera' ? 'active' : ''} onClick={() => void startLiveCamera()}>
            Live Camera
          </button>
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

        <p className="ar-status" aria-live="polite">
          {cameraError ?? status}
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
