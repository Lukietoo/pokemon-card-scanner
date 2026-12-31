import { liveCameraConstraints, type CameraFacing } from '../vision/camera';

export type CameraIssueKind = 'denied' | 'busy' | 'missing' | 'unsupported' | 'unknown';

export interface CameraIssue {
  kind: CameraIssueKind;
  title: string;
  detail: string;
}

export interface VideoInputDevice {
  deviceId: string;
  label: string;
  facing?: CameraFacing;
}

export interface UiCameraSession {
  stream: MediaStream;
  facing: CameraFacing;
  deviceId?: string;
}

const ISSUE_COPY: Record<CameraIssueKind, Omit<CameraIssue, 'kind'>> = {
  denied: {
    title: 'Camera permission needed',
    detail: 'Allow camera access in the browser, then tap Retry to start Live Camera.',
  },
  busy: {
    title: 'Camera is busy',
    detail: 'Another app is using this camera. Close it, then tap Retry or pick a different camera.',
  },
  missing: {
    title: 'No camera found',
    detail: 'Plug in a webcam or Continuity Camera, or switch to Upload or Demo.',
  },
  unsupported: {
    title: 'Camera unavailable',
    detail: 'This browser cannot open a live camera. Try Upload or Demo instead.',
  },
  unknown: {
    title: 'Could not start the camera',
    detail: 'Live Camera did not connect. Retry, or switch to Upload or Demo.',
  },
};

export function classifyCameraError(error: unknown): CameraIssue {
  const name = errorName(error);
  const message = errorMessage(error).toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    message.includes('permission') ||
    message.includes('denied')
  ) {
    return { kind: 'denied', ...ISSUE_COPY.denied };
  }

  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError' ||
    message.includes('busy') ||
    message.includes('in use') ||
    message.includes('could not start')
  ) {
    return { kind: 'busy', ...ISSUE_COPY.busy };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError' ||
    message.includes('not found') ||
    message.includes('no camera') ||
    message.includes('requested device')
  ) {
    return { kind: 'missing', ...ISSUE_COPY.missing };
  }

  if (
    name === 'NotSupportedError' ||
    message.includes('not available in this browser') ||
    message.includes('getusermedia')
  ) {
    return { kind: 'unsupported', ...ISSUE_COPY.unsupported };
  }

  return { kind: 'unknown', ...ISSUE_COPY.unknown };
}

export function inferFacingFromLabel(label: string): CameraFacing | undefined {
  const normalized = label.toLowerCase();
  if (/(front|user|facetime|face\s*time|selfie)/.test(normalized)) return 'user';
  if (/(back|rear|environment|world|truedepth)/.test(normalized)) return 'environment';
  return undefined;
}

export function friendlyDeviceLabel(device: VideoInputDevice, index: number): string {
  const label = device.label.trim();
  if (label) return label;
  if (device.facing === 'user') return 'Front camera';
  if (device.facing === 'environment') return 'Rear camera';
  return `Camera ${index + 1}`;
}

export async function listVideoInputs(): Promise<VideoInputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'videoinput' && device.deviceId)
    .map((device) => ({
      deviceId: device.deviceId,
      label: device.label ?? '',
      facing: inferFacingFromLabel(device.label ?? ''),
    }));
}

export function nextVideoInput(
  devices: VideoInputDevice[],
  currentId?: string,
): VideoInputDevice | undefined {
  if (!devices.length) return undefined;
  const index = devices.findIndex((device) => device.deviceId === currentId);
  return devices[(index + 1) % devices.length];
}

export async function startUiCamera(options: {
  deviceId?: string;
  facing?: CameraFacing;
  signal?: AbortSignal;
} = {}): Promise<UiCameraSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access is not available in this browser.');
  }

  const facing = options.facing ?? 'environment';
  const attempts: MediaStreamConstraints[] = [];

  if (options.deviceId) {
    attempts.push({
      audio: false,
      video: liveCameraConstraints(options),
    });
    attempts.push({
      audio: false,
      video: {
        deviceId: { ideal: options.deviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
  }

  attempts.push({ audio: false, video: liveCameraConstraints({ facing }) });
  attempts.push({ audio: false, video: liveCameraConstraints({ facing, width: 1280, height: 720 }) });
  attempts.push({ audio: false, video: true });

  let lastError: unknown;
  for (const constraints of attempts) {
    options.signal?.throwIfAborted();
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      // getUserMedia cannot dismiss an open browser prompt. Release a late grant.
      if (options.signal?.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        options.signal.throwIfAborted();
      }
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings() ?? {};
      return {
        stream,
        facing: inferFacingFromLabel(track?.label ?? '') ?? facing,
        deviceId: settings.deviceId ?? options.deviceId,
      };
    } catch (error) {
      options.signal?.throwIfAborted();
      lastError = error;
      const kind = classifyCameraError(error).kind;
      if (kind === 'denied' || kind === 'unsupported') throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Unable to start the camera.');
}

export function stopUiCamera(session?: UiCameraSession | null): void {
  session?.stream.getTracks().forEach((track) => track.stop());
}

function errorName(error: unknown): string {
  if (error instanceof DOMException || error instanceof Error) return error.name;
  return '';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : '';
}
