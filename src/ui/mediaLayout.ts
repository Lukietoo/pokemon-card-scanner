import type { NormBox, ScreenRect } from './arTypes';

export function mediaContentRect(
  containerWidth: number,
  containerHeight: number,
  mediaWidth: number,
  mediaHeight: number,
  fit: 'cover' | 'contain',
): ScreenRect {
  if (!containerWidth || !containerHeight || !mediaWidth || !mediaHeight) {
    return { left: 0, top: 0, width: containerWidth, height: containerHeight };
  }

  const containerRatio = containerWidth / containerHeight;
  const mediaRatio = mediaWidth / mediaHeight;
  const widthLimited = fit === 'contain' ? mediaRatio > containerRatio : mediaRatio < containerRatio;

  if (widthLimited) {
    const width = containerWidth;
    const height = containerWidth / mediaRatio;
    return { left: 0, top: (containerHeight - height) / 2, width, height };
  }

  const height = containerHeight;
  const width = containerHeight * mediaRatio;
  return { left: (containerWidth - width) / 2, top: 0, width, height };
}

export function boxToScreen(box: NormBox, content: ScreenRect): ScreenRect {
  return {
    left: content.left + box.x * content.width,
    top: content.top + box.y * content.height,
    width: box.width * content.width,
    height: box.height * content.height,
  };
}

export function badgeAnchor(box: ScreenRect, viewportWidth: number, viewportHeight: number): {
  left: number;
  top: number;
  width: number;
  placement: 'above' | 'below' | 'inside';
} {
  const badgeWidth = Math.min(220, Math.max(108, Math.min(Math.max(box.width - 12, 108), box.width * 0.92)));
  const badgeHeight = 54;
  const nearTopEdge = box.top < 18;
  const placement: 'above' | 'below' | 'inside' = 'inside';

  let left = box.left + (box.width - badgeWidth) / 2;
  let top = nearTopEdge ? box.top + 8 : box.top + box.height - badgeHeight - 8;
  const hudReserve = 92;

  left = Math.max(8, Math.min(left, viewportWidth - badgeWidth - 8));
  top = Math.max(box.top + 6, Math.min(top, box.top + box.height - badgeHeight - 6));
  if (top + badgeHeight > viewportHeight - hudReserve) {
    top = Math.max(box.top + 8, viewportHeight - hudReserve - badgeHeight);
  }
  top = Math.max(8, Math.min(top, viewportHeight - badgeHeight - 8));

  return { left, top, width: badgeWidth, placement };
}
