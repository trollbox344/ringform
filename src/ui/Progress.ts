export class Progress {
  constructor(private box: HTMLElement, private bar: HTMLProgressElement, private label: HTMLElement) {}
  show(label: string, value: number): void {
    this.box.hidden = false;
    this.bar.value = value;
    this.label.textContent = `${label} ${Math.round(value * 100)}%`;
  }
  hide(): void { this.box.hidden = true; }
}

export function drawWave(canvas: HTMLCanvasElement, x: Float32Array): void {
  const c = canvas.getContext('2d')!, { width, height } = canvas, step = x.length / width;
  c.clearRect(0, 0, width, height);
  c.fillStyle = '#14212b';
  for (let i = 0; i < width; i++) {
    let peak = 0;
    for (let k = Math.floor(i * step); k < (i + 1) * step; k += 8) peak = Math.max(peak, Math.abs(x[k]));
    const h = Math.max(1, peak * height);
    c.fillRect(i, (height - h) / 2, 1, h);
  }
}
