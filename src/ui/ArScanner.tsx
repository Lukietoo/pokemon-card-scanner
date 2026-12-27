import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatUsd } from '../pricing/condition';
import { loadImageFromFile, startCamera, stopCamera, type CameraSession } from '../vision';
import { ArOverlay } from './ArOverlay';
import type { ArDetection, ArSource } from './arTypes';
import { canvasFromMedia, cropNormBox, detectCardBoxes } from './detectCards';
import { composeDemoPortfolio } from './demoPortfolio';
import { identifyCrop, identifyKnownCard } from './identify';
import { mediaContentRect } from './mediaLayout';

const SCAN_INTERVAL_MS = 2200;

export function ArScanner() {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileVideoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<CameraSession | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const scanLockRef = useRef(false);
  const scanGenRef = useRef(0);
  const sourceRef = useRef<ArSource>('idle');

  const [source, setSource] = useState<ArSource>('idle');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [mediaSize, setMediaSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [detections, setDetections] = useState<ArDetection[]>([]);
  const [status, setStatus] = useState('Choose Live Camera, Upload, or Demo.');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoPaused, setVideoPaused] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);

  sourceRef.current = source;

  const fit = source === 'camera' ? 'cover' : 'contain';
  const contentRect = useMemo(
    () => mediaContentRect(viewport.width, viewport.height, mediaSize.width, mediaSize.height, fit),
    [fit, mediaSize.height, mediaSize.width, viewport.height, viewport.width],
  );

  const priced = detections.filter((item) => item.status === 'matched' && typeof item.price === 'number');
  const onScreenTotal = priced.reduce((sum, item) => sum + (item.price ?? 0), 0);

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const stopLiveCamera = useCallback(() => {
    stopCamera(cameraRef.current);
    cameraRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const resetMedia = useCallback(() => {
    scanGenRef.current += 1;
    scanLockRef.current = false;
    stopLiveCamera();
    revokeObjectUrl();
    setPhotoUrl(null);
    setDetections([]);
    setMediaSize({ width: 0, height: 0 });
    setVideoPaused(true);
    setVideoTime(0);
    setVideoDuration(0);
    setCameraError(null);
  }, [revokeObjectUrl, stopLiveCamera]);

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
    return () => {
      stopLiveCamera();
      revokeObjectUrl();
    };
  }, [revokeObjectUrl, stopLiveCamera]);

  const applyIdentified = useCallback((id: string, identified: Awaited<ReturnType<typeof identifyKnownCard>> | null) => {
    setDetections((current) =>
      current.map((item) =>
        item.id === id
          ? identified
            ? {
                ...item,
                status: 'matched',
                name: identified.name,
                setName: identified.setName,
                collectorNumber: identified.collectorNumber,
                cardId: identified.cardId,
                price: identified.price,
              }
            : { ...item, status: 'unmatched', name: 'No match', price: null }
          : item,
      ),
    );
  }, []);

  const scanCanvas = useCallback(
    async (canvas: HTMLCanvasElement, origin: 'camera' | 'upload' | 'sample', fallbackFullFrame: boolean) => {
      if (scanLockRef.current) return;
      const generation = scanGenRef.current;
      scanLockRef.current = true;
      try {
        const boxes = detectCardBoxes(canvas, { fallbackFullFrame });
        if (scanGenRef.current !== generation) return;
        if (!boxes.length) {
          if (sourceRef.current === 'camera' || sourceRef.current === 'video') {
            setDetections([]);
            setStatus('Point the camera at one or more cards.');
          }
          return;
        }

        const next = boxes.map((box, index) => ({
          id: `scan-${index}-${Math.round(box.x * 1000)}-${Math.round(box.y * 1000)}`,
          box,
          status: 'scanning' as const,
        }));
        setDetections(next);
        setStatus(boxes.length > 1 ? `Tracking ${boxes.length} cards…` : 'Identifying card…');

        for (const detection of next) {
          if (scanGenRef.current !== generation) break;
          const crop = cropNormBox(canvas, detection.box);
          try {
            const identified = await identifyCrop(crop, origin);
            if (scanGenRef.current !== generation) break;
            applyIdentified(detection.id, identified);
          } catch {
            if (scanGenRef.current !== generation) break;
            applyIdentified(detection.id, null);
          }
        }

        if (scanGenRef.current === generation) {
          setStatus(boxes.length > 1 ? `${boxes.length} cards in frame` : 'Card locked');
        }
      } finally {
        if (scanGenRef.current === generation) scanLockRef.current = false;
      }
    },
    [applyIdentified],
  );

  async function startLiveCamera() {
    resetMedia();
    setSource('camera');
    setStatus('Starting rear camera…');
    try {
      const session = await startCamera('environment');
      cameraRef.current = session;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = session.stream;
      await video.play();
      setMediaSize({ width: video.videoWidth || 1280, height: video.videoHeight || 720 });
      setStatus('Live camera ready. Hold a card in frame.');
    } catch (error) {
      setSource('idle');
      setCameraError(error instanceof Error ? error.message : 'Unable to start the camera.');
      setStatus('Camera unavailable. Try Upload or Demo.');
    }
  }

  async function startDemo() {
    resetMedia();
    setSource('demo');
    setStatus('Loading demo portfolio…');
    const portfolio = await composeDemoPortfolio();
    setPhotoUrl(portfolio.dataUrl);
    setMediaSize({ width: portfolio.width, height: portfolio.height });
    setDetections(
      portfolio.cards.map((card) => ({
        id: card.cardId,
        box: card.box,
        status: 'scanning',
        name: card.name,
        setName: card.setName,
        collectorNumber: card.collectorNumber,
      })),
    );

    await Promise.all(
      portfolio.cards.map(async (card) => {
        const identified = await identifyKnownCard(card);
        applyIdentified(card.cardId, identified);
      }),
    );
    setStatus('Demo portfolio priced');
  }

  async function handleUpload(file: File) {
    resetMedia();
    if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)) {
      const url = URL.createObjectURL(file);
      objectUrlRef.current = url;
      setSource('video');
      setPhotoUrl(null);
      setStatus('Video loaded. Detection runs while it plays.');
      const video = fileVideoRef.current;
      if (video) {
        video.src = url;
        await video.play().catch(() => undefined);
        setVideoPaused(video.paused);
      }
      return;
    }

    if (!file.type.startsWith('image/')) {
      setStatus('Upload a photo or a video file.');
      return;
    }

    setSource('photo');
    setStatus('Reading photo…');
    const image = await loadImageFromFile(file);
    const canvas = canvasFromMedia(image, image.naturalWidth || image.width, image.naturalHeight || image.height);
    setPhotoUrl(canvas.toDataURL('image/jpeg', 0.9));
    setMediaSize({ width: canvas.width, height: canvas.height });
    await scanCanvas(canvas, 'upload', true);
  }

  useEffect(() => {
    if (source !== 'camera') return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || scanLockRef.current) return;
      setMediaSize({ width: video.videoWidth, height: video.videoHeight });
      const canvas = canvasFromMedia(video, video.videoWidth, video.videoHeight);
      void scanCanvas(canvas, 'camera', false);
    }, SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [scanCanvas, source]);

  const scanVideoFrame = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video || video.readyState < 2 || !video.videoWidth || scanLockRef.current) return;
      setMediaSize({ width: video.videoWidth, height: video.videoHeight });
      const canvas = canvasFromMedia(video, video.videoWidth, video.videoHeight);
      void scanCanvas(canvas, 'upload', true);
    },
    [scanCanvas],
  );

  useEffect(() => {
    if (source !== 'video') return;
    const timer = window.setInterval(() => {
      const video = fileVideoRef.current;
      if (!video || video.paused) return;
      scanVideoFrame(video);
    }, SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [scanVideoFrame, source]);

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

  return (
    <div className="ar-shell">
      <div className="ar-stage" ref={stageRef}>
        <video
          ref={videoRef}
          className={source === 'camera' ? 'ar-media cover visible' : 'ar-media cover'}
          playsInline
          muted
          autoPlay
          onLoadedMetadata={(event) => {
            const video = event.currentTarget;
            setMediaSize({ width: video.videoWidth, height: video.videoHeight });
          }}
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
          onLoadedData={(event) => scanVideoFrame(event.currentTarget)}
          onTimeUpdate={(event) => setVideoTime(event.currentTarget.currentTime)}
          onPlay={() => setVideoPaused(false)}
          onPause={() => setVideoPaused(true)}
          onEnded={() => setVideoPaused(true)}
        />
        {photoUrl && (source === 'photo' || source === 'demo') ? (
          <img
            className="ar-media contain visible"
            src={photoUrl}
            alt={source === 'demo' ? 'Demo portfolio page' : 'Uploaded card photo'}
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

        <div className="ar-total" aria-live="polite">
          <span>On-screen total</span>
          <strong>{formatUsd(onScreenTotal)}</strong>
          <em>
            {priced.length} card{priced.length === 1 ? '' : 's'}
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
            Upload Photo or Video
          </button>
          <button type="button" className={source === 'demo' ? 'active' : ''} onClick={() => void startDemo()}>
            Demo
          </button>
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
