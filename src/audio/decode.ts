export const SAMPLE_RATE = 44100;

/** Message is shown to the user as is. */
export class UserError extends Error {}

export interface Decoded { original: AudioBuffer; mono: Float32Array<ArrayBuffer>; mono22: Float32Array<ArrayBuffer> }

export async function decode(file: File): Promise<Decoded> {
  let original: AudioBuffer;
  try {
    original = await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new UserError('파일을 열 수 없습니다. DRM이 걸려 있거나 지원하지 않는 형식일 수 있습니다.');
  }
  if (original.duration < 5) throw new UserError('곡이 너무 짧습니다 (5초 이상 필요).');
  const mono = new Float32Array(original.length);
  for (let c = 0; c < original.numberOfChannels; c++) {
    const d = original.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / original.numberOfChannels;
  }
  let peak = 0;
  for (const v of mono) peak = Math.max(peak, Math.abs(v));
  if (peak < 1e-3) throw new UserError('소리가 없는 파일입니다.');
  for (let i = 0; i < mono.length; i++) mono[i] *= 0.95 / peak;

  const ctx = new OfflineAudioContext(1, Math.ceil(original.duration * 22050), 22050);
  const buffer = new AudioBuffer({ length: mono.length, numberOfChannels: 1, sampleRate: SAMPLE_RATE });
  buffer.copyToChannel(mono, 0);
  const src = new AudioBufferSourceNode(ctx, { buffer });
  src.connect(ctx.destination);
  src.start();
  return { original, mono, mono22: (await ctx.startRendering()).getChannelData(0) as Float32Array<ArrayBuffer> };
}
