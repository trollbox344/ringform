import { Texture } from 'pixi.js';
import { hash } from './easing';

function draw(w: number, h: number, f: (c: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  f(canvas.getContext('2d')!);
  return Texture.from(canvas);
}
function radial(size: number, stops: [number, string][], w = size, h = size): Texture {
  return draw(w, h, (c) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, size / 2);
    for (const [o, col] of stops) g.addColorStop(o, col);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
}

export function makeTextures() {
  return {
    glow: radial(128, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.45)'], [0.6, 'rgba(255,255,255,.08)'], [1, 'rgba(255,255,255,0)']]),
    circle: draw(64, 64, (c) => { c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, 7); c.fill(); }),
    square: draw(64, 64, (c) => { c.fillStyle = '#fff'; c.fillRect(8, 8, 48, 48); }),
    vignette: radial(1150, [[0, 'rgba(0,0,0,0)'], [0.55, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.85)']], 540, 960),
    noise: draw(256, 256, (c) => {
      const img = c.createImageData(256, 256);
      for (let i = 0; i < 65536; i++) {
        img.data.fill(255, i * 4, i * 4 + 3);
        img.data[i * 4 + 3] = hash(i, 1) * 255;
      }
      c.putImageData(img, 0, 0);
    }),
  };
}

export function gradientTexture(stops: string[]): Texture {
  return draw(540, 960, (c) => {
    const g = c.createLinearGradient(0, 0, 420, 960);
    stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
    c.fillStyle = g;
    c.fillRect(0, 0, 540, 960);
  });
}
