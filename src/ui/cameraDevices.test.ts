/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyCameraError,
  friendlyDeviceLabel,
  inferFacingFromLabel,
  nextVideoInput,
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
