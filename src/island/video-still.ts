// v1.3.3: a video shows a still picture, like a photo does. It is drawn here and not in the main process: the
// file comes from somebody else, so only the sandboxed page ever decodes it. (public/bubble.js has the same.)

const LONGEST = 480;
const PATIENCE = 10_000;

/** A small JPEG of the first moments of a video, or '' when Chromium cannot show it. */
export async function videoStill(bytes?: Uint8Array | null, type?: string): Promise<string> {
  if (!bytes?.length || !type?.startsWith('video/')) return '';
  const video = document.createElement('video');
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((done) => {
      const draw = () => {
        try {
          const scale = Math.min(1, LONGEST / Math.max(video.videoWidth, video.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          if (!canvas.width || !canvas.height) return done('');
          canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
          done(canvas.toDataURL('image/jpeg', 0.8));
        } catch { done(''); }
      };
      timer = setTimeout(draw, PATIENCE);
      video.addEventListener('error', () => done(''), { once: true });
      video.addEventListener('loadeddata', () => {
        video.addEventListener('seeked', draw, { once: true });
        // not the very first frame: it is often black
        video.currentTime = Number.isFinite(video.duration) ? Math.min(0.5, video.duration / 2) : 0;
      }, { once: true });
      video.muted = true;
      video.preload = 'auto';
      video.src = url;
    });
  } finally {
    clearTimeout(timer);
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
