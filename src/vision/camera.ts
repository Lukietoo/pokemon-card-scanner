export type CameraFacing = 'environment' | 'user';

export interface CameraSession {
  stream: MediaStream;
  facing: CameraFacing;
  deviceId?: string;
}

export interface VideoInputDevice {
  deviceId: string;
  label: string;
  groupId: string;
  kind: 'videoinput';
}

export interface LiveCameraOptions {
  deviceId?: string;
  facing?: CameraFacing;
  width?: number;
  height?: number;
}

const IDEAL_WIDTH = 1920;
const IDEAL_HEIGHT = 1080;

export function liveCameraConstraints(options: LiveCameraOptions = {}): MediaTrackConstraints {
  const video: MediaTrackConstraints = {
    width: { ideal: options.width ?? IDEAL_WIDTH },
    height: { ideal: options.height ?? IDEAL_HEIGHT },
  };
  if (options.deviceId) {
    video.deviceId = { exact: options.deviceId };
  } else if (options.facing) {
    video.facingMode = { ideal: options.facing };
  }
  return video;
}

export async function listVideoInputDevices(): Promise<VideoInputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'videoinput')
    .map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
      groupId: device.groupId,
      kind: 'videoinput' as const,
    }));
}

export async function openCameraStream(options: LiveCameraOptions = {}): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access is not available in this browser.');
  }

  const attempts: LiveCameraOptions[] = [];
  if (options.deviceId) {
    attempts.push(options);
    attempts.push({ ...options, deviceId: undefined });
  } else {
    attempts.push(options);
  }
  attempts.push({ facing: options.facing, width: 1280, height: 720 });

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: liveCameraConstraints(attempt),
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Unable to start the camera.');
}

export async function startCamera(facing: CameraFacing, options?: { deviceId?: string }): Promise<CameraSession> {
  const stream = await openCameraStream({ facing, deviceId: options?.deviceId });
  const deviceId = stream.getVideoTracks()[0]?.getSettings().deviceId ?? options?.deviceId;
  return { stream, facing, deviceId };
}

export function stopCamera(session?: CameraSession | null): void {
  session?.stream.getTracks().forEach((track) => track.stop());
}

export function oppositeFacing(facing: CameraFacing): CameraFacing {
  return facing === 'environment' ? 'user' : 'environment';
}

export function alignmentFrame(video: HTMLVideoElement): { x: number; y: number; width: number; height: number } {
  const width = video.videoWidth;
  const height = video.videoHeight;
  const frameHeight = height * 0.78;
  const frameWidth = frameHeight * (63 / 88);
  return {
    x: (width - frameWidth) / 2,
    y: (height - frameHeight) / 2,
    width: frameWidth,
    height: frameHeight,
  };
}
