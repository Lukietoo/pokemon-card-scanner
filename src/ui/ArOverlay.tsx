import { formatUsd } from '../pricing/condition';
import type { ArDetection, ScreenRect } from './arTypes';
import { badgeAnchor, boxToScreen } from './mediaLayout';

interface ArOverlayProps {
  detections: ArDetection[];
  contentRect: ScreenRect;
  viewportWidth: number;
  viewportHeight: number;
}

export function ArOverlay({ detections, contentRect, viewportWidth, viewportHeight }: ArOverlayProps) {
  return (
    <div className="ar-overlay" aria-live="polite">
      {detections.map((detection) => {
        const box = boxToScreen(detection.box, contentRect);
        const badge = badgeAnchor(box, viewportWidth, viewportHeight);
        const compact = box.width < 118;
        const priceLabel =
          detection.status === 'scanning'
            ? 'Scanning…'
            : detection.status === 'unmatched'
              ? 'No match'
              : formatUsd(detection.price);
        return (
          <div key={detection.id} data-testid="ar-card">
            <div
              className={`ar-box ${detection.status}`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            >
              <span className="ar-corner tl" />
              <span className="ar-corner tr" />
              <span className="ar-corner bl" />
              <span className="ar-corner br" />
            </div>
            <div
              className={`ar-badge ${detection.status} ${badge.placement}${compact ? ' compact' : ''}`}
              data-testid="price-badge"
              style={{ left: badge.left, top: badge.top, width: badge.width }}
            >
              <strong>{priceLabel}</strong>
              {compact ? null : (
                <span>
                  {detection.name ?? 'Identifying card'}
                  {detection.setName ? ` · ${detection.setName}` : ''}
                  {detection.collectorNumber ? ` · ${detection.collectorNumber}` : ''}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
