import type { BandId, Onset } from '../types';
import { clamp } from './stats';

const MIN_BPM = 70, MAX_BPM = 180;
const HARMONICS = [1, 2, 4]; // beat, 8th, 16th

/** How tightly onsets line up with a pulse of `rate` per minute: 0 = random, 1 = exactly on it. */
function coherence(on: Onset[], rate: number) {
  const w = (2 * Math.PI * rate) / 60;
  let c = 0, s = 0, sum = 0, sq = 0;
  for (const o of on) {
    c += o.strength * Math.cos(w * o.time);
    s += o.strength * Math.sin(w * o.time);
    sum += o.strength;
    sq += o.strength ** 2;
  }
  const r = Math.hypot(c, s);
  return { value: r / sum, z: r / Math.sqrt(sq), phase: Math.atan2(s, c) / w };
}

/**
 * Finds a constant tempo straight from the onsets. Beat trackers can hop between half and 2/3 tempo on syncopated
 * electronic music and report "no pulse"; a produced track's grid is nevertheless exact for its whole length.
 * Returns null when no single grid fits the whole song (live playing, tempo changes, no beat).
 */
export function constantTempo(bands: Record<BandId, Onset[]>, duration: number): { bpm: number; beats: number[] } | null {
  const on = [...bands.low, ...bands.mid, ...bands.high];
  if (on.length < 16) return null;
  const score = (bpm: number) => HARMONICS.reduce((s, h) => s + coherence(on, bpm * h).value, 0);
  const search = (from: number, to: number, step: number) => {
    let best = from, top = -1;
    for (let b = from; b <= to; b += step) { const v = score(b); if (v > top) { top = v; best = b; } }
    return best;
  };
  let bpm = search(MIN_BPM, MAX_BPM, clamp(1.5 / duration, 0.002, 0.05) * 2);
  bpm = search(bpm - 0.06, bpm + 0.06, 0.002);
  // Straight 8ths make the doubled tempo score high. Snares fall every second beat, so a snare pulse that is already
  // in phase at a quarter of the rate means the real beat is half as fast. Without clear snares compare the pulses.
  if (bpm / 2 >= MIN_BPM) {
    const every2 = bands.mid.length ? coherence(bands.mid, bpm / 2).value : 0;
    const every4 = bands.mid.length ? coherence(bands.mid, bpm / 4).value : 0;
    const half = every2 >= 0.3 || every4 >= 0.3
      ? every4 >= 0.3 && every4 >= 0.5 * every2
      : coherence(on, bpm / 2).value >= 0.5 * coherence(on, bpm).value;
    if (half) bpm /= 2;
  }

  const { h, fit } = HARMONICS.map((x) => ({ h: x, fit: coherence(on, bpm * x) })).reduce((p, q) => (q.fit.z > p.fit.z ? q : p));
  if (fit.z < 8 || fit.value < 0.35) return null;
  // Passages without a pulse (a sung intro) are fine; passages with a clear pulse of their own off this grid mean the
  // tempo changes, and the tracker follows that better.
  const w = (2 * Math.PI * bpm * h) / 60;
  let windows = 0, good = 0, against = 0;
  for (let s = 0; s < duration; s += 20) {
    const part = on.filter((o) => o.time >= s && o.time < s + 20);
    if (part.length < 12) continue;
    windows++;
    const sum = part.reduce((x, o) => x + o.strength, 0);
    const fitted = part.reduce((x, o) => x + o.strength * Math.cos(w * (o.time - fit.phase)), 0) / sum;
    if (fitted > 0.25) { good++; continue; }
    for (let r = MIN_BPM * 2; r <= MAX_BPM * 4; r += 0.5) {
      const own = coherence(part, r);
      if (own.z > 5 && own.value > 0.5) { against++; break; }
    }
  }
  if (good < windows * 0.3 || against > windows * 0.15) return null;

  // Which 16th (or 8th) is the beat: the one carrying the most energy, kicks counting double.
  const P = 60 / bpm;
  const onBeat = (off: number) => (['low', 'mid', 'high'] as const).reduce((total, b) => total + bands[b].reduce((a, o) => {
    const d = (((o.time - off) % P) + P) % P;
    return a + (Math.min(d, P - d) < 0.03 ? o.strength * (b === 'low' ? 2 : 1) : 0);
  }, 0), 0);
  const offsets = Array.from({ length: h }, (_, k) => fit.phase + (k * P) / h);
  const off = offsets.reduce((p, q) => (onBeat(q) > onBeat(p) * 1.02 ? q : p));
  const first = off - Math.floor((off + 0.03) / P) * P; // first beat at or just before 0
  return { bpm, beats: Array.from({ length: Math.floor((duration - first) / P) + 1 }, (_, i) => first + i * P) };
}
