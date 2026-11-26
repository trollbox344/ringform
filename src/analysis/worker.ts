import type { AnalysisResult, BandId, Note, Onset } from '../types';
import { extractKey, extractRhythm } from './essentia';
import { extractFeatures, HOP } from './features';
import { extractNotes } from './notes';
import { dropLeakage, lowpass, pickOnsets } from './onsets';
import { bridgeIrregular, findDownbeats, fixOctave, regularizeBeats } from './rhythm';
import { findSections } from './sections';
import { mean, percentile } from './stats';
import { constantTempo } from './tempo';

export interface AnalyzeRequest { mono: Float32Array; mono22: Float32Array; sampleRate: number; modelUrl: string }
export type WorkerMessage =
  | { type: 'progress'; value: number; label: string }
  | { type: 'done'; result: AnalysisResult }
  | { type: 'error'; message: string };

const post = (m: WorkerMessage) => self.postMessage(m);
const progress = (value: number, label: string) => post({ type: 'progress', value, label });
const IDS: BandId[] = ['low', 'mid', 'high'];

async function analyze({ mono, mono22, sampleRate, modelUrl }: AnalyzeRequest): Promise<AnalysisResult> {
  const duration = mono.length / sampleRate, hop = HOP / sampleRate;
  const { frames, rawRms, brightness, bandFlux } = extractFeatures(mono, sampleRate, (p) => progress(p * 25, '주파수 분석'));

  progress(25, '박자 찾기');
  const bass = lowpass(mono, sampleRate);
  const onsetsAt = (tempo: number): Record<BandId, Onset[]> => {
    const low = pickOnsets(bandFlux.low, hop, tempo, bass, sampleRate, 0.15, 16);
    const mid = pickOnsets(bandFlux.mid, hop, tempo, mono, sampleRate, 0.28); // 0.28: residue of sung consonants
    return { low: dropLeakage(low, mid), mid: dropLeakage(mid, low), high: pickOnsets(bandFlux.high, hop, tempo, mono, sampleRate) };
  };
  const merge = (b: Record<BandId, Onset[]>) => IDS.flatMap((i) => b[i]).sort((p, q) => p.time - q.time);
  let bands = onsetsAt(120);
  const steady = constantTempo(bands, duration);
  const rhythm = steady ? null : extractRhythm(mono);
  const freeTime = rhythm !== null && (rhythm.confidence < 1 || rhythm.ticks.length < 8);
  let bpm = 120, beatsPerBar = 4, beats: number[], downbeats: number[];
  if (steady) {
    ({ bpm, beats } = steady);
    bands = onsetsAt(bpm);
    ({ beatsPerBar, downbeats } = findDownbeats(beats, bands.low));
  } else if (freeTime || !rhythm) {
    // Spec 12: no reliable pulse → one revolution every 8 s
    beats = Array.from({ length: Math.ceil(duration / 2) + 1 }, (_, i) => i * 2);
    downbeats = beats.filter((_, i) => i % 4 === 0);
  } else {
    const fixed = fixOctave(rhythm.bpm, rhythm.ticks, merge(bands));
    bpm = fixed.bpm;
    bands = onsetsAt(bpm);
    beats = regularizeBeats(bridgeIrregular(fixed.ticks), merge(bands), duration);
    ({ beatsPerBar, downbeats } = findDownbeats(beats, bands.low));
  }
  progress(45, '조성 찾기');
  const key = extractKey(mono);

  progress(50, '음 추출');
  let notes: Note[] = [], notesFailed = false;
  try {
    notes = await extractNotes(mono22, modelUrl, (p) => progress(50 + p * 42, '음 추출'));
  } catch (e) {
    console.error('note extraction failed', e);
    notesFailed = true;
  }

  progress(94, '구간 나누기');
  const onsets = merge(bands);
  const sections = findSections(frames, hop, onsets, freeTime ? beats : downbeats, duration);
  const peak = rawRms.reduce((a, b) => Math.max(a, b), 1e-9);
  const merged = onsets.filter((o, i) => i === 0 || o.time - onsets[i - 1].time > 0.03).length;
  const gate = 10 ** (-50 / 20);
  let seed = 0x811c9dc5;
  for (let i = 0; i < mono.length; i++) seed = Math.imul(seed ^ ((mono[i] * 32767) | 0), 0x01000193);

  return {
    duration, sampleRate, bpm, beats, downbeats, beatsPerBar, bands, notes, frames, frameHop: hop, key, sections, freeTime, notesFailed,
    seed: seed >>> 0,
    audible: {
      start: Math.max(0, rawRms.findIndex((v) => v > gate)) * hop,
      end: Math.min(duration, (rawRms.findLastIndex((v) => v > gate) + 1) * hop),
    },
    global: {
      brightness,
      meanEnergy: mean(rawRms) / peak,
      onsetDensity: merged / duration,
      meanCentroid: mean(frames.map((f) => f.centroid)),
      dynamicRange: (percentile(rawRms, 0.9) - percentile(rawRms, 0.1)) / peak,
    },
  };
}

self.onmessage = async (e: MessageEvent<AnalyzeRequest>) => {
  try {
    post({ type: 'done', result: await analyze(e.data) });
  } catch (err) {
    console.error(err);
    post({ type: 'error', message: String(err) });
  }
};

// Libraries can reject outside our await chain; without this the UI would wait forever.
self.onunhandledrejection = (e) => post({ type: 'error', message: String(e.reason) });
