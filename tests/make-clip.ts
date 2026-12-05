// Dev-only: encodes a short H.264 MP4 of moving shapes, to test video media without shipping sample files.
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';

export async function makeClip(width: number, height: number, seconds: number, fps = 30): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height), c = canvas.getContext('2d')!;
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate: 2_000_000 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps, g = c.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, `hsl(${(t * 40) % 360} 80% 70%)`);
    g.addColorStop(1, `hsl(${(t * 40 + 120) % 360} 70% 45%)`);
    c.fillStyle = g;
    c.fillRect(0, 0, width, height);
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(width * (0.5 + 0.35 * Math.sin(t * 2)), height * 0.5, Math.min(width, height) * 0.15, 0, 7);
    c.fill();
    c.fillStyle = '#000';
    c.font = `${Math.round(height / 8)}px monospace`;
    c.fillText(`${t.toFixed(1)}s`, width * 0.05, height * 0.2); // shows which frame is on screen
    await source.add(t, 1 / fps);
  }
  await output.finalize();
  return new Blob([output.target.buffer!], { type: 'video/mp4' });
}
