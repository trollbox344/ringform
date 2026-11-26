import Meyda from 'meyda';
import type { BandId, FrameFeatures } from '../types';
import { clamp, percentile } from './stats';

export const FRAME = 2048;
export const HOP = 512;
const BANDS: Record<BandId, [number, number]> = { low: [20, 150], mid: [150, 2000], high: [6000, 16000] };

const around = new Float32Array(17);
/** Median change over ±8 bins: a drum lifts a whole stretch of the spectrum, a sung note only its sparse harmonics. */
function medianRise(cur: Float32Array, prev: Float32Array, k: number): number {
  for (let j = 0; j < 17; j++) {
    const i = Math.max(1, k - 8 + j);
    around[j] = cur[i] - prev[i];
  }
  return around.sort()[8];
}

export interface RawFeatures {
  frames: FrameFeatures[];
  rawRms: Float32Array;
  brightness: number;
  bandFlux: Record<BandId, Float32Array>;
}

/** One STFT pass: frame i is centred on sample i*HOP. */
export function extractFeatures(x: Float32Array, sr: number, progress: (p: number) => void = () => {}): RawFeatures {
  const m = Meyda as any;
  m.bufferSize = FRAME;
  m.sampleRate = sr;
  m.windowingFunction = 'hanning';
  const n = Math.floor(x.length / HOP) + 1;
  const bins = FRAME / 2;
  const range = (b: BandId) => {
    const [lo, hi] = BANDS[b];
    return [Math.round((lo * FRAME) / sr), Math.round((hi * FRAME) / sr)];
  };
  const ranges = { low: range('low'), mid: range('mid'), high: range('high') };
  const bandFlux = { low: new Float32Array(n), mid: new Float32Array(n), high: new Float32Array(n) };
  const rawRms = new Float32Array(n), cent = new Float32Array(n), flux = new Float32Array(n);
  const chroma: number[][] = [], spec: number[][] = [];
  const edge = Array.from({ length: 25 }, (_, i) => Math.round((40 * 400 ** (i / 24) * FRAME) / sr));
  let prev = new Float32Array(bins);
  const buf = new Float32Array(FRAME);

  for (let i = 0; i < n; i++) {
    const s = i * HOP - FRAME / 2;
    buf.fill(0);
    const from = Math.max(0, s), to = Math.min(x.length, s + FRAME);
    buf.set(x.subarray(from, to), from - s);
    const f = m.extract(['rms', 'spectralCentroid', 'chroma', 'amplitudeSpectrum'], buf);
    rawRms[i] = f.rms;
    cent[i] = Number.isFinite(f.spectralCentroid) ? f.spectralCentroid : 0;
    chroma.push(Array.from(f.chroma as number[], (v) => (Number.isFinite(v) ? v : 0)));
    const cur = new Float32Array(bins);
    // sqrt compression: quiet passages still register without amplifying the noise floor
    for (let k = 0; k < bins; k++) cur[k] = Math.sqrt(f.amplitudeSpectrum[k] || 0);
    if (i > 0) {
      let all = 0;
      for (let k = 0; k < bins; k++) all += Math.max(0, cur[k] - prev[k]);
      flux[i] = all;
    }
    for (const b of ['low', 'mid', 'high'] as const) {
      const [lo, hi] = ranges[b];
      let d = 0;
      for (let k = lo; k < hi; k++) d += b === 'mid' ? Math.max(0, medianRise(cur, prev, k)) : Math.max(0, cur[k] - prev[k]);
      bandFlux[b][i] = d;
    }
    spec.push(edge.slice(0, 24).map((lo, j) => {
      const hi = Math.max(lo + 1, edge[j + 1]);
      let s = 0;
      for (let k = lo; k < hi; k++) s += cur[k];
      return s / (hi - lo);
    }));
    prev = cur;
    if (i % 1000 === 0) progress(i / n);
  }

  const norm = (a: Float32Array) => {
    const lo = percentile(a, 0.05), hi = percentile(a, 0.95);
    return a.map((v) => (hi - lo > 1e-9 ? clamp((v - lo) / (hi - lo)) : 0));
  };
  const smooth = (a: Float32Array) => {
    const dt = HOP / sr, up = 1 - Math.exp(-dt / 0.03), down = 1 - Math.exp(-dt / 0.25);
    let y = a[0];
    return a.map((v) => (y += (v > y ? up : down) * (v - y)));
  };
  // flux stays unclamped above 1 so its top 2% can still be ranked (spec 6.7)
  const fluxTop = percentile(flux, 0.95) || 1, nf = flux.map((v) => v / fluxTop);
  const nr = norm(rawRms), nc = norm(cent);
  const rs = smooth(nr), cs = smooth(nc);
  const specTop = percentile(spec.map((s) => Math.max(...s)), 0.95) || 1;
  const frames = chroma.map((c, i) => ({
    rms: nr[i], centroid: nc[i], chroma: c, flux: nf[i], spec: spec[i].map((v) => clamp(v / specTop)), rmsSmooth: rs[i], centroidSmooth: cs[i],
  }));
  // Loudness-weighted spectral centroid in Hz
  const loud = rawRms.reduce((s, v) => s + v, 0) || 1;
  const brightness = (cent.reduce((s, v, i) => s + v * rawRms[i], 0) / loud) * (sr / FRAME);
  return { frames, rawRms, brightness, bandFlux };
}
