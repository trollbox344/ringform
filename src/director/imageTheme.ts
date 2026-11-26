import { clamp } from '../analysis/stats';
import type { Theme } from '../types';
import { toHsl } from './palette';

const BINS = 36;
const apart = (a: number, b: number) => ((b - a + 540) % 360) - 180; // signed shortest turn from a to b

/** The image's two leading hues. Lightness is ignored: choosePalette always builds a bright scheme. */
export function themeFromPixels(rgba: Uint8ClampedArray): Theme {
  const weight = new Float64Array(BINS), within = new Float64Array(BINS);
  let total = 0, satSum = 0, pixels = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, l] = toHsl((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    const chroma = s * (1 - Math.abs(2 * l - 1)); // near-black and near-white carry no visible hue
    const bin = Math.floor(h / 10) % BINS;
    weight[bin] += chroma;
    within[bin] += chroma * (h % 10);
    total += chroma;
    satSum += chroma * s;
    pixels++;
  }
  // Greyscale: keep the default blue, almost colourless.
  if (!pixels || total / pixels < 0.03) return { from: 195, to: 220, sat: 0.1 };

  const smooth = weight.map((v, i) => v + 0.6 * (weight[(i + 1) % BINS] + weight[(i + BINS - 1) % BINS]));
  const peak = (ok: (bin: number) => boolean) => smooth.reduce((best, v, i) => (ok(i) && (best < 0 || v > smooth[best]) ? i : best), -1);
  const first = peak(() => true);
  const second = peak((i) => Math.abs(apart(first * 10, i * 10)) >= 40);
  const centre = (bin: number) => {
    let n = 0, d = 0;
    for (let k = -1; k <= 1; k++) { const j = (bin + k + BINS) % BINS; n += k * 10 * weight[j] + within[j]; d += weight[j]; }
    return bin * 10 + n / (d || 1);
  };
  const from = centre(first), sat = clamp(satSum / total, 0.3, 0.85);
  if (smooth[second] < 0.12 * smooth[first]) return { from: from - 14, to: from + 14, sat };
  const turn = apart(from, centre(second));
  // Blending far-apart hues would pass through colours the image does not have.
  return { from, to: from + turn, sat, jump: Math.abs(turn) > 75 };
}
