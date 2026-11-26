import { clamp, mean } from '../analysis/stats';
import type { AnalysisResult, Guide, Note, Onset, PitchClass, RingHit, RingRole, RingSpec } from '../types';
import { euclidSteps, fitEuclid } from './euclid';
import { angleAt, barPosition } from './grid';

const SHORT_SIDE = 1080;

type Src = { time: number; strength: number; midi?: number; duration?: number };
const fromOnsets = (o: Onset[]): Src[] => o;
const fromNotes = (n: Note[]): Src[] => n.map((x) => ({ time: x.start, strength: x.velocity, midi: x.midi, duration: x.end - x.start }));

/** Spec 6.3: the resolution with the smallest mean error; a finer grid must be clearly better to win. */
export function chooseResolution(barPos: number[], candidates: number[]): number {
  const err = candidates.map((r) => mean(barPos.map((p) => Math.abs(p * r - Math.round(p * r)) / r)));
  const limit = Math.min(...err) * 1.05 + 0.002; // 0.002 bar ≈ 4 ms: below detection accuracy
  return candidates[err.findIndex((e) => e <= limit)];
}

export function stepOf(barPos: number, resolution: number, bars: number): number {
  const steps = resolution * bars;
  return ((Math.round(barPos * resolution) % steps) + steps) % steps;
}

export function chooseBars(hitsPerBar: number): 1 | 2 | 4 {
  for (const b of [1, 2, 4] as const) if (hitsPerBar * b >= 4 && hitsPerBar * b <= 16) return b;
  return hitsPerBar > 4 ? 1 : 4;
}

export function buildRings(a: AnalysisResult): RingSpec[] {
  const lastBar = barPosition(a.downbeats, a.duration);
  const bars = Math.max(1, Math.round(lastBar - barPosition(a.downbeats, 0)));
  const bass = a.notes.filter((n) => n.midi < 48), melody = a.notes.filter((n) => n.midi >= 48);
  // inner → outer
  const all: { role: RingRole; src: Src[]; min: number }[] = [
    { role: 'bass', src: fromNotes(bass), min: bars },
    { role: 'kick', src: fromOnsets(a.bands.low), min: bars },
    { role: 'snare', src: fromOnsets(a.bands.mid), min: bars * 0.5 },
    { role: 'hat', src: fromOnsets(a.bands.high), min: bars * 2 },
    { role: 'melody', src: fromNotes(melody), min: bars },
  ];
  const notesOnly = a.freeTime; // spec 12: melody-centred when there is no pulse
  let chosen = all.filter((r) => r.src.length >= r.min && !(notesOnly && (r.role === 'snare' || r.role === 'hat')));
  if (chosen.length < 2) chosen = all.filter((r) => chosen.includes(r) || r.role === 'kick' || r.role === 'melody');

  const candidates = a.beatsPerBar === 3 ? [6, 12, 24] : [8, 12, 16, 32];
  return chosen.map(({ role, src }, i) => {
    const pos = src.map((h) => barPosition(a.downbeats, h.time));
    const resolution = src.length ? chooseResolution(pos, candidates) : candidates[0];
    // Chord tones share one position on the ring, so count distinct times.
    const distinct = src.filter((h, k) => k === 0 || h.time - src[k - 1].time > 0.03).length;
    const barsPerRevolution = a.freeTime ? 1 : chooseBars(distinct / bars);
    const steps = resolution * barsPerRevolution;
    const midis = src.flatMap((h) => h.midi ?? []);
    const lo = Math.min(...midis), span = Math.max(1, Math.max(...midis) - lo);
    const hits: RingHit[] = src.map((h) => ({
      time: h.time,
      angle: angleAt(a.downbeats, h.time, barsPerRevolution),
      strength: clamp(h.strength),
      ...(h.midi === undefined ? {} : {
        pitchClass: (h.midi % 12) as PitchClass, duration: h.duration, offset: ((h.midi - lo) / span - 0.5) * 50,
      }),
    }));
    return {
      id: role, role, steps, barsPerRevolution, hits,
      radius: SHORT_SIDE * (0.12 + (0.32 * i) / (chosen.length - 1)),
      guides: buildGuides(a, src, pos, resolution, barsPerRevolution),
      visibleFrom: 0, visibleTo: a.duration,
    };
  });
}

/** Spec 6.4: per section, the steps hit in at least half of the revolutions. */
function buildGuides(a: AnalysisResult, src: Src[], pos: number[], resolution: number, bars: number): Guide[] {
  const steps = resolution * bars;
  return a.sections.map(({ start, end }) => {
    const seen = new Map<number, Set<number>>();
    src.forEach((h, i) => {
      if (h.time < start || h.time >= end) return;
      const step = stepOf(pos[i], resolution, bars);
      if (!seen.has(step)) seen.set(step, new Set());
      seen.get(step)!.add(Math.floor(Math.round(pos[i] * resolution) / steps));
    });
    const revs = Math.max(1, Math.round((barPosition(a.downbeats, end) - barPosition(a.downbeats, start)) / bars));
    const P = [...seen].filter(([, r]) => r.size / revs >= 0.5).map(([s]) => s).sort((x, y) => x - y);
    const euclid = P.length ? fitEuclid(P, steps) : undefined;
    return { start, end, euclid, steps: euclid ? euclidSteps(euclid) : P };
  });
}
