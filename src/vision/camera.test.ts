/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { liveCameraConstraints } from './camera';
import { DEMO_CARDS } from './demoStream';

describe('live camera constraints', () => {
  it('defaults to crisp 1080p ideal capture', () => {
    const constraints = liveCameraConstraints({ facing: 'environment' });
    assert.deepEqual(constraints.width, { ideal: 1920 });
    assert.deepEqual(constraints.height, { ideal: 1080 });
    assert.deepEqual(constraints.facingMode, { ideal: 'environment' });
  });

  it('selects a specific deviceId when provided', () => {
    const constraints = liveCameraConstraints({ deviceId: 'usb-cam-1', facing: 'user' });
    assert.deepEqual(constraints.deviceId, { exact: 'usb-cam-1' });
    assert.equal(constraints.facingMode, undefined);
  });
});

describe('demo card stream eras', () => {
  it('showcases WOTC through modern Scarlet & Violet collector numbers', () => {
    const numbers = DEMO_CARDS.map((card) => card.collectorNumber);
    assert.ok(numbers.includes('4/102'));
    assert.ok(numbers.includes('4/62'));
    assert.ok(numbers.includes('100/109'));
    assert.ok(numbers.includes('107/107'));
    assert.ok(numbers.includes('121/130'));
    assert.ok(numbers.includes('95/102'));
    assert.ok(numbers.includes('114/114'));
    assert.ok(numbers.includes('215/203'));
    assert.ok(numbers.includes('199/165'));
    assert.ok(DEMO_CARDS.length >= 9);
  });
});
