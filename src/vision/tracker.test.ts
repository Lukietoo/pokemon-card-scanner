/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { iou } from './detectCards';
import { clampNormalizedBBox, createCardTracker, smoothBBox } from './tracker';

describe('IoU matching', () => {
  it('scores overlapping boxes and ignores distant boxes', () => {
    const a = { x: 0.1, y: 0.1, width: 0.2, height: 0.3 };
    const b = { x: 0.12, y: 0.11, width: 0.2, height: 0.3 };
    const c = { x: 0.7, y: 0.7, width: 0.2, height: 0.2 };
    assert.ok(iou(a, b) > 0.6);
    assert.equal(iou(a, c), 0);
  });
});

describe('CardTracker', () => {
  it('keeps a stable trackId across nearby frames', () => {
    const tracker = createCardTracker({ graceFrames: 4 });
    const first = tracker.update([{ bbox: { x: 0.2, y: 0.2, width: 0.18, height: 0.26 } }]);
    const second = tracker.update([{ bbox: { x: 0.21, y: 0.205, width: 0.18, height: 0.26 } }]);
    assert.equal(first[0].trackId, second[0].trackId);
    assert.equal(second.length, 1);
  });

  it('tracks multiple cards independently', () => {
    const tracker = createCardTracker();
    const tracks = tracker.update([
      { bbox: { x: 0.05, y: 0.08, width: 0.2, height: 0.28 } },
      { bbox: { x: 0.4, y: 0.08, width: 0.2, height: 0.28 } },
      { bbox: { x: 0.72, y: 0.08, width: 0.2, height: 0.28 } },
    ]);
    assert.equal(tracks.length, 3);
    assert.equal(new Set(tracks.map((track) => track.trackId)).size, 3);
  });

  it('holds a track through brief misses, then drops it after grace frames', () => {
    const tracker = createCardTracker({ graceFrames: 3 });
    tracker.update([{ bbox: { x: 0.3, y: 0.3, width: 0.2, height: 0.28 } }]);
    assert.equal(tracker.update([]).length, 1);
    tracker.update([]);
    tracker.update([]);
    assert.equal(tracker.update([]).length, 0);
  });

  it('smooths jitter and applies a deadband', () => {
    const previous = { x: 0.2, y: 0.2, width: 0.2, height: 0.3 };
    const tiny = { x: 0.201, y: 0.2005, width: 0.2, height: 0.3 };
    const moved = { x: 0.28, y: 0.24, width: 0.2, height: 0.3 };
    assert.deepEqual(smoothBBox(previous, tiny, 0.4, 0.004), previous);
    const smoothed = smoothBBox(previous, moved, 0.5, 0.004);
    assert.ok(smoothed.x > previous.x && smoothed.x < moved.x);
    assert.ok(smoothed.y > previous.y && smoothed.y < moved.y);
  });

  it('keeps a stable collector number when a later OCR read is weaker', () => {
    const tracker = createCardTracker();
    tracker.update([{ bbox: { x: 0.2, y: 0.2, width: 0.18, height: 0.26 } }]);
    const trackId = tracker.snapshot()[0].trackId;
    tracker.applyOcr(trackId, {
      rawText: 'Charizard 4/102',
      name: 'Charizard',
      collectorNumber: '4/102',
      confidence: 88,
      numberConfidence: 90,
    });
    tracker.applyOcr(trackId, {
      rawText: 'Raticate',
      name: 'Raticate',
      confidence: 60,
      numberConfidence: 20,
    });
    assert.equal(tracker.snapshot()[0].ocrResult?.collectorNumber, '4/102');
    assert.equal(tracker.snapshot()[0].ocrResult?.name, 'Charizard');

    tracker.applyOcr(trackId, {
      rawText: 'Pikachu 58/102',
      name: 'Pikachu',
      collectorNumber: '58/102',
      confidence: 84,
      numberConfidence: 86,
    });
    assert.equal(tracker.snapshot()[0].ocrResult?.collectorNumber, '58/102');
    assert.equal(tracker.snapshot()[0].ocrResult?.name, 'Pikachu');
  });

  it('clamps boxes to normalized 0..1 bounds', () => {
    const clamped = clampNormalizedBBox({ x: -0.2, y: 0.9, width: 0.4, height: 0.4 });
    assert.equal(clamped.x, 0);
    assert.ok(clamped.y + clamped.height <= 1);
    assert.ok(clamped.x >= 0 && clamped.x <= 1);
    assert.ok(clamped.width >= 0 && clamped.width <= 1);

    const tracker = createCardTracker();
    const [track] = tracker.update([{ bbox: { x: 1.2, y: -0.1, width: 0.3, height: 0.2 } }]);
    assert.ok(track.bbox.x >= 0 && track.bbox.x <= 1);
    assert.ok(track.bbox.y >= 0 && track.bbox.y <= 1);
    assert.ok(track.bbox.x + track.bbox.width <= 1.0001);
    assert.ok(track.bbox.y + track.bbox.height <= 1.0001);
  });
});
