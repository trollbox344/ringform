import { AudioBufferSource, BufferTarget, canEncodeAudio, canEncodeVideo, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { SceneScript } from '../types';

const VIDEO_BITRATE = 10_000_000, AUDIO_BITRATE = 192_000;

export interface ExportJob {
  canvas: HTMLCanvasElement;
  render: (t: number) => void;
  audio: AudioBuffer;
  size: SceneScript['canvas'];
  progress: (p: number) => void;
  signal: AbortSignal;
}

export const canExportMp4 = ({ width, height }: SceneScript['canvas']): Promise<boolean> =>
  'VideoEncoder' in window ? canEncodeVideo('avc', { width, height, bitrate: VIDEO_BITRATE }) : Promise.resolve(false);

export async function exportMp4({ canvas, render, audio, size, progress, signal }: ExportJob): Promise<Blob> {
  if (!(await canEncodeAudio('aac', { bitrate: AUDIO_BITRATE }))) {
    (await import('@mediabunny/aac-encoder')).registerAacEncoder();
  }
  // shortcut: the whole file is held in memory (~75 MB per minute); switch to StreamTarget for very long songs.
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: VIDEO_BITRATE, keyFrameInterval: 2 });
  const sound = new AudioBufferSource({ codec: 'aac', bitrate: AUDIO_BITRATE });
  output.addVideoTrack(video, { frameRate: size.fps });
  output.addAudioTrack(sound);
  try {
    await output.start();
    const total = Math.ceil(audio.duration * size.fps);
    for (let i = 0; i < total; i++) {
      if (i % size.fps === 0) {
        const part = slice(audio, i / size.fps);
        if (part) await sound.add(part);
        progress(i / total);
      }
      signal.throwIfAborted();
      render(i / size.fps);
      await video.add(i / size.fps, 1 / size.fps);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });
}

/** One second of audio starting at second `t`. */
function slice(audio: AudioBuffer, t: number): AudioBuffer | null {
  const from = Math.round(t * audio.sampleRate), length = Math.min(audio.sampleRate, audio.length - from);
  if (length <= 0) return null;
  const out = new AudioBuffer({ length, numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate });
  for (let c = 0; c < audio.numberOfChannels; c++) out.copyToChannel(audio.getChannelData(c).subarray(from, from + length), c);
  return out;
}
