// @ts-expect-error no type declarations
import { EssentiaWASM } from 'essentia.js/dist/essentia-wasm.es.js';
// @ts-expect-error no type declarations
import Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import type { AnalysisResult, PitchClass } from '../types';

const es = new Essentia(EssentiaWASM);
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function extractRhythm(x: Float32Array): { bpm: number; ticks: number[]; confidence: number } {
  // Essentia seeds its RNG from the clock, which made BPM vary between runs of the same song.
  const { now } = Date, { random } = Math;
  Date.now = () => 1e12;
  Math.random = () => 0.5;
  const v = es.arrayToVector(x);
  try {
    const r = es.RhythmExtractor2013(v, 208, 'multifeature', 40);
    return { bpm: r.bpm, ticks: Array.from(es.vectorToArray(r.ticks) as Float32Array), confidence: r.confidence };
  } finally {
    v.delete();
    Date.now = now;
    Math.random = random;
  }
}

export function extractKey(x: Float32Array): AnalysisResult['key'] {
  const v = es.arrayToVector(x);
  try {
    const r = es.KeyExtractor(v);
    const name: string = r.key;
    const pc = (PC[name[0]] ?? 0) + (name[1] === '#' ? 1 : name[1] === 'b' ? 11 : 0);
    return { tonic: (pc % 12) as PitchClass, scale: r.scale === 'minor' ? 'minor' : 'major', strength: r.strength };
  } finally {
    v.delete();
  }
}
