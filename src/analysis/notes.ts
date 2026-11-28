import * as tf from '@tensorflow/tfjs';
import { BasicPitch, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch';
import type { Note } from '../types';
import model from './model/model.json';
import weightsUrl from './model/group1-shard1of1.bin?url';
import { filterNotes } from './notes-filter';

const SR = 22050, CHUNK = 30, PAD = 2; // seconds

/**
 * Spec 5.4. Input must be mono 22.05 kHz. Works on 30 s at a time with 2 s of context either side: the model input
 * for a 10-minute song does not fit one tensor, and note decoding is quadratic in length.
 */
export async function extractNotes(x: Float32Array, progress: (p: number) => void): Promise<Note[]> {
  // TF.js 3 reads `window` even in workers. Set it here, after Essentia has done its own environment check.
  (globalThis as any).window ??= globalThis;
  // Loaded from the bundle rather than by URL, so it also works when the page is opened as a local file.
  const weightData = await (await fetch(weightsUrl)).arrayBuffer();
  const bp = new BasicPitch(tf.loadGraphModel(tf.io.fromMemory({ ...model, weightSpecs: model.weightsManifest[0].weights, weightData } as tf.io.ModelArtifacts)));
  await bp.model;
  const total = x.length / SR, notes: Note[] = [];
  for (let s = 0; s < total; s += CHUNK) {
    const from = Math.max(0, s - PAD), part = x.slice(from * SR, (s + CHUNK + PAD) * SR);
    const frames: number[][] = [], onsets: number[][] = [];
    // basic-pitch never disposes its tensors, so collect them in a scope.
    tf.engine().startScope();
    try {
      await bp.evaluateModel(part, (f, o) => { frames.push(...f); onsets.push(...o); },
        (p) => progress(Math.min(1, (s + p * CHUNK) / total)));
    } finally {
      tf.engine().endScope();
    }
    for (const n of noteFramesToTime(outputToNotesPoly(frames, onsets, 0.5, 0.3, 5))) {
      const start = n.startTimeSeconds + from;
      if (start >= s && start < s + CHUNK) notes.push({ start, end: start + n.durationSeconds, midi: n.pitchMidi, velocity: n.amplitude });
    }
  }
  return filterNotes(notes);
}
