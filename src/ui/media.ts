import { UserError } from '../audio/decode';
import { themeFromPixels } from '../director/imageTheme';
import type { Theme } from '../types';

const MAX_W = 980, MAX_H = 950; // the largest box the layout gives an image
const MAX_FRAMES = 90; // shortcut: longer animations skip frames to stay under ~300 MB; stream-decode if that shows

export interface Media { frames: { image: ImageBitmap; end: number }[]; duration: number; aspect: number; theme: Theme }

/** Still images and animations (GIF, WebP, APNG). */
export async function loadMedia(file: File): Promise<Media> {
  const frames: Media['frames'] = [];
  let t = 0, aspect = 0;
  const add = async (src: ImageBitmapSource, w: number, h: number, seconds: number) => {
    aspect ||= w / h;
    const k = Math.min(1, Math.max(MAX_W / w, MAX_H / h), 2048 / Math.max(w, h)); // enough to fill the box after cropping
    const image = await createImageBitmap(src, {
      resizeWidth: Math.max(1, Math.round(w * k)), resizeHeight: Math.max(1, Math.round(h * k)), resizeQuality: 'high',
    });
    frames.push({ image, end: (t += seconds) });
  };
  try {
    if ('ImageDecoder' in window && (await ImageDecoder.isTypeSupported(file.type))) {
      const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
      try {
        await decoder.tracks.ready;
        await decoder.completed;
        const n = decoder.tracks.selectedTrack?.frameCount ?? 1, step = Math.ceil(n / MAX_FRAMES);
        for (let i = 0; i < n; i++) {
          const { image } = await decoder.decode({ frameIndex: i });
          const seconds = (image.duration || 100_000) / 1e6; // browsers show 0-delay frames for 100 ms
          if (i % step === 0) await add(image, image.displayWidth, image.displayHeight, seconds);
          else frames[frames.length - 1].end = t += seconds;
          image.close();
        }
      } finally {
        decoder.close();
      }
    } else {
      const image = await createImageBitmap(file);
      await add(image, image.width, image.height, 1);
      image.close();
    }
    return { frames, duration: t, aspect, theme: themeFromPixels(samplePixels(frames)) };
  } catch (e) {
    console.error(e);
    frames.forEach((f) => f.image.close());
    throw new UserError('이미지를 열 수 없습니다. JPG, PNG, GIF, WebP 파일을 사용해 주세요.');
  }
}

export const closeMedia = (m: Media) => m.frames.forEach((f) => f.image.close());

/** Up to 8 frames, 48×48 each, on one canvas. */
function samplePixels(frames: Media['frames']): Uint8ClampedArray {
  const n = Math.min(8, frames.length), c = new OffscreenCanvas(48 * n, 48).getContext('2d')!;
  for (let i = 0; i < n; i++) c.drawImage(frames[Math.floor((i / n) * frames.length)].image, i * 48, 0, 48, 48);
  return c.getImageData(0, 0, 48 * n, 48).data;
}
