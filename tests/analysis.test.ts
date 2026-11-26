import { describe, expect, it } from 'vitest';
import { extractFeatures, HOP } from '../src/analysis/features';
import { filterNotes } from '../src/analysis/notes-filter';
import { dropLeakage, lowpass, pickOnsets } from '../src/analysis/onsets';
import { bridgeIrregular, findDownbeats, fixOctave, regularizeBeats } from '../src/analysis/rhythm';
import { constantTempo } from '../src/analysis/tempo';
import { findSections } from '../src/analysis/sections';
import { clickTrack, drumLoop, song, SR, vocalSong } from './synth';

const hop = HOP / SR;
const near = (t: number[], target: number, tol: number) => t.some((x) => Math.abs(x - target) <= tol);

describe('onsets', () => {
  it('locates clicks within half a 60 fps frame', () => {
    const x = clickTrack(8), { bandFlux } = extractFeatures(x, SR);
    const t = pickOnsets(bandFlux.low, hop, 120, x).map((o) => o.time);
    expect(t.length).toBe(16);
    t.forEach((v, i) => expect(Math.abs(v - i * 0.5)).toBeLessThan(0.008));
  });
  it('separates kick, snare and hat', () => {
    const x = drumLoop(), { bandFlux } = extractFeatures(x, SR), b = 0.6;
    const low0 = pickOnsets(bandFlux.low, hop, 100, x), mid0 = pickOnsets(bandFlux.mid, hop, 100, x);
    const low = dropLeakage(low0, mid0), mid = dropLeakage(mid0, low0), high = pickOnsets(bandFlux.high, hop, 100, x);
    const times = (o: typeof low) => o.map((v) => v.time);
    for (let i = 4; i < 36; i++) {
      expect(near(times(low), i * b, 0.02), `kick ${i}`).toBe(i % 2 === 0);
      expect(near(times(mid), i * b, 0.02), `snare ${i}`).toBe(i % 2 === 1);
      expect(near(high.map((v) => v.time), i * b, 0.02) && near(high.map((v) => v.time), (i + 0.5) * b, 0.02), `hat ${i}`).toBe(true);
    }
  });
});

describe('vocals and loudness jumps', () => {
  it('keeps singing out of the drum rings, before and after a 24 dB jump', () => {
    const x = vocalSong(), { bandFlux } = extractFeatures(x, SR);
    const low0 = pickOnsets(bandFlux.low, hop, 120, lowpass(x, SR), SR, 0.15, 16), mid0 = pickOnsets(bandFlux.mid, hop, 120, x, SR, 0.28);
    const low = dropLeakage(low0, mid0), mid = dropLeakage(mid0, low0), high = pickOnsets(bandFlux.high, hop, 120, x);
    for (const [from, to] of [[1, 23], [25, 47]]) {
      for (const [on, period, offset, precision] of [[low, 1, 0, 0.95], [mid, 1, 0.5, 0.8], [high, 0.25, 0, 0.95]] as const) {
        const part = on.filter((o) => o.time >= from && o.time < to).map((o) => o.time);
        const n = (to - from) / period;
        const found = Array.from({ length: n }, (_, i) => from + i * period + (offset % period)).filter((t) => near(part, t, 0.03)).length;
        expect(found / n).toBeGreaterThan(0.95);
        expect(found / part.length).toBeGreaterThan(precision);
      }
    }
    expect(constantTempo({ low, mid, high }, 48)!.bpm).toBeCloseTo(120, 1);
    // Hits in the quiet half are as strong as in the loud half.
    const avg = (a: number, b: number) => { const s = low.filter((o) => o.time > a && o.time < b); return s.reduce((v, o) => v + o.strength, 0) / s.length; };
    expect(avg(1, 23) / avg(25, 47)).toBeGreaterThan(0.7);
  });
});

describe('rhythm', () => {
  it('fixes half/double tempo', () => {
    expect(fixOctave(60, [0, 1, 2], [])).toEqual({ bpm: 120, ticks: [0, 0.5, 1, 1.5, 2] });
    expect(fixOctave(200, [0, 1, 2, 3], [])).toEqual({ bpm: 100, ticks: [0, 2] });
  });
  it('removes jitter and offset and covers the song', () => {
    const on = Array.from({ length: 40 }, (_, i) => ({ time: i * 0.5, strength: 1 }));
    const ticks = Array.from({ length: 30 }, (_, i) => 1.02 + i * 0.5 + (i % 2 ? 0.006 : -0.006));
    const b = regularizeBeats(ticks, on, 20);
    expect(b.length).toBeGreaterThanOrEqual(40);
    b.forEach((t, i) => expect(Math.abs(t - i * 0.5)).toBeLessThan(0.005));
  });
  it('bridges a wandering passage with the steady tempo', () => {
    const grid = Array.from({ length: 80 }, (_, i) => i * 0.5);
    const ticks = [...[0.3, 0.9, 1.7], ...grid.slice(10, 40), 20.7, 21.4, 22.1, 23.2, ...grid.slice(50)];
    bridgeIrregular(ticks).forEach((t, i) => expect(t).toBeCloseTo(5 + i * 0.5));
    expect(bridgeIrregular([0, 1, 1.3, 2.6, 3])).toEqual([0, 1, 1.3, 2.6, 3]);
  });
  it('finds 4/4 and 3/4 phases', () => {
    const beats = Array.from({ length: 48 }, (_, i) => i * 0.5);
    const on = (m: number, p: number) => beats.filter((_, i) => i % m === p).map((time) => ({ time, strength: 1 }));
    expect(findDownbeats(beats, on(4, 2))).toMatchObject({ beatsPerBar: 4, downbeats: beats.filter((_, i) => i % 4 === 2) });
    expect(findDownbeats(beats, on(3, 1)).beatsPerBar).toBe(3);
    expect(findDownbeats(beats, on(1, 0))).toMatchObject({ beatsPerBar: 4, downbeats: beats.filter((_, i) => i % 4 === 0) });
  });
});

