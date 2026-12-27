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
        return (
          <div key={detection.id}>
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
              className={`ar-badge ${detection.status} ${badge.placement}`}
              style={{ left: badge.left, top: badge.top, width: badge.width }}
            >
              <strong>{detection.status === 'scanning' ? 'Scanning…' : formatUsd(detection.price)}</strong>
              <span>
                {detection.name ?? 'Identifying card'}
                {detection.setName ? ` · ${detection.setName}` : ''}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
