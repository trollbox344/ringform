import type { ExportJob } from './webcodecs';

/** Spec 8.3: real-time recording for browsers without WebCodecs. The tab must stay visible. */
export async function exportWebm({ canvas, render, audio, size, progress, signal }: ExportJob): Promise<Blob> {
  const ctx = new AudioContext();
  try {
    await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    const src = new AudioBufferSourceNode(ctx, { buffer: audio });
    src.connect(dest);
    const stream = new MediaStream([...canvas.captureStream(size.fps).getTracks(), ...dest.stream.getTracks()]);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm', videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 192_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise<void>((ok, fail) => {
      rec.onstop = () => ok();
      rec.onerror = () => fail(new Error('MediaRecorder failed'));
    });
    render(0);
    rec.start(1000);
    const start = ctx.currentTime + 0.1;
    src.start(start);
    const tick = () => {
      const t = ctx.currentTime - start;
      if (signal.aborted || t >= audio.duration) {
        if (rec.state !== 'inactive') rec.stop();
        stream.getTracks().forEach((s) => s.stop());
        return;
      }
      render(Math.max(0, t));
      progress(t / audio.duration);
      requestAnimationFrame(tick);
    };
    tick();
    await stopped;
    signal.throwIfAborted();
    return new Blob(chunks, { type: 'video/webm' });
  } finally {
    await ctx.close();
  }
}
