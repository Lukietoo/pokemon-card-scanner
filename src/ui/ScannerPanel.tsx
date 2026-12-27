import { useEffect, useMemo, useRef, useState } from 'react';
import type { CardMatch, CardVariant, CollectionEntry, ScannedCardResult } from '../types';
import { CONDITION_LABELS } from '../types';
import {
  SAMPLE_CARDS,
  alignmentFrame,
  captureFrame,
  oppositeFacing,
  scanImageSource,
  startCamera,
  stopCamera,
  type CameraFacing,
  type CameraSession,
} from '../vision';
import { lookupCards } from '../pricing/client';
import { marketPriceForVariant, pickDefaultVariant } from '../pricing/variants';
import { PriceBreakdown } from './PriceBreakdown';

interface ScannerPanelProps {
  onAddToCollection: (entry: CollectionEntry) => void;
}

export function ScannerPanel({ onAddToCollection }: ScannerPanelProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<CameraSession | null>(null);
  const [facing, setFacing] = useState<CameraFacing>('environment');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Ready to scan a card.');
  const [results, setResults] = useState<ScannedCardResult[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [variant, setVariant] = useState<CardVariant>('holofoil');
  const [refineName, setRefineName] = useState('');
  const [refineNumber, setRefineNumber] = useState('');

  const active = results.find((result) => result.id === activeId) ?? results[0];
  const selectedMatch = useMemo(
    () => active?.matches.find((match) => match.id === active.selectedMatchId) ?? active?.matches[0],
    [active],
  );

  useEffect(() => {
    if (selectedMatch) setVariant(pickDefaultVariant(selectedMatch.price));
  }, [selectedMatch]);

  useEffect(() => {
    return () => stopCamera(sessionRef.current);
  }, []);

  async function enableCamera(nextFacing = facing) {
    setCameraError(null);
    try {
      stopCamera(sessionRef.current);
      const session = await startCamera(nextFacing);
      sessionRef.current = session;
      setFacing(nextFacing);
      setCameraOn(true);
      if (videoRef.current) {
        videoRef.current.srcObject = session.stream;
        await videoRef.current.play();
      }
    } catch (error) {
      setCameraOn(false);
      setCameraError(error instanceof Error ? error.message : 'Unable to start the camera.');
    }
  }

  function disableCamera() {
    stopCamera(sessionRef.current);
    sessionRef.current = null;
    setCameraOn(false);
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  async function runScan(source: HTMLCanvasElement | File | string, origin: ScannedCardResult['source']) {
    setBusy(true);
    setStatus(origin === 'sample' ? 'Running sample scan through OCR and price lookup…' : 'Scanning card…');
    try {
      const result = await scanImageSource(source, origin);
      setResults((current) => [result, ...current]);
      setActiveId(result.id);
      setRefineName(result.ocr.name ?? '');
      setRefineNumber(result.ocr.collectorNumber ?? '');
      setStatus(
        result.matches.length
          ? `Matched ${result.matches[0].name} · ${result.matches[0].collectorNumber}`
          : 'No confident match yet. Refine the name or collector number.',
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Scan failed.');
    } finally {
      setBusy(false);
    }
  }

  async function captureFromCamera() {
    const video = videoRef.current;
    if (!video) return;
    const frame = alignmentFrame(video);
    const canvas = captureFrame(video, frame);
    await runScan(canvas, 'camera');
  }

  async function handleFiles(files: FileList | File[]) {
    const images = [...files].filter((file) => file.type.startsWith('image/'));
    for (const file of images) {
      await runScan(file, 'upload');
    }
  }

  async function refineActive() {
    if (!active) return;
    setBusy(true);
    setStatus('Refining candidate matches…');
    try {
      const lookup = await lookupCards({
        name: refineName || active.ocr.name,
        collectorNumber: refineNumber || active.ocr.collectorNumber,
        hp: active.ocr.hp,
        rawText: active.ocr.rawText,
      });
      setResults((current) =>
        current.map((result) =>
          result.id === active.id
            ? {
                ...result,
                matches: lookup.matches,
                selectedMatchId: lookup.matches[0]?.id,
                needsRefinement: lookup.matches.length === 0,
                status: lookup.matches.length ? 'matched' : 'unmatched',
              }
            : result,
        ),
      );
      setStatus(lookup.matches.length ? `Refined to ${lookup.matches[0].name}` : 'Still no match. Try another spelling.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Refinement failed.');
    } finally {
      setBusy(false);
    }
  }

  function addSelected() {
    if (!selectedMatch) return;
    const now = new Date().toISOString();
    onAddToCollection({
      id: crypto.randomUUID(),
      cardId: selectedMatch.id,
      name: selectedMatch.name,
      setId: selectedMatch.setId,
      setName: selectedMatch.setName,
      number: selectedMatch.number,
      collectorNumber: selectedMatch.collectorNumber,
      rarity: selectedMatch.rarity,
      imageUrl: selectedMatch.imageSmall,
      variant,
      condition: 'nearMint',
      quantity: 1,
      unitMarketPrice: marketPriceForVariant(selectedMatch.price, variant),
      priceSource: selectedMatch.price?.source ?? 'fallback',
      addedAt: now,
      updatedAt: now,
    });
    setStatus(`Added ${selectedMatch.name} to the collection binder.`);
  }

  return (
    <section className="panel scanner-panel">
      <header className="panel-header">
        <div>
          <p className="eyebrow">Scanner</p>
          <h2>Identify a card and pull live prices</h2>
        </div>
        <span className={busy ? 'status-pill busy' : 'status-pill'}>{busy ? 'Scanning' : 'Idle'}</span>
      </header>

      <div className="scanner-grid">
        <div className="viewfinder-block">
          <div className="viewfinder">
            <video ref={videoRef} playsInline muted className={cameraOn ? 'visible' : ''} />
            {!cameraOn ? <div className="viewfinder-placeholder" aria-hidden="true" /> : null}
            <div className="align-frame" aria-hidden="true">
              <span>Align card</span>
            </div>
            {busy ? <div className="scan-overlay">Reading name, HP, and collector number…</div> : null}
          </div>

          <div className="toolbar">
            {cameraOn ? (
              <>
                <button type="button" className="primary" onClick={() => void captureFromCamera()} disabled={busy}>
                  Capture card
                </button>
                <button type="button" onClick={() => void enableCamera(oppositeFacing(facing))}>
                  Switch to {facing === 'environment' ? 'front' : 'back'} camera
                </button>
                <button type="button" onClick={disableCamera}>
                  Stop camera
                </button>
              </>
            ) : (
              <button type="button" className="primary" onClick={() => void enableCamera()}>
                Start camera
              </button>
            )}
          </div>
          {cameraError ? <p className="error-text">{cameraError}</p> : null}
          <p className="viewfinder-help">Start the camera and align a card in the gold frame, or upload a photo below.</p>

          <div
            className={dragOver ? 'dropzone active' : 'dropzone'}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              void handleFiles(event.dataTransfer.files);
            }}
          >
            <p>Drop card photos here, or choose files for a single or batch scan.</p>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>
              Upload photos
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                if (event.target.files) void handleFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </div>

          <div className="sample-row">
            <p>Try Sample Scan</p>
            <div className="sample-grid">
              {SAMPLE_CARDS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="sample-card"
                  disabled={busy}
                  onClick={() => void runScan(sample.src, 'sample')}
                >
                  <img src={sample.src} alt={sample.label} />
                  <span>{sample.label}</span>
                  <small>{sample.hint}</small>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="result-block">
          <p className="status-line">{status}</p>
          {active ? (
            <>
              <div className="ocr-card">
                <img src={active.previewDataUrl} alt="Processed scan" />
                <div>
                  <h3>OCR readout</h3>
                  <p>
                    <strong>Name:</strong> {active.ocr.name ?? '—'}
                  </p>
                  <p>
                    <strong>Collector no:</strong> {active.ocr.collectorNumber ?? '—'}
                  </p>
                  <p>
                    <strong>HP:</strong> {active.ocr.hp ?? '—'}
                  </p>
                  <p>
                    <strong>Confidence:</strong> {Math.round(active.ocr.confidence)}%
                  </p>
                </div>
              </div>

              {active.needsRefinement ? (
                <div className="refine-box">
                  <p>OCR confidence is low. Refine the candidate match:</p>
                  <div className="refine-fields">
                    <input value={refineName} onChange={(event) => setRefineName(event.target.value)} placeholder="Card name" />
                    <input
                      value={refineNumber}
                      onChange={(event) => setRefineNumber(event.target.value)}
                      placeholder="Collector number"
                    />
                    <button type="button" onClick={() => void refineActive()} disabled={busy}>
                      Refine match
                    </button>
                  </div>
                </div>
              ) : null}

              {active.matches.length ? (
                <div className="match-list">
                  {active.matches.map((match) => (
                    <MatchOption
                      key={match.id}
                      match={match}
                      selected={match.id === selectedMatch?.id}
                      onSelect={() =>
                        setResults((current) =>
                          current.map((result) =>
                            result.id === active.id ? { ...result, selectedMatchId: match.id } : result,
                          ),
                        )
                      }
                    />
                  ))}
                </div>
              ) : null}

              {selectedMatch ? (
                <>
                  <div className="selected-match">
                    <img src={selectedMatch.imageLarge || selectedMatch.imageSmall} alt={selectedMatch.name} />
                    <div>
                      <h3>
                        {selectedMatch.name} · {selectedMatch.collectorNumber}
                      </h3>
                      <p>
                        {selectedMatch.setName}
                        {selectedMatch.rarity ? ` · ${selectedMatch.rarity}` : ''}
                        {selectedMatch.hp ? ` · ${selectedMatch.hp} HP` : ''}
                      </p>
                    </div>
                  </div>
                  <PriceBreakdown match={selectedMatch} selectedVariant={variant} onVariantChange={setVariant} />
                  <button type="button" className="primary wide" onClick={addSelected}>
                    Add to Collection
                  </button>
                </>
              ) : null}
            </>
          ) : (
            <div className="empty-result">
              <p>Scan a card to see the detected print, live price breakdown, and collection actions.</p>
              <p className="muted">Condition defaults to {CONDITION_LABELS.nearMint} when a card is added.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function MatchOption({
  match,
  selected,
  onSelect,
}: {
  match: CardMatch;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button type="button" className={selected ? 'match-option selected' : 'match-option'} onClick={onSelect}>
      <img src={match.imageSmall} alt="" />
      <span>
        {match.name} · {match.setName} · {match.collectorNumber}
      </span>
    </button>
  );
}
