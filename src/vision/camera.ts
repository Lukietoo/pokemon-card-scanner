export type CameraFacing = 'environment' | 'user';

export interface CameraSession {
  stream: MediaStream;
  facing: CameraFacing;
}

export async function startCamera(facing: CameraFacing): Promise<CameraSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access is not available in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: facing },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  });

  return { stream, facing };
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
