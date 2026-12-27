/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { badgeAnchor, boxToScreen, mediaContentRect } from './mediaLayout';

describe('mediaContentRect', () => {
  it('letterboxes a wide video with object-fit contain', () => {
    const rect = mediaContentRect(400, 800, 1280, 720, 'contain');
    assert.equal(rect.left, 0);
    assert.ok(rect.top > 0);
    assert.equal(rect.width, 400);
    assert.ok(Math.abs(rect.height - 400 / (1280 / 720)) < 0.001);
  });

  it('crops a wide video with object-fit cover', () => {
    const rect = mediaContentRect(400, 800, 1280, 720, 'cover');
    assert.equal(rect.top, 0);
    assert.ok(rect.left < 0);
    assert.equal(rect.height, 800);
    assert.ok(rect.width > 400);
  });

  it('maps a normalized box onto the visible content rect', () => {
    const content = mediaContentRect(1000, 500, 1000, 500, 'contain');
    const screen = boxToScreen({ x: 0.25, y: 0.1, width: 0.5, height: 0.4 }, content);
    assert.equal(screen.left, 250);
    assert.equal(screen.top, 50);
    assert.equal(screen.width, 500);
    assert.equal(screen.height, 200);
  });
});

describe('badgeAnchor', () => {
  it('pins the price badge to the top-center of the card', () => {
    const badge = badgeAnchor({ left: 200, top: 80, width: 180, height: 250 }, 1000, 700);
    assert.equal(badge.placement, 'inside');
    assert.ok(Math.abs(badge.left + badge.width / 2 - (200 + 90)) < 1);
    assert.equal(badge.top, 88);
  });
});
