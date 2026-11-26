import { describe, expect, it } from 'vitest';
import { direct } from '../src/director/index';
import { bjorklund, euclidSteps, fitEuclid } from '../src/director/euclid';
import { angleAt, barPosition, timeAtBar } from '../src/director/grid';
import { themeFromPixels } from '../src/director/imageTheme';
import { choosePalette, contrast, hsl, noteColor, themeHue, toHsl } from '../src/director/palette';
import { chooseMood, MOODS } from '../src/director/mood';
import { chooseStyle } from '../src/director/style';
import { chooseBars, chooseResolution, stepOf } from '../src/director/rings';
import type { AnalysisResult, Section, Theme } from '../src/types';

const show = (k: number, n: number) => bjorklund(k, n).map((x) => (x ? 'x' : '.')).join('');
const downbeats = [0, 2, 4, 6, 8];

describe('euclid', () => {
  it('matches known patterns', () => {
    expect(show(3, 8)).toBe('x..x..x.');
    expect(show(5, 8)).toBe('x.xx.xx.');
    expect(show(4, 16)).toBe('x...x...x...x...');
    expect(show(0, 4)).toBe('....');
    expect(show(4, 4)).toBe('xxxx');
  });
  it('finds a rotated pattern and rejects a non-Euclidean cluster', () => {
    const set = euclidSteps({ hits: 5, steps: 16, rotation: 3 });
    expect(euclidSteps(fitEuclid(set, 16)!)).toEqual(set);
    expect(fitEuclid([0, 1, 2, 3], 32)).toBeUndefined();
  });
});

describe('quantize', () => {
  it('places 120 BPM beats on steps 0,4,8,12 of 16', () => {
    expect([0, 0.5, 1, 1.5].map((t) => stepOf(barPosition(downbeats, t), 16, 1))).toEqual([0, 4, 8, 12]);
  });
  it('prefers coarse grids but detects triplets and 16ths', () => {
    expect(chooseResolution([0, 0.25, 0.5, 0.75], [8, 12, 16, 32])).toBe(8);
    expect(chooseResolution([0, 1 / 12, 2 / 12, 0.25, 4 / 12], [8, 12, 16, 32])).toBe(12);
    expect(chooseResolution([0, 1 / 16, 3 / 16], [8, 12, 16, 32])).toBe(16);
  });
  it('wraps steps before bar 0', () => expect(stepOf(-0.25, 16, 1)).toBe(12));
  it('keeps 4–16 hits per revolution', () => expect([1, 2, 8, 30].map(chooseBars)).toEqual([4, 2, 1, 1]));
});

describe('angles', () => {
  it('downbeat = 0, half bar = π, tempo drift absorbed', () => {
    expect(angleAt(downbeats, 4, 1)).toBeCloseTo(0);
    expect(angleAt(downbeats, 5, 1)).toBeCloseTo(Math.PI);
    expect(angleAt([0, 2, 5], 3.5, 1)).toBeCloseTo(Math.PI);
    expect(angleAt(downbeats, 2, 2)).toBeCloseTo(Math.PI);
  });
  it('timeAtBar inverts barPosition', () => {
    for (const t of [-1, 0.3, 5, 12]) expect(timeAtBar(downbeats, barPosition(downbeats, t))).toBeCloseTo(t);
  });
});

const fill = (...rgb: number[][]) => new Uint8ClampedArray(rgb.flatMap((c) => Array.from({ length: 100 }, () => [...c, 255]).flat()));
const images: Record<string, Theme> = {
  red: themeFromPixels(fill([220, 30, 30])),
  redGreen: themeFromPixels(fill([220, 30, 30], [30, 200, 60])),
  sunset: themeFromPixels(fill([250, 140, 60], [250, 90, 120], [60, 40, 90])),
  grey: themeFromPixels(fill([120, 120, 120], [0, 0, 0])),
  night: themeFromPixels(fill([5, 10, 60])),
  yellow: themeFromPixels(fill([255, 230, 0])),
};
const themes = [...Object.values(MOODS), ...Object.values(images)];

describe('image theme', () => {
  const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) < 12;
  it('uses the image hues and never passes through hues it lacks', () => {
    expect(near(themeHue(images.red, 0.5), 0)).toBe(true);
    const hues = [0, 0.3, 0.6, 1].map((k) => themeHue(images.redGreen, k));
    expect(hues.every((h) => near(h, 0) || near(h, 131))).toBe(true);
    expect(near(hues[0], hues[3])).toBe(false);
    expect(near(themeHue(images.night, 0.5), 235)).toBe(true);
  });
  it('stays nearly colourless for greyscale and ignores transparent pixels', () => {
    expect(images.grey.sat).toBeLessThan(0.2);
    expect(themeFromPixels(new Uint8ClampedArray([255, 0, 0, 0])).sat).toBeLessThan(0.2);
  });
  it('is bright even for a dark image', () => {
    const p = choosePalette({ tonic: 0, scale: 'minor', strength: 1 }, 5, images.night);
    for (const g of p.gradient) expect(toHsl(parseInt(g.slice(1), 16))[2]).toBeGreaterThan(0.9);
  });
});

