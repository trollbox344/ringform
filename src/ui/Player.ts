/** Audio playback that drives render(t) on every animation frame. */
export class Player {
  private ctx = new AudioContext();
  private src?: AudioBufferSourceNode;
  private startedAt = 0;
  private offset = 0;
  private raf = 0;
  onFrame: (t: number) => void = () => {};
  onState: (playing: boolean) => void = () => {};

  constructor(private buffer: AudioBuffer) {}

  get playing(): boolean { return !!this.src; }

  get time(): number {
    if (!this.src) return this.offset;
    const t = this.offset + this.ctx.currentTime - this.startedAt - (this.ctx.outputLatency || 0);
    return Math.min(this.buffer.duration, Math.max(0, t));
  }

  async play(): Promise<void> {
    if (this.src) return;
    await this.ctx.resume();
    if (this.src) return;
    if (this.offset >= this.buffer.duration - 0.05) this.offset = 0;
    this.src = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer });
    this.src.connect(this.ctx.destination);
    this.startedAt = this.ctx.currentTime;
    this.src.start(0, this.offset);
    this.onState(true);
    const tick = () => {
      const t = this.time;
      this.onFrame(t);
      if (t >= this.buffer.duration) { this.pause(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  pause(): void {
    if (!this.src) return;
    this.offset = this.time;
    cancelAnimationFrame(this.raf);
    this.src.stop();
    this.src.disconnect();
    this.src = undefined;
    this.onState(false);
  }

  seek(t: number): void {
    const resume = this.playing;
    this.pause();
    this.offset = t;
    this.onFrame(t);
    if (resume) void this.play();
  }

  destroy(): void {
    this.pause();
    void this.ctx.close();
  }
}
