// Decode a frame in a detached player so a failed replacement cannot disturb
// the user's existing source, playback position, tracking or camera stream.
export async function validateVideoUpload(url: string, signal: AbortSignal): Promise<void> {
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise<void>((resolve, reject) => {
      let timer: number;
      const cleanup = () => {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', fail);
        video.removeEventListener('loadeddata', ready);
        video.removeEventListener('error', fail);
      };
      const fail = () => {
        cleanup();
        reject(new Error('No decodable video frame'));
      };
      const ready = () => {
        if (video.videoWidth <= 0 || video.videoHeight <= 0) return fail();
        cleanup();
        resolve();
      };
      if (signal.aborted) return fail();
      timer = window.setTimeout(fail, 12000);
      signal.addEventListener('abort', fail, { once: true });
      video.addEventListener('loadeddata', ready, { once: true });
      video.addEventListener('error', fail, { once: true });
      video.src = url;
      video.load();
    });
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
