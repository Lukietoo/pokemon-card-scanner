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

export function badgeAnchor(
  box: ScreenRect,
  viewportWidth: number,
  viewportHeight: number,
): {
  left: number;
  top: number;
  width: number;
  placement: 'above' | 'below' | 'inside';
} {
  const compact = box.width < 118;
  const badgeWidth = compact
    ? Math.min(88, Math.max(46, Math.min(box.width + 8, 88)))
    : Math.min(220, Math.max(108, Math.min(Math.max(box.width - 12, 108), box.width * 0.92)));
  const badgeHeight = compact ? 24 : 54;
  const topReserve = 10;
  const hudReserve = 92;

  let left = box.left + (box.width - badgeWidth) / 2;
  let top = box.top + 8;
  let placement: 'above' | 'below' | 'inside' = 'inside';

  if (compact && box.top >= badgeHeight + topReserve) {
    top = Math.max(topReserve, box.top - badgeHeight - 4);
    placement = 'above';
  } else if (box.height < badgeHeight + 20 && box.top >= badgeHeight + topReserve) {
    top = Math.max(topReserve, box.top - badgeHeight - 6);
    placement = 'above';
  }

  left = Math.max(8, Math.min(left, viewportWidth - badgeWidth - 8));
  top = Math.max(8, Math.min(top, viewportHeight - badgeHeight - 8));
  if (top + badgeHeight > viewportHeight - hudReserve && box.top > badgeHeight + 16) {
    top = Math.max(8, box.top - badgeHeight - 6);
    placement = 'above';
  }

  return { left, top, width: badgeWidth, placement };
}
