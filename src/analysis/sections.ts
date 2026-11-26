import type { FrameFeatures, Onset, Section } from '../types';
import { mean } from './stats';

/** Spec 5.7. `grid` holds bar starts. */
export function findSections(frames: FrameFeatures[], hop: number, onsets: Onset[], grid: number[], duration: number): Section[] {
  const edges = [0, ...grid.filter((t) => t > 0.5 && t < duration - 0.5), duration];
  const n = edges.length - 1;
  const energy: number[] = [];
  const vec = edges.slice(0, n).map((s, i) => {
    const e = edges[i + 1], from = Math.round(s / hop);
    const fr = frames.slice(from, Math.max(from + 1, Math.round(e / hop)));
    energy.push(mean(fr.map((f) => f.rms)));
    return [
      energy[i],
      mean(fr.map((f) => f.centroid)),
      onsets.filter((o) => o.time >= s && o.time < e).length / (e - s) / 8,
      ...Array.from({ length: 12 }, (_, c) => mean(fr.map((f) => f.chroma[c])) / 4), // 12 dims share one feature's weight
    ];
  });
  const sim = (a: number[], b: number[]) => Math.exp(-2 * Math.hypot(...a.map((v, i) => v - b[i])));
  const K = 4;
  const novelty = vec.map((_, c) => {
    if (c < K || c > n - K) return 0;
    let s = 0;
    for (let i = -K; i < K; i++) for (let j = -K; j < K; j++) s += (i < 0 === j < 0 ? 1 : -1) * sim(vec[c + i], vec[c + j]);
    return s / (4 * K * K);
  });
  const peaks = novelty.map((v, i) => ({ v, i }))
    .filter(({ v, i }) => v > 0.04 && v >= novelty[i - 1] && v >= (novelty[i + 1] ?? 0))
    .sort((a, b) => b.v - a.v || a.i - b.i);
  const cuts: number[] = [];
  for (const { i } of peaks) if (cuts.every((c) => Math.abs(c - i) >= 8)) cuts.push(i);
  // The kernel can smear by a bar; move to the biggest change next to the peak.
  const jump = (i: number) => Math.hypot(...vec[i].map((v, k) => v - vec[i - 1][k]));
  const exact = cuts.sort((a, b) => a - b).map((c) =>
    [c, c - 1, c + 1].filter((i) => i > 0 && i < n).reduce((p, q) => (jump(q) > jump(p) ? q : p)));
  const bounds = [0, ...exact, n];

  const secs = bounds.slice(0, -1).map((from, i) => ({ from, to: bounds[i + 1], energy: mean(energy.slice(from, bounds[i + 1])) }));
  const lo = Math.min(...secs.map((s) => s.energy)), spread = Math.max(...secs.map((s) => s.energy)) - lo;
  const rel = secs.map((s) => (spread > 0.15 ? (s.energy - lo) / spread : 0.5)); // flat song: everything is verse
  const rising = ({ from, to }: { from: number; to: number }) => {
    const e = energy.slice(from, to), h = e.length >> 1;
    return h > 0 && mean(e.slice(h)) > mean(e.slice(0, h)) + 0.03;
  };
  const last = secs.length - 1;
  return secs.map((s, i) => {
    let label: Section['label'] = 'verse';
    if (i === 0 && rel[i] <= 0.4) label = 'intro';
    else if (i === last && i > 0 && s.energy < secs[i - 1].energy - 0.05) label = 'outro';
    else if (rel[i] >= 0.75) label = 'drop';
    else if (i < last && rel[i + 1] >= 0.75 && rising(s)) label = 'build';
    else if (i > 0 && i < last && rel[i] <= 0.3) label = 'break';
    return { start: edges[s.from], end: edges[s.to], energy: s.energy, label };
  });
}
