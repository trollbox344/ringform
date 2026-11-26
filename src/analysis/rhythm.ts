import type { Onset } from '../types';
import { mean, percentile, upperBound } from './stats';

/** Sum of onset strengths within ±tol of t. */
function strengthAt(on: Onset[], t: number, tol = 0.06): number {
  let s = 0;
  for (let i = upperBound(on, t - tol, (o) => o.time); i < on.length && on[i].time <= t + tol; i++) s += on[i].strength;
  return s;
}

/** Spec 5.2: bring the tempo into 70–180. */
export function fixOctave(bpm: number, ticks: number[], on: Onset[]): { bpm: number; ticks: number[] } {
  while (bpm > 0 && bpm < 70) {
    const src = ticks;
    ticks = src.flatMap((t, i) => (i + 1 < src.length ? [t, (t + src[i + 1]) / 2] : [t]));
    bpm *= 2;
  }
  while (bpm > 180) {
    const src = ticks;
    const score = (p: number) => src.reduce((s, t, i) => s + (i % 2 === p ? strengthAt(on, t) : 0), 0);
    const p = score(1) > score(0) * 1.05 ? 1 : 0;
    ticks = src.filter((_, i) => i % 2 === p);
    bpm /= 2;
  }
  return { bpm, ticks };
}

/** Local linear fit over ±8 beats: removes jitter, follows tempo drift. */
function fitLocal(ticks: number[]): number[] {
  const n = ticks.length, W = 8;
  return ticks.map((_, i) => {
    const a = Math.max(0, i - W), b = Math.min(n - 1, i + W);
    const idx = Array.from({ length: b - a + 1 }, (_, k) => a + k);
    const mi = mean(idx), mt = mean(idx.map((k) => ticks[k]));
    let num = 0, den = 0;
    for (const k of idx) { num += (k - mi) * (ticks[k] - mt); den += (k - mi) ** 2; }
    return mt + (num / den) * (i - mi);
  });
}

/**
 * In passages without drums the tracker wanders. Keep runs of ≥ 8 steady intervals, fill the gaps between
 * them evenly, and drop the ends (regularizeBeats extrapolates those). A song that is mostly unsteady is kept as is.
 */
export function bridgeIrregular(ticks: number[]): number[] {
  const gaps = ticks.slice(1).map((t, i) => t - ticks[i]);
  const ref = gaps.map((_, i) => percentile(gaps.slice(Math.max(0, i - 12), i + 13), 0.5));
  const typical = percentile(gaps, 0.5);
  const steady = gaps.map((g, i) => Math.abs(g / ref[i] - 1) < 0.05 && Math.abs(g / typical - 1) < 0.15);
  const runs: number[][] = [];
  for (let i = 0, from = 0; i <= gaps.length; i++) {
    if (i < gaps.length && steady[i]) continue;
    if (i - from >= 8) runs.push(ticks.slice(from, i + 1));
    from = i + 1;
  }
  if (runs.reduce((s, r) => s + r.length, 0) < ticks.length * 0.5) return ticks;
  const out = [...runs[0]];
  for (const r of runs.slice(1)) {
    const last = out[out.length - 1], n = Math.max(1, Math.round((r[0] - last) / typical));
    for (let k = 1; k < n; k++) out.push(last + ((r[0] - last) * k) / n);
    out.push(...r);
  }
  return out;
}

/** Smooth the tracker's beats, align them to real onsets, and extend them over [0, duration]. */
export function regularizeBeats(ticks: number[], on: Onset[], duration: number): number[] {
  const n = ticks.length;
  const nearest = (b: number) => {
    const j = upperBound(on, b, (o) => o.time);
    return on.slice(Math.max(0, j - 1), j + 1).map((o) => o.time - b).sort((p, q) => Math.abs(p) - Math.abs(q))[0] ?? Infinity;
  };
  let beats = fitLocal(ticks);
  const diffs = beats.map(nearest).filter((d) => Math.abs(d) < 0.07).sort((p, q) => p - q);
  if (diffs.length >= n * 0.2) {
    const offset = diffs[diffs.length >> 1];
    beats = beats.map((b) => b + offset);
    // The tracker is quantised to 11.6 ms; refit on the refined onset times.
    beats = fitLocal(beats.map((b) => { const d = nearest(b); return Math.abs(d) < 0.025 ? b + d : b; }));
  }
  const k = Math.min(32, n - 1), first = (beats[k] - beats[0]) / k, last = (beats[n - 1] - beats[n - 1 - k]) / k;
  while (beats[0] - first > -0.03) beats.unshift(beats[0] - first);
  while (beats[beats.length - 1] + last <= duration) beats.push(beats[beats.length - 1] + last);
  return beats;
}

/** Spec 5.2: the phase whose beats carry the most low-band onset strength is the downbeat. */
export function findDownbeats(beats: number[], low: Onset[]): { beatsPerBar: number; downbeats: number[] } {
  const s = beats.map((b) => strengthAt(low, b));
  const best = (bar: number) => {
    let phase = 0, top = -1, all = 0;
    for (let p = 0; p < bar; p++) {
      const m = mean(s.filter((_, i) => i % bar === p));
      all += m / bar;
      if (top < 0 || m > top * 1.1) { top = m; phase = p; } // near ties keep the earlier phase
    }
    return { phase, score: top - all };
  };
  const b4 = best(4), b3 = best(3);
  const triple = b3.score > b4.score * 1.1 && b3.score > 0.1;
  const beatsPerBar = triple ? 3 : 4, phase = (triple ? b3 : b4).phase;
  return { beatsPerBar, downbeats: beats.filter((_, i) => i % beatsPerBar === phase) };
}