describe('constant tempo', () => {
  const rand = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const bandsOf = (f: (band: number, push: (time: number, strength?: number) => void) => void) => {
    const make = (b: number) => { const o: { time: number; strength: number }[] = []; f(b, (time, strength = 1) => o.push({ time, strength })); return o.sort((p, q) => p.time - q.time); };
    return { low: make(0), mid: make(1), high: make(2) };
  };
  it('finds 172 BPM under a syncopated break with jitter', () => {
    const r = rand(5), P = 60 / 172, jit = () => (r() - 0.5) * 0.02;
    const bands = bandsOf((b, push) => {
      for (let bar = 0; bar < 120; bar++) {
        const t = 0.1 + bar * 4 * P;
        for (const s of [[0, 2.5], [1, 3], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]][b]) if (r() > 0.2) push(t + s * P + jit());
      }
    });
    const g = constantTempo(bands, 170)!;
    expect(g.bpm).toBeCloseTo(172, 1);
    const phase = (g.beats[200] - 0.1) / P;
    expect(Math.abs(phase - Math.round(phase)) * P).toBeLessThan(0.006);
  });
  it('keeps 90 BPM when 8th-note hats would suggest 180', () => {
    const P = 60 / 90;
    const g = constantTempo(bandsOf((b, push) => {
      for (let i = 0; i < 90; i++) { if (b === 0 && i % 2 === 0) push(i * P); if (b === 1 && i % 2) push(i * P); if (b === 2) { push(i * P); push((i + 0.5) * P); } }
    }), 60)!;
    expect(g.bpm).toBeCloseTo(90, 1);
    expect(g.beats[10]).toBeCloseTo(10 * P, 2);
  });
  it('rejects random onsets, drifting tempo and a tempo change', () => {
    const r = rand(9);
    expect(constantTempo(bandsOf((_, push) => { for (let i = 0; i < 200; i++) push(r() * 100); }), 100)).toBeNull();
    expect(constantTempo(bandsOf((_, push) => { for (let i = 0, t = 0; i < 200; i++) { push(t); t += 0.5 + 0.06 * Math.sin(i / 15); } }), 100)).toBeNull();
    expect(constantTempo(bandsOf((_, push) => { for (let t = 0; t < 50; t += 0.5) push(t); for (let t = 50; t < 100; t += 0.43) push(t); }), 100)).toBeNull();
  });
});

describe('constant tempo with a free passage', () => {
  it('survives a long unmetered sung intro', () => {
    let seed = 3;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const intro = Array.from({ length: 120 }, () => ({ time: r() * 80, strength: 0.6 })).sort((a, b) => a.time - b.time);
    const beat = Array.from({ length: 240 }, (_, i) => ({ time: 80 + i * 0.5, strength: 1 }));
    expect(constantTempo({ low: beat, mid: intro, high: beat.map((o) => ({ ...o, time: o.time + 0.25 })) }, 200)!.bpm).toBeCloseTo(120, 1);
  });
});

describe('notes', () => {
  it('drops short and weak notes', () => {
    const n = Array.from({ length: 20 }, (_, i) => ({ start: i, end: i + (i === 5 ? 0.03 : 0.5), midi: 60, velocity: 0.1 + i * 0.01 }));
    const t = filterNotes(n).map((x) => x.start);
    expect(t).not.toContain(5);
    expect(t).not.toContain(0);
    expect(t).toContain(19);
  });
});

describe('sections', () => {
  it('puts the drop within one beat', () => {
    const x = song(), { frames, bandFlux } = extractFeatures(x, SR), bar = 4 * 60 / 128;
    const onsets = (['low', 'mid', 'high'] as const).flatMap((b) => pickOnsets(bandFlux[b], hop, 128));
    const secs = findSections(frames, hop, onsets, Array.from({ length: 49 }, (_, i) => i * bar), x.length / SR);
    const drops = secs.filter((s) => s.label === 'drop');
    expect(drops.length).toBeGreaterThan(0);
    expect(Math.abs(drops[0].start - 24 * bar)).toBeLessThan(60 / 128);
    expect(secs[0].label).toBe('intro');
    expect(secs[secs.length - 1].label).toBe('outro');
  }, 30000);
});
