import type { AnalysisResult, RingSpec, TimelineEvent } from '../types';
import { barPosition, timeAtBar } from './grid';

/** Spec 6.6, with the drop's hue shift halved to stay in the cool range. Also sets each ring's visibleFrom / visibleTo. */
export function buildTimeline(a: AnalysisResult, rings: RingSpec[]): TimelineEvent[] {
  const ev: TimelineEvent[] = [];
  const barsAfter = (t: number, bars: number) => timeAtBar(a.downbeats, barPosition(a.downbeats, t) + bars);
  const first = a.sections[0], last = a.sections[a.sections.length - 1];
  for (const r of rings) r.visibleFrom = a.audible.start;
  if (first.label === 'intro') {
    const gap = Math.min(barsAfter(a.audible.start, 2) - a.audible.start, (first.end - a.audible.start) / rings.length);
    rings.forEach((r, i) => { r.visibleFrom = a.audible.start + i * gap; });
  }
  if (last.label === 'outro') {
    const gap = Math.min(barsAfter(last.start, 2) - last.start, (last.end - last.start) / rings.length);
    rings.forEach((r, i) => { r.visibleTo = last.start + (rings.length - i) * gap; });
  }
  for (const r of rings) {
    ev.push({ time: r.visibleFrom, type: 'ringEnter', payload: { ring: r.id } });
    if (r.visibleTo < a.duration) ev.push({ time: r.visibleTo, type: 'ringExit', payload: { ring: r.id } });
  }
  a.sections.forEach((s, i) => {
    if (s.label !== 'drop') return;
    const entering = i > 0 && a.sections[i - 1].label !== 'drop';
    if (entering || i === 0) ev.push({ time: s.start, type: 'paletteShift', payload: { hue: 10 } });
    if (entering) ev.push({ time: s.start, type: 'zoomPulse' }); // the spec's flash is left out on request
    if (a.sections[i + 1] && a.sections[i + 1].label !== 'drop') ev.push({ time: s.end, type: 'paletteShift', payload: { hue: 0 } });
  });
  return ev.sort((p, q) => p.time - q.time);
}

export function buildFade(a: AnalysisResult): { start: number; end: number } {
  const lastNote = a.notes.reduce((m, n) => Math.max(m, n.end), 0);
  const lastSound = Math.max(lastNote, a.audible.end);
  const end = Math.min(a.duration, lastSound + 1.5);
  return { start: Math.max(0, Math.min(lastSound, end - 0.5)), end };
}