describe('palette', () => {
  it('round-trips hsl and gives every pitch its own colour in every mood', () => {
    expect(toHsl(hsl(210, 0.6, 0.5))[0]).toBeCloseTo(210, 0);
    for (const m of themes) expect(new Set(Array.from({ length: 12 }, (_, p) => noteColor(p as 0, m, 0))).size).toBe(12);
  });
  it('keeps 3:1 contrast in every key', () => {
    for (let tonic = 0; tonic < 12; tonic++) for (const scale of ['major', 'minor'] as const) for (const theme of themes) {
      const p = choosePalette({ tonic: tonic as 0, scale, strength: 1 }, 5, theme), n = (h: string) => parseInt(h.slice(1), 16);
      for (const c of p.rings) for (const bg of p.gradient) expect(contrast(n(c), n(bg))).toBeGreaterThanOrEqual(3);
    }
  });
});

export function fakeAnalysis(): AnalysisResult {
  const duration = 64;
  const beats = Array.from({ length: 129 }, (_, i) => i * 0.5);
  const on = (period: number, off = 0) =>
    Array.from({ length: Math.floor((duration - off) / period) }, (_, i) => ({ time: off + i * period, strength: 1 }));
  const sec = (start: number, end: number, label: Section['label'], energy: number): Section => ({ start, end, label, energy });
  return {
    duration, sampleRate: 44100, bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4,
    bands: { low: on(0.5), mid: on(1, 0.5), high: on(0.25) },
    notes: on(0.5).map((o, i) => ({ start: o.time, end: o.time + 0.4, midi: 60 + (i % 12), velocity: 0.5 })),
    frames: [], frameHop: 512 / 44100, key: { tonic: 9, scale: 'minor', strength: 0.8 },
    sections: [sec(0, 16, 'intro', 0.2), sec(16, 32, 'build', 0.5), sec(32, 48, 'drop', 0.9), sec(48, 64, 'outro', 0.3)],
    global: { meanEnergy: 0.5, onsetDensity: 4, meanCentroid: 0.5, brightness: 2500, dynamicRange: 0.3 },
    freeTime: false, seed: 1, audible: { start: 0, end: 63 }, notesFailed: false,
  };
}

describe('mood', () => {
  const mood = (bpm: number, scale: 'major' | 'minor', meanEnergy: number, onsetDensity: number, brightness: number) =>
    chooseMood({ bpm, key: { tonic: 0, scale, strength: 0.9 }, global: { meanEnergy, onsetDensity, meanCentroid: 0.5, brightness, dynamicRange: 0.3 } });
  it('defaults to fresh and follows energy, mode and brightness', () => {
    expect(mood(172, 'major', 0.33, 6.5, 2500)).toBe('fresh');
    expect(mood(80, 'major', 0.3, 1.5, 1200)).toBe('calm');
    expect(mood(80, 'major', 0.3, 1.5, 2500)).toBe('warm');
    expect(mood(80, 'minor', 0.3, 1.5, 1200)).toBe('wistful');
    expect(mood(120, 'minor', 0.4, 5, 2500)).toBe('dreamy');
    expect(mood(150, 'minor', 0.5, 8, 2500)).toBe('passionate');
  });
});

describe('style', () => {
  it('treats a busy 172 BPM track as energetic and a sparse slow one as calm', () => {
    const g = { meanEnergy: 0.33, onsetDensity: 6.5, meanCentroid: 0.5, brightness: 2500, dynamicRange: 0.54 };
    expect(chooseStyle({ global: g, bpm: 172 })).toBe('energetic');
    expect(chooseStyle({ global: g, bpm: 110 })).toBe('groove');
    expect(chooseStyle({ global: { ...g, onsetDensity: 1, dynamicRange: 0.2 }, bpm: 140 })).toBe('calm');
  });
});

describe('direct', () => {
  it('is deterministic', () => expect(JSON.stringify(direct(fakeAnalysis()))).toBe(JSON.stringify(direct(fakeAnalysis()))));
  it('builds rings inside-out with hits at quarter turns', () => {
    const s = direct(fakeAnalysis());
    expect(s.rings.map((r) => r.role)).toEqual(['kick', 'snare', 'hat', 'melody']);
    expect(s.rings[0].radius).toBeCloseTo(129.6);
    expect(s.rings[3].radius).toBeCloseTo(475.2);
    expect(new Set(s.rings[0].hits.map((h) => (h.angle / (Math.PI / 2)).toFixed(6))).size).toBe(4);
    expect(s.rings[0].guides[0].euclid).toMatchObject({ hits: 4, steps: 8 });
    expect(s.barDuration(5)).toBeCloseTo(2);
  });
  it('pulses exactly on the drop and staggers intro/outro rings', () => {
    const s = direct(fakeAnalysis());
    expect(s.timeline.filter((e) => e.type === 'zoomPulse').map((e) => e.time)).toEqual([32]);
    expect(s.rings.map((r) => r.visibleFrom)).toEqual([0, 4, 8, 12]);
    expect(s.rings.map((r) => r.visibleTo)).toEqual([64, 60, 56, 52]);
  });
  it('forces kick + melody when nothing qualifies', () => {
    const a = fakeAnalysis();
    a.bands = { low: [], mid: [], high: [] };
    a.notes = [];
    expect(direct(a).rings.map((r) => r.role)).toEqual(['kick', 'melody']);
  });
});
