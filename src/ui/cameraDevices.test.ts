/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyCameraError,
  friendlyDeviceLabel,
  inferFacingFromLabel,
  nextVideoInput,
  startUiCamera,
} from './cameraDevices';

describe('classifyCameraError', () => {
  it('maps permission, busy, and missing-camera failures to recovery copy', () => {
    assert.equal(classifyCameraError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })).kind, 'denied');
    assert.equal(classifyCameraError(Object.assign(new Error('Could not start video source'), { name: 'NotReadableError' })).kind, 'busy');
    assert.equal(classifyCameraError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' })).kind, 'missing');
    assert.equal(classifyCameraError(new Error('Camera access is not available in this browser.')).kind, 'unsupported');
  });
});

describe('video input helpers', () => {
  it('infers front and rear cameras from device labels', () => {
    assert.equal(inferFacingFromLabel('FaceTime HD Camera'), 'user');
    assert.equal(inferFacingFromLabel('Back Camera'), 'environment');
    assert.equal(inferFacingFromLabel('USB Capture'), undefined);
  });

  it('falls back to a numbered label and cycles devices', () => {
    assert.equal(friendlyDeviceLabel({ deviceId: 'a', label: '' }, 0), 'Camera 1');
    assert.equal(friendlyDeviceLabel({ deviceId: 'b', label: 'iPhone Continuity Camera' }, 1), 'iPhone Continuity Camera');
    const devices = [
      { deviceId: 'cam-a', label: 'Laptop' },
      { deviceId: 'cam-b', label: 'USB' },
    ];
    assert.equal(nextVideoInput(devices, 'cam-a')?.deviceId, 'cam-b');
    assert.equal(nextVideoInput(devices, 'cam-b')?.deviceId, 'cam-a');
  });
});

describe('live scanner camera', () => {
  async function withCamera(getUserMedia: (options: MediaStreamConstraints) => Promise<unknown>, test: () => Promise<void>) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true, value: { mediaDevices: { getUserMedia } },
    });
    try {
      await test();
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  }

  it('requests 1080p with rear facing preference by default and respects explicit device selection', async () => {
    const calls: MediaStreamConstraints[] = [];
    await withCamera(async (options) => {
      calls.push(options);
      return { getVideoTracks: () => [] };
    }, async () => {
      await startUiCamera();
      await startUiCamera({ deviceId: 'usb' });
      assert.deepEqual(calls, [
        { audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: { ideal: 'environment' } } },
        { audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, deviceId: { exact: 'usb' } } },
      ]);
    });
  });

  it('stops all tracks when permission arrives after the user leaves the camera', async () => {
    const request = new AbortController();
    let stops = 0;
    const track = { stop: () => stops++ };
    await withCamera(async () => ({ getTracks: () => [track, track] }), async () => {
      const pending = startUiCamera({ signal: request.signal });
      request.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      assert.equal(stops, 2);
    });
  });

  it('does not keep requesting fallback devices after cancelling a pending request', async () => {
    const request = new AbortController();
    let attempts = 0;
    await withCamera(async () => {
      attempts++;
      throw new DOMException('Camera busy', 'NotReadableError');
    }, async () => {
      const pending = startUiCamera({ deviceId: 'usb', signal: request.signal });
      request.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      assert.equal(attempts, 1);
    });
  });
});
