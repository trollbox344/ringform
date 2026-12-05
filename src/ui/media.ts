import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { UserError } from '../audio/decode';
import { themeFromPixels } from '../director/imageTheme';
import type { Theme } from '../types';

const MAX_W = 980, MAX_H = 950; // the largest box the layout gives an image
const MAX_FRAMES = 90; // shortcut: longer animations skip frames to stay under ~300 MB; stream-decode if that shows
// Videos: up to 15 frames a second, at most 150 frames of at most 760 px (~200 MB). Longer clips are sampled more
// sparsely. shortcut: decode on demand while rendering if smoother long clips are needed.
const VIDEO_FPS = 15, VIDEO_FRAMES = 150, VIDEO_SIDE = 760;

export interface Media { frames: { image: ImageBitmap; end: number }[]; duration: number; aspect: number; theme: Theme }

export const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(f.name);

/** Still images, animations (GIF, WebP, APNG) and video clips (MP4, WebM), which loop for the whole song. */
export async function loadMedia(file: File): Promise<Media> {
  if (isVideo(file)) return loadVideo(file);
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
    throw new UserError('이미지를 열 수 없습니다. JPG, PNG, GIF, WebP 또는 MP4 파일을 사용해 주세요.');
  }
}

async function loadVideo(file: File): Promise<Media> {
  const frames: Media['frames'] = [];
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) {
      throw new UserError('이 영상은 브라우저에서 재생할 수 없습니다. H.264 MP4(일반 MP4) 또는 WebM으로 저장한 영상을 사용해 주세요.');
    }
    const w = track.displayWidth, h = track.displayHeight, k = Math.min(1, VIDEO_SIDE / Math.max(w, h));
    const start = await track.getFirstTimestamp(), duration = (await track.computeDuration()) - start;
    if (!(duration > 0)) throw new UserError('영상에 프레임이 없습니다.');
    const fps = Math.min(VIDEO_FPS, VIDEO_FRAMES / duration), count = Math.max(1, Math.floor(duration * fps));
    const sink = new CanvasSink(track, { width: Math.round(w * k), height: Math.round(h * k), fit: 'fill' });
    const times = Array.from({ length: count }, (_, i) => start + i / fps);
    let i = 0;
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      i++;
      if (!wrapped) continue;
      frames.push({ image: await createImageBitmap(wrapped.canvas), end: Math.min(duration, i / fps) });
    }
    if (!frames.length) throw new UserError('영상에서 프레임을 읽지 못했습니다.');
    frames[frames.length - 1].end = duration;
    return { frames, duration, aspect: w / h, theme: themeFromPixels(samplePixels(frames)) };
  } catch (e) {
    frames.forEach((f) => f.image.close());
    if (e instanceof UserError) throw e;
    console.error(e);
    throw new UserError('영상을 열 수 없습니다. H.264 MP4(일반 MP4) 또는 WebM으로 저장한 영상을 사용해 주세요.');
  } finally {
    input.dispose();
  }
}

export const closeMedia = (m: Media) => m.frames.forEach((f) => f.image.close());

/** Up to 8 frames, 48×48 each, on one canvas. */
function samplePixels(frames: Media['frames']): Uint8ClampedArray {
  const n = Math.min(8, frames.length), c = new OffscreenCanvas(48 * n, 48).getContext('2d')!;
  for (let i = 0; i < n; i++) c.drawImage(frames[Math.floor((i / n) * frames.length)].image, i * 48, 0, 48, 48);
  return c.getImageData(0, 0, 48 * n, 48).data;
}
