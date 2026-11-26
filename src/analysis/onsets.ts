import type { Onset } from '../types';
import { clamp, percentile, upperBound } from './stats';

/** Spec 5.3: adaptive threshold + peak picking on one band's spectral flux. Pass the waveform to refine timing. */
export function pickOnsets(flux: Float32Array, hop: number, bpm: number, x?: Float32Array, sr = 44100, minStrength = 0.15, win = 4): Onset[] {
  const half = Math.round(0.25 / hop);
  const delta = Math.max(0.03 * percentile(flux, 0.99), 0.2);
  const levels = localLevel(flux, hop);
  const gap = (60 / bpm / 4) * 0.5;
  const peaks: Onset[] = [];
  for (let i = 0; i < flux.length - 1; i++) {
    const v = flux[i];
    if (v < Math.max(delta, 0.15 * levels[i]) || v < flux[i + 1] || (i > 0 && v <= flux[i - 1])) continue;
    const threshold = percentile(flux.subarray(Math.max(0, i - half), i + half + 1), 0.5) * 1.5 + Math.max(delta, 0.1 * levels[i]);
    if (v > threshold) peaks.push({ time: i * hop, strength: v / levels[i] });
  }
  const out: Onset[] = [];
  for (const p of peaks) {
    if (x) p.time = refine(x, sr, p.time, win);
    const last = out[out.length - 1];
    if (last && p.time - last.time < gap) {
      if (p.strength > last.strength) out[out.length - 1] = p;
    } else out.push(p);
  }
  const top = percentile(out.map((o) => o.strength), 0.95) || 1;
  return out.map((o) => ({ time: o.time, strength: clamp(o.strength / top) })).filter((o) => o.strength >= minStrength);
}

/**
 * Typical peak height around each frame (±4 s), so a quiet verse is judged by its own level rather than by the loudest
 * chorus. Never below 15% of the song's level: near-silence must not turn into hits.
 */
function localLevel(flux: Float32Array, hop: number): Float32Array {
  const step = Math.round(1 / hop), half = Math.round(4 / hop), floor = 0.15 * percentile(flux, 0.99) || 1;
  const at: number[] = [];
  for (let i = 0; i < flux.length + step; i += step) {
    at.push(Math.max(floor, percentile(flux.subarray(Math.max(0, i - half), i + half), 0.99)));
  }
  return flux.map((_, i) => {
    const j = Math.floor(i / step), k = i / step - j;
    return at[j] + (at[j + 1] - at[j]) * k;
  });
}

/** A kick's click leaks into mid and a snare's body into low: of two simultaneous onsets drop the clearly weaker. */
export function dropLeakage(on: Onset[], other: Onset[]): Onset[] {
  return on.filter((o) => {
    for (let i = upperBound(other, o.time - 0.03, (x) => x.time); i < other.length && other[i].time <= o.time + 0.03; i++) {
      if (o.strength < 0.7 * other[i].strength) return false;
    }
    return true;
  });
}

/** Below ~200 Hz only, so that voices and hats cannot pull a kick's timing. */
export function lowpass(x: Float32Array, sr: number): Float32Array {
  const k = 1 - Math.exp((-2 * Math.PI * 200) / sr);
  let a = 0, b = 0;
  return x.map((v) => { a += k * (v - a); b += k * (a - b); return b; });
}

/** Frame resolution is 11.6 ms; move to the steepest energy rise within ±30 ms. */
export function refine(x: Float32Array, sr: number, t: number, win = 4): number {
  const block = 64;
  const c = Math.round((t * sr) / block), r = Math.round((0.03 * sr) / block);
  const energy = (b: number) => {
    let e = 0;
    for (let i = Math.max(0, b * block); i < Math.min(x.length, (b + win) * block); i++) e += x[i] * x[i];
    return e;
  };
  let best = -1, rise = 0, before = 0;
  for (let b = Math.max(0, c - r); b <= c + r; b++) {
    const prev = energy(b - win), d = energy(b) - prev;
    if (d > rise) { rise = d; best = b; before = prev; }
  }
  return best >= 0 && rise > before ? (best * block) / sr : t;
}
