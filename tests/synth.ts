/** Synthetic audio with exactly known event times. Shared by unit tests and the dev page. */
export const SR = 44100;

function rng(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
}
function add(x: Float32Array, t: number, len: number, f: (s: number) => number) {
  const o = Math.round(t * SR);
  for (let i = 0; i < len * SR && o + i < x.length; i++) x[o + i] += f(i / SR);
}
export const kick = (x: Float32Array, t: number, g = 0.8) =>
  add(x, t, 0.25, (s) => g * Math.sin(2 * Math.PI * (50 * s + 2 * (1 - Math.exp(-s * 40)))) * Math.exp(-s * 14) * Math.min(1, s * 500));
export function snare(x: Float32Array, t: number, g = 0.4) {
  const r = rng(7);
  let y = 0;
  add(x, t, 0.15, (s) => { y += 0.25 * (r() - y); return g * (y * 2 + 0.5 * Math.sin(2 * Math.PI * 220 * s)) * Math.exp(-s * 25); });
}
export function hat(x: Float32Array, t: number, g = 0.15) {
  const r = rng(3);
  let p1 = 0, p2 = 0, d1 = 0;
  add(x, t, 0.05, (s) => { const v = r(), h = v - p1; p1 = v; const hh = h - p2; p2 = h; d1 = hh; return g * 0.5 * d1 * Math.exp(-s * 90); });
}
export function click(x: Float32Array, t: number) {
  add(x, t, 0.03, (s) => 0.8 * (Math.sin(2 * Math.PI * 1000 * s) + Math.sin(2 * Math.PI * 90 * s)) * Math.exp(-s * 120));
}
export function tone(x: Float32Array, t: number, dur: number, midi: number, g = 0.2) {
  const f = 440 * 2 ** ((midi - 69) / 12);
  add(x, t, dur, (s) => {
    let v = 0;
    for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * s) / h ** 1.5;
    return g * v * Math.min(1, s * 200) * Math.exp(-s * 2) * Math.min(1, (dur - s) * 100);
  });
}

export function clickTrack(dur = 16, bpm = 120): Float32Array {
  const x = new Float32Array(dur * SR);
  for (let t = 0; t < dur; t += 60 / bpm) click(x, t);
  return x;
}
export function drumLoop(dur = 24, bpm = 100): Float32Array {
  const x = new Float32Array(dur * SR), b = 60 / bpm;
  for (let i = 0; i * b < dur; i++) {
    if (i % 4 === 0 || i % 4 === 2) kick(x, i * b);
    if (i % 4 === 1 || i % 4 === 3) snare(x, i * b);
    hat(x, i * b); hat(x, (i + 0.5) * b);
  }
  return x;
}
/** 128 BPM: 8 bars intro, 8 verse, 8 break/build, 16 drop (starts at bar 24 = 45 s), 8 outro. C minor. */
export function song(): Float32Array {
  const b = 60 / 128, bar = 4 * b, bars = 48;
  const x = new Float32Array(Math.ceil((bars * bar + 1) * SR));
  const chords = [[48, 51, 55], [44, 48, 51], [51, 55, 58], [46, 50, 53]];
  const mel = [72, 75, 79, 75, 74, 72, 70, 67];
  for (let m = 0; m < bars; m++) {
    const t0 = m * bar, c = chords[m % 4];
    const part = m < 8 ? 'intro' : m < 16 ? 'verse' : m < 24 ? 'build' : m < 40 ? 'drop' : 'outro';
    const g = { intro: 0.05, verse: 0.12, build: 0.06 + (m - 16) * 0.008, drop: 0.2, outro: 0.04 }[part];
    for (const n of c) tone(x, t0, bar, n + 12, g);
    if (part !== 'intro' && part !== 'outro') for (let i = 0; i < 8; i++) tone(x, t0 + (i * b) / 2, b / 2, mel[(i + m) % 8], g);
    for (let i = 0; i < 4; i++) {
      const t = t0 + i * b;
      if (part === 'drop') { kick(x, t, 1); for (let k = 0; k < 4; k++) tone(x, t + (k * b) / 4, b / 4, c[0] - 12, 0.3); }
      if (part === 'verse' && i % 2 === 0) kick(x, t, 0.5);
      if ((part === 'verse' || part === 'drop') && i % 2 === 1) snare(x, t, part === 'drop' ? 0.6 : 0.3);
      if (part === 'verse' || part === 'drop' || (part === 'build' && m >= 20)) { hat(x, t, 0.15); hat(x, t + b / 2, 0.2); }
    }
  }
  return x;
}
/** Chromatic piano-like melody without drums. */
export function scale(): Float32Array {
  const x = new Float32Array(16 * SR);
  for (let i = 0; i < 32; i++) tone(x, i * 0.5, 0.48, 60 + [0, 2, 4, 5, 7, 9, 11, 12][i % 8], 0.4);
  return x;
}
/** 3/4 waltz: kick on 1, hat on 2 and 3. */
export function waltz(dur = 24, bpm = 150): Float32Array {
  const x = new Float32Array(dur * SR), b = 60 / bpm;
  for (let i = 0; i * b < dur; i++) { if (i % 3 === 0) kick(x, i * b); else snare(x, i * b); }
  return x;
}
/** Beatless swelling pad. */
export function ambient(dur = 40): Float32Array {
  const x = new Float32Array(dur * SR);
  for (let i = 0; i < x.length; i++) {
    const s = i / SR;
    for (const f of [130.8, 196, 261.6, 329.6]) x[i] += 0.1 * Math.sin(2 * Math.PI * f * s) * (0.6 + 0.4 * Math.sin(0.3 * s + f));
  }
  return x;
}

/** Sung line: soft syllables off the beat grid, vibrato, 12 harmonics. */
export function voice(x: Float32Array, from: number, to: number, g: number): void {
  const r = rng(11);
  let t = from + 0.13, phase = 0;
  while (t < to - 0.6) {
    const dur = 0.35 + 0.25 * (r() + 1), f = 440 * 2 ** ((60 + Math.round(5 * (r() + 1)) - 69) / 12);
    let last = 0;
    add(x, t, dur, (s) => {
      phase += (2 * Math.PI * f * 2 ** ((0.5 * Math.sin(2 * Math.PI * 6 * s)) / 12) * (s - last));
      last = s;
      let v = 0;
      for (let h = 1; h <= 12; h++) v += Math.sin(h * phase) / h;
      return g * v * Math.min(1, s * 20, (dur - s) * 20);
    });
    t += dur + 0.05 + 0.1 * (r() + 1);
  }
}
/** 120 BPM, 48 s: whisper-quiet first half (−24 dB), then everything jumps up. Singing throughout. */
export function vocalSong(): Float32Array {
  const x = new Float32Array(48 * SR), b = 0.5;
  for (let i = 0; i * b < 48; i++) {
    const g = i * b < 24 ? 0.06 : 1;
    if (i % 2 === 0) kick(x, i * b, 0.8 * g); else snare(x, i * b, 0.5 * g);
    hat(x, i * b, 0.2 * g); hat(x, (i + 0.5) * b, 0.2 * g);
  }
  voice(x, 0, 24, 0.018); voice(x, 24, 48, 0.2);
  return x;
}

export function wav(x: Float32Array): Blob {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2));
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true);
  x.forEach((n, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, n)) * 32767, true));
  return new Blob([v.buffer], { type: 'audio/wav' });
}
