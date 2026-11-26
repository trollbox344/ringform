// Dev-only: in the browser console, `await import('/tests/dev-harness.js')` then `await load(S.song())`.
import * as S from './synth.ts';
window.S = S;
const Base = window.Worker;
window.Worker = class extends Base {
  constructor(...a) {
    super(...a);
    this.addEventListener('message', (e) => { if (e.data.type === 'done') window.A = e.data.result; if (e.data.type === 'error') window.E = e.data.message; });
  }
};
window.load = async (x, name = 't.wav') => {
  window.A = window.E = null;
  const dt = new DataTransfer();
  dt.items.add(new File([x instanceof Blob ? x : S.wav(x)], name));
  const t0 = performance.now();
  dispatchEvent(new DragEvent('drop', { dataTransfer: dt }));
  do await new Promise((r) => setTimeout(r, 100));
  while (!document.getElementById('progress').hidden || (!window.A && !window.E && !document.getElementById('message').textContent));
  return Math.round(performance.now() - t0);
};
window.sum = () => window.A && ({
  bpm: A.bpm, bar: A.beatsPerBar, beats: A.beats.slice(0, 5), down: A.downbeats.slice(0, 3), low: A.bands.low.length, mid: A.bands.mid.length, high: A.bands.high.length,
  notes: A.notes.length, n0: A.notes.slice(0, 8).map((n) => [+n.start.toFixed(3), n.midi]), key: A.key,
  sec: A.sections.map((s) => [s.label, +s.start.toFixed(2), +s.energy.toFixed(2)]), g: A.global, free: A.freeTime, nf: A.notesFailed,
});
