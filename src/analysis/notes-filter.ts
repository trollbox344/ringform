import type { Note } from '../types';
import { percentile } from './stats';

export function filterNotes(notes: Note[]): Note[] {
  const cut = percentile(notes.map((n) => n.velocity), 0.1);
  return notes.filter((n) => n.end - n.start >= 0.06 && n.velocity >= cut)
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
}
