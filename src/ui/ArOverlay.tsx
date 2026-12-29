import { useEffect, useRef, useState } from 'react';
import { formatUsd } from '../pricing/condition';
import type { ArDetection, ScreenRect } from './arTypes';
import { badgeAnchor, boxToScreen } from './mediaLayout';
import { hasDisplayPrice, isRenderableDetection } from './overlayModel';

interface ArOverlayProps {
  detections: ArDetection[];
  contentRect: ScreenRect;
  viewportWidth: number;
  viewportHeight: number;
}

interface RenderedDetection extends ArDetection {
  leaving?: boolean;
}

const FADE_MS = 420;

export function ArOverlay({ detections, contentRect, viewportWidth, viewportHeight }: ArOverlayProps) {
  const [rendered, setRendered] = useState<RenderedDetection[]>(() => detections.filter(isRenderableDetection));
  const fadeTimersRef = useRef(new Map<string, number>());

  useEffect(() => {
    const nextVisible = detections.filter(isRenderableDetection);
    const nextIds = new Set(nextVisible.map((item) => item.id));

    setRendered((current) => {
      const next: RenderedDetection[] = [...nextVisible];
      for (const item of current) {
        if (nextIds.has(item.id)) {
          const timer = fadeTimersRef.current.get(item.id);
          if (timer) {
            window.clearTimeout(timer);
            fadeTimersRef.current.delete(item.id);
          }
          continue;
        }
        if (!fadeTimersRef.current.has(item.id)) {
          const timer = window.setTimeout(() => {
            fadeTimersRef.current.delete(item.id);
            setRendered((now) => now.filter((entry) => entry.id !== item.id));
          }, FADE_MS);
          fadeTimersRef.current.set(item.id, timer);
        }
        next.push({ ...item, leaving: true });
      }
      return next;
    });
  }, [detections]);

  useEffect(() => {
    const timers = fadeTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  return (
    <div className="ar-overlay" aria-live="polite">
      {rendered.map((detection) => {
        const box = boxToScreen(detection.box, contentRect);
        const badge = badgeAnchor(box, viewportWidth, viewportHeight);
        const compact = box.width < 170;
        const matched = detection.status === 'matched' && hasDisplayPrice(detection.price);
        const unpriced = detection.status === 'unpriced';
        const identified = matched || unpriced;
        const priceLabel = matched ? formatUsd(detection.price) : unpriced ? 'Price unavailable' : 'Scanning…';
        const priceSource = matched && detection.priceSource
          ? { live: 'Live', cached: 'Cached', fallback: 'Fallback' }[detection.priceSource]
          : null;
        const meta = [detection.setName, detection.eraYear].filter(Boolean).join(' · ');
        return (
          <div
            key={detection.id}
            data-testid="ar-card"
            className={`ar-card${detection.leaving ? ' leaving' : ''}`}
          >
            <div
              className={`ar-box ${identified ? 'matched' : 'scanning'}`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            >
              <span className="ar-corner tl" />
              <span className="ar-corner tr" />
              <span className="ar-corner bl" />
              <span className="ar-corner br" />
            </div>
            <div
              className={`ar-badge ${matched ? 'matched' : 'scanning'} ${badge.placement}${compact ? ' compact' : ''}`}
              data-testid="price-badge"
              style={{ left: badge.left, top: badge.top, width: badge.width }}
            >
              <strong>{priceLabel}</strong>
              {compact || !identified ? null : (
                <>
                  <span className="ar-badge-name">{detection.name ?? 'Pokémon card'}</span>
                  {meta ? <span className="ar-badge-meta">{meta}</span> : null}
                </>
              )}
              {priceSource ? <span className="ar-badge-meta">{priceSource}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
