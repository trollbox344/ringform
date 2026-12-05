import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { clamp, upperBound } from '../analysis/stats';
import { barPosition, timeAtBar } from '../director/grid';
import { hsl, noteColor, themeHue, vividness } from '../director/palette';
import type { Media } from '../ui/media';
import type { AnalysisResult, PitchClass, SceneScript } from '../types';
import { easeOut, hash } from './easing';
import { type Box, kindsAfterEdit, type Layout, type PanelKind } from './layout';

export interface Ink { ink: number; main: number; sky: number; hue: number }
type Draw = (b: Box, t: number, c: Ink, alpha: number) => void;

const TAU = Math.PI * 2, HAIR = 1.5;
/** Small uppercase captions, as instrument panels label their displays. */
const TITLES: Record<PanelKind, string> = {
  constellation: 'NOTES', ridges: 'SPECTRUM HISTORY', strands: 'PARTS', waveform: 'WAVEFORM', spectrum: 'SPECTRUM',
  radar: 'CHROMA', heatmap: 'SPECTROGRAM', steps: 'STEPS', keyboard: 'KEYS', energy: 'LOUDNESS', bubbles: 'HITS',
  contour: 'MELODY', scope: 'SCOPE', vector: 'VECTOR', meters: 'METERS', wheel: 'FIFTHS', runway: 'INCOMING',
};
const PITCH = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const ROLL_SECONDS = 8, ROLL_HEAD = 0.35;

/** Data panels around the rings. Like Renderer, everything is a function of t. */
export class Panels {
  readonly view = new Container();
  private g = new Graphics();
  private clock: Text;
  private beat: Text;
  private info: Text;
  private midiLo: number;
  private midiHi: number;
  private envelope: number[];
  private strip?: { sprite: Sprite; ctx: CanvasRenderingContext2D; shown: number };
  private titles: Text[] = [];
  private octaves: { text: Text; midi: number }[] = [];
  private bars: Text[] = [];
  private dial: Text[] = [];
  private legend: { text: Text; x: number; y: number; color: number }[] = [];
  private key: Text;
  /** Cuts on the hits: section starts, and every 8 bars inside long sections, each on a downbeat. */
  private edits: number[] = [];
  private editKinds: PanelKind[][] = [];
  private draws: Record<PanelKind, Draw> = {
    constellation: this.constellation, ridges: this.ridges, strands: this.strands, waveform: this.waveform, spectrum: this.spectrum,
    radar: this.radar, heatmap: this.heatmap, steps: this.steps, keyboard: this.keyboard, energy: this.energy, bubbles: this.bubbles,
    contour: this.contour, scope: this.scope, vector: this.vector, meters: this.meters, wheel: this.wheel, runway: this.runway,
  };

  constructor(private script: SceneScript, private a: AnalysisResult, private layout: Layout, ink: number, private media?: Media) {
    const text = (size: number, weight: '400' | '700') =>
      new Text({ text: '', style: { fontFamily: ['Consolas', 'Menlo', 'monospace'], fontSize: size, fontWeight: weight, fill: ink } });
    this.clock = text(30, '400');
    this.info = text(24, '400');
    this.beat = text(96, '700');
    this.clock.position.set(770, 1833);
    this.info.position.set(50, 62);
    this.beat.anchor.set(0.5);
    this.beat.position.set(layout.ring.cx, layout.ring.cy);
    const midis = a.notes.map((n) => n.midi);
    this.midiLo = midis.length ? Math.min(...midis) - 2 : 36;
    this.midiHi = Math.max(this.midiLo + 24, midis.length ? Math.max(...midis) + 2 : 84);
    this.envelope = Array.from({ length: 120 }, (_, i) => this.frame(((i + 0.5) / 120) * a.duration).rmsSmooth);
    if (media && layout.sky) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(layout.sky.w);
      canvas.height = Math.round(layout.sky.h);
      const sprite = new Sprite(Texture.from(canvas));
      sprite.setSize(layout.sky.w, layout.sky.h);
      sprite.position.set(layout.sky.x, layout.sky.y);
      this.strip = { sprite, ctx: canvas.getContext('2d')!, shown: -1 };
      this.view.addChild(sprite);
    }
    this.view.addChild(this.g, this.clock, this.info, this.beat);

    const small = (s: string, size = 15) => {
      const t = text(size, '400');
      t.text = s;
      this.view.addChild(t);
      return t;
    };
    for (const sec of a.sections) {
      const bars = a.downbeats.filter((d) => d >= sec.start - 0.05 && d < sec.end - 0.05);
      if (sec.start > 0.5) this.edits.push(bars[0] ?? sec.start);
      for (let i = 8; i < bars.length - 4; i += 8) this.edits.push(bars[i]);
    }
    const boxes = layout.panels.map((p) => p.box);
    this.editKinds = [layout.panels.map((p) => p.kind), ...this.edits.map((_, e) => kindsAfterEdit(script.layoutSeed, e + 1, boxes))];
    this.key = small(`${PITCH[a.key.tonic]} ${a.key.scale.toUpperCase()}${a.freeTime ? '' : `  ${a.beatsPerBar}/4`}`, 24);
    this.key.anchor.set(1, 0);
    this.key.position.set(1030, 62);
    this.titles = [layout.roll, ...layout.panels.map((p) => p.box)].map((b, i) => {
      const t = small(i ? TITLES[layout.panels[i - 1].kind] : 'PIANO ROLL');
      if (i) t.position.set(b.x + 8, b.y + 6); else { t.anchor.set(1, 0); t.position.set(b.x + b.w - 8, b.y + 6); }
      return t;
    });
    for (let m = Math.ceil(this.midiLo / 12) * 12; m < this.midiHi; m += 12) this.octaves.push({ text: small(`C${m / 12 - 1}`, 13), midi: m });
    this.bars = Array.from({ length: 12 }, () => small('', 13));
    // Beat numbers around the rings, and which colour is which part in the free corners of their square.
    const { cx, cy, box } = layout.ring, half = box.w / 2;
    if (!a.freeTime) this.dial = Array.from({ length: a.beatsPerBar }, (_, k) => {
      const t = small(String(k + 1), 14), ang = (k / a.beatsPerBar) * TAU;
      t.anchor.set(0.5);
      t.position.set(cx + 0.965 * half * Math.sin(ang), cy - 0.965 * half * Math.cos(ang));
      return t;
    });
    this.legend = script.rings.map((r, i) => {
      const corner = Math.floor(i / 2), right = corner % 2 === 1, bottom = corner >= 2, line = i % 2;
      const t = small(r.role.toUpperCase(), 13), y = bottom ? box.y + box.h - 22 - (1 - line) * 18 : box.y + 4 + line * 18;
      t.anchor.set(right ? 1 : 0, 0);
      t.position.set(right ? box.x + box.w - 4 : box.x + 18, y);
      return { text: t, x: right ? box.x + box.w - 4 - t.width - 15 : box.x + 4, y: y + 3, color: parseInt(script.palette.rings[i].slice(1), 16) };
    });
  }

  /** Captions, scale marks and the legend; `show(i)` fades them in with their panels. */
  private marks(t: number, c: Ink, show: (i: number) => number): void {
    const { g, a, layout } = this;
    this.titles.forEach((x, i) => {
      x.alpha = 0.75 * show(i + 1);
      if (i) g.rect(x.x - 4, x.y - 2, x.width + 8, x.height + 4).fill({ color: 0xffffff, alpha: 0.55 * show(i + 1) }); // readable over busy drawings
    });
    const b = layout.roll, rows = this.midiHi - this.midiLo;
    for (const o of this.octaves) {
      o.text.position.set(b.x + 6, b.y + b.h - (o.midi - this.midiLo + 1) * (b.h / rows) - 15);
      o.text.alpha = 0.6 * show(1);
    }
    const seconds = (ROLL_SECONDS * b.w) / 980, from = t - seconds * ROLL_HEAD;
    let used = 0;
    a.downbeats.forEach((d, i) => {
      if (d < from || d > from + seconds - 0.2 || used >= this.bars.length) return;
      const x = this.bars[used++];
      this.set(x, String(i + 1));
      x.position.set(b.x + ((d - from) / seconds) * b.w + 4, b.y + 4);
      x.alpha = 0.6 * show(1);
    });
    for (let i = used; i < this.bars.length; i++) this.bars[i].alpha = 0;
    const arrive = easeOut((t - this.script.rings[0].visibleFrom) / 0.8), { cx, cy, box } = layout.ring, half = box.w / 2;
    this.dial.forEach((x, k) => {
      x.alpha = 0.7 * arrive;
      const ang = (k / this.dial.length) * TAU;
      g.moveTo(cx + 0.9 * half * Math.sin(ang), cy - 0.9 * half * Math.cos(ang)).lineTo(cx + 0.935 * half * Math.sin(ang), cy - 0.935 * half * Math.cos(ang));
    });
    if (this.dial.length) g.stroke({ width: 2, color: c.ink, alpha: 0.6 * arrive });
    for (const l of this.legend) {
      l.text.alpha = 0.75 * arrive;
      g.rect(l.x, l.y, 10, 10).fill({ color: l.color, alpha: arrive });
    }
  }

  draw(t: number, c: Ink, beatScale: number): void {
    const { a, g, layout } = this;
    g.clear();
    const show = (i: number) => easeOut((t - i * 0.2) / 1.2); // panels appear one after another
    if (layout.sky) (this.strip ? this.picture : this.sky).call(this, layout.sky, t, c, show(0));
    this.roll(layout.roll, t, c, show(1));
    const edit = upperBound(this.edits, t, (x) => x), since = edit ? t - this.edits[edit - 1] : 99, kinds = this.editKinds[edit];
    this.frameBox(layout.roll, c, show(1));
    layout.panels.forEach(({ box }, i) => {
      const alpha = show(i + 2) * easeOut(since / 0.25 + 0.15); // a quick fade on each cut
      if (alpha <= 0) return;
      this.frameBox(box, c, show(i + 2));
      this.draws[kinds[i]].call(this, box, t, c, alpha);
      if (i + 1 < this.titles.length) this.set(this.titles[i + 1], TITLES[kinds[i]]);
    });
    this.marks(t, c, show);

    const p = clamp(t / a.duration), N = 46;
    g.rect(50, 1848, 690, 4).fill({ color: c.ink, alpha: 0.15 });
    for (let i = 0; i < N * p; i++) { // progress in the theme's gradient
      g.rect(50 + (i / N) * 690, 1846, Math.min(690 / N + 0.5, 690 * p - (i / N) * 690), 8).fill(this.themed(i / N, c, 0.48));
    }
    const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    this.set(this.clock, `${mmss(Math.min(t, a.duration))} / ${mmss(a.duration)}`);
    const sec = a.sections[Math.max(0, upperBound(a.sections, t, (s) => s.start) - 1)];
    this.set(this.info, `${a.freeTime ? 'FREE TIME' : `${Math.round(a.bpm)} BPM`}   ${sec.label.toUpperCase()}`);
    const bar = barPosition(a.downbeats, t);
    this.set(this.beat, a.freeTime ? '' : String(Math.floor((bar - Math.floor(bar)) * a.beatsPerBar + 1e-6) + 1));
    this.beat.scale.set(layout.ring.scale * beatScale);
    this.beat.alpha = easeOut((t - this.script.rings[0].visibleFrom) / 0.8); // arrives with the innermost ring
  }

  /** Textures owned by this song's panels. */
  textures(): Texture[] { return this.strip ? [this.strip.sprite.texture] : []; }

  private set(x: Text, s: string): void { if (x.text !== s) x.text = s; }

  private frame(t: number) {
    const { frames, frameHop } = this.a;
    return frames[clamp(Math.round(t / frameHop), 0, frames.length - 1)];
  }
  /** Colour at position k (0–1) of the theme's gradient. */
  private themed(k: number, c: Ink, l: number): number {
    return hsl(themeHue(this.script.theme, k) + c.hue, 0.72 * vividness(this.script.theme), l);
  }
  private note(midi: number, c: Ink): number {
    return noteColor((midi % 12) as PitchClass, this.script.theme, c.hue);
  }
  /** Notes sounding within [from, to]; scans back far enough for long notes. */
  private notes(from: number, to: number) {
    const { notes } = this.a, out = [];
    for (let i = upperBound(notes, to, (n) => n.start) - 1; i >= 0 && notes[i].start > from - 6; i--) if (notes[i].end >= from) out.push(notes[i]);
    return out;
  }
  /** The page's frame style for one panel. */
  private frameBox(b: Box, c: Ink, alpha: number): void {
    const { g } = this;
    if (this.layout.frame === 'line') g.rect(b.x, b.y, b.w, b.h).stroke({ width: HAIR, color: c.ink, alpha: 0.22 * alpha });
    else if (this.layout.frame === 'card') g.roundRect(b.x, b.y, b.w, b.h, 6).fill({ color: 0xffffff, alpha: 0.5 * alpha });
    else if (this.layout.frame === 'corners') {
      const k = Math.min(18, b.w / 4, b.h / 4);
      for (const [x, y, dx, dy] of [[b.x, b.y, 1, 1], [b.x + b.w, b.y, -1, 1], [b.x, b.y + b.h, 1, -1], [b.x + b.w, b.y + b.h, -1, -1]]) {
        g.moveTo(x + dx * k, y).lineTo(x, y).lineTo(x, y + dy * k);
      }
      g.stroke({ width: 2, color: c.ink, alpha: 0.5 * alpha });
    }
  }

  // ───── panels ─────

  /** The user's image, scaled to fill its box and cropped where it overflows. Which frame shows depends on t alone. */
  private picture(b: Box, t: number, c: Ink, alpha: number): void {
    const { frames, duration } = this.media!, { sprite, ctx } = this.strip!, at = Math.max(0, t) % duration;
    const i = Math.min(frames.length - 1, upperBound(frames, at, (f) => f.end));
    if (i !== this.strip!.shown) {
      const { image } = frames[i], { width, height } = ctx.canvas, k = Math.max(width / image.width, height / image.height);
      ctx.clearRect(0, 0, width, height);
      // Tall pictures keep their upper part, where faces usually are; the rest stay centred.
      const top = image.height * k > height * 1.05 && image.height > image.width ? 0.25 : 0.5;
      ctx.drawImage(image, (width - image.width * k) / 2, (height - image.height * k) * top, image.width * k, image.height * k);
      sprite.texture.source.update();
      this.strip!.shown = i;
    }
    sprite.alpha = alpha;
  }

  /** Sky strip: drifting clouds, a horizon that follows loudness, and kick ripples. */
  private sky(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a, script } = this, f = this.frame(t), bands = 54, horizon = 0.72 - 0.1 * f.rmsSmooth;
    for (let i = 0; i < bands; i++) {
      const u = i / bands;
      const color = u < horizon ? this.themed(0.5 * (u / horizon), c, 0.72 + 0.2 * (u / horizon)) : this.themed(0.6 + 0.4 * ((u - horizon) / (1 - horizon)), c, 0.8 - 0.25 * ((u - horizon) / (1 - horizon)));
      g.rect(b.x, b.y + u * b.h, b.w, Math.min(b.h / bands + 1, b.h * (1 - u))).fill({ color, alpha });
    }
    for (let i = 0; i < 9; i++) {
      const r = 14 + 22 * hash(script.seed, i, 5), span = b.w + 2 * r;
      const x = b.x - r + ((hash(script.seed, i, 6) * span + t * (3 + 6 * hash(script.seed, i, 7))) % span);
      const y = b.y + b.h * (horizon - 0.05 - 0.09 * hash(script.seed, i, 8));
      const x0 = Math.max(b.x, x - r), x1 = Math.min(b.x + b.w, x + r); // clouds are clipped to the strip
      if (x1 > x0) g.roundRect(x0, y, x1 - x0, r * 0.7, Math.min(r * 0.35, (x1 - x0) / 2)).fill({ color: 0xffffff, alpha: 0.55 * alpha });
    }
    const low = a.bands.low;
    for (let i = upperBound(low, t, (o) => o.time) - 1; i >= 0 && t - low[i].time < 1.4; i--) {
      const u = (t - low[i].time) / 1.4;
      g.circle(b.x + b.w / 2, b.y + 150, 8 + (b.w / 2 - 10) * easeOut(u)).stroke({ width: 2, color: 0xffffff, alpha: (1 - u) * low[i].strength * alpha });
    }
    for (const s of a.sections) g.moveTo(b.x, b.y + (s.start / a.duration) * b.h).lineTo(b.x + 10, b.y + (s.start / a.duration) * b.h);
    g.stroke({ width: 2, color: c.ink, alpha: 0.6 * alpha });
    g.circle(b.x + 6, b.y + clamp(t / a.duration) * b.h, 5).fill({ color: c.ink, alpha });
  }

  private roll(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a } = this, rows = this.midiHi - this.midiLo, seconds = (ROLL_SECONDS * b.w) / 980;
    const from = t - seconds * ROLL_HEAD, X = (s: number) => b.x + ((s - from) / seconds) * b.w;
    const rowH = b.h / rows, Y = (m: number) => b.y + b.h - (m - this.midiLo + 1) * rowH;
    for (let m = this.midiLo; m < this.midiHi; m++) if ([1, 3, 6, 8, 10].includes(m % 12)) g.rect(b.x, Y(m), b.w, rowH);
    g.fill({ color: c.ink, alpha: 0.07 * alpha });
    for (const d of a.beats) if (d > from && d < from + seconds) g.moveTo(X(d), b.y).lineTo(X(d), b.y + b.h);
    g.stroke({ width: 1, color: c.ink, alpha: 0.1 * alpha });
    for (const d of a.downbeats) if (d > from && d < from + seconds) g.moveTo(X(d), b.y).lineTo(X(d), b.y + b.h);
    g.stroke({ width: HAIR, color: c.ink, alpha: 0.35 * alpha });
    for (const n of this.notes(from, from + seconds)) {
      const x0 = Math.max(b.x, X(n.start)), x1 = Math.min(b.x + b.w, X(n.end)), on = n.start <= t && n.end > t;
      if (x1 <= x0) continue;
      const h = Math.max(4, rowH) + (on ? 4 : 0);
      g.rect(x0, Y(n.midi) - (h - rowH) / 2, Math.max(3, x1 - x0), h)
        .fill({ color: this.note(n.midi, c), alpha: alpha * (on ? 1 : n.end <= t ? 0.35 : 0.65) });
    }
    g.rect(b.x + b.w * ROLL_HEAD - 2, b.y - 8, 4, b.h + 16).fill({ color: c.ink, alpha });
  }

  /** Each note is a star placed by pitch; consecutive notes are joined. */
  private constellation(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a } = this, pts: { x: number; y: number; r: number; age: number; midi: number }[] = [];
    const m = 26, k = Math.min(1, b.w / 250);
    for (let i = upperBound(a.notes, t, (n) => n.start) - 1; i >= 0 && pts.length < 26 && t - a.notes[i].start < 6; i--) {
      const n = a.notes[i], age = t - n.start, p = (n.midi - this.midiLo) / (this.midiHi - this.midiLo);
      pts.push({
        x: b.x + m + (b.w - 2 * m) * hash(n.midi, 3, i % 3) + 4 * Math.sin(t + n.midi),
        y: b.y + m + (b.h - 2 * m) * clamp(1 - p + 0.25 * (hash(n.midi, 9, i % 3) - 0.5)),
        r: k * (4 + 7 * n.velocity) * (1 + 0.8 * (1 - easeOut(age / 0.25))), age, midi: n.midi,
      });
    }
    pts.forEach((p, i) => {
      const q = pts[i + 1];
      if (q) g.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ width: HAIR, color: c.main, alpha: alpha * 0.55 * (1 - p.age / 6) });
    });
    for (const p of pts) {
      const v = alpha * (1 - p.age / 6);
      g.circle(p.x, p.y, p.r).fill({ color: this.note(p.midi, c), alpha: v });
      if (p.age < 0.4) g.circle(p.x, p.y, p.r + 4 + 10 * p.age).stroke({ width: 2, color: c.ink, alpha: v });
      g.circle(p.x + p.r + 4, p.y - 4, 2).fill({ color: c.ink, alpha: v });
    }
  }

  /** Spectrum history as stacked ridgelines, newest in front. */
  private ridges(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, rows = 18, peak = b.h * 0.26;
    for (let r = rows - 1; r >= 0; r--) {
      const k = Math.floor(t * 12) - r; // rows step 12×/s so they stay put while scrolling
      if (k < 0) continue;
      const spec = this.frame(k / 12).spec;
      const base = b.y + b.h - ((r + (t * 12 - Math.floor(t * 12))) / rows) * (b.h - peak);
      spec.forEach((v, i) => {
        const x = b.x + (i / (spec.length - 1)) * b.w, y = base - v * peak;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.stroke({ width: HAIR, color: this.themed(r / rows, c, 0.45), alpha: alpha * 0.9 * (1 - r / rows) });
    }
  }

  /** One bundle per ring: it swells where that ring was hit during the last 4 s. */
  private strands(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, script } = this, n = script.rings.length, N = 44;
    script.rings.forEach((ring, k) => {
      const cy = b.y + ((k + 0.5) / n) * b.h, env = new Float32Array(N + 1);
      for (let i = upperBound(ring.hits, t, (h) => h.time) - 1; i >= 0 && ring.hits[i].time > t - 4.6; i--) {
        const h = ring.hits[i];
        for (let j = 0; j <= N; j++) {
          const dt = t - 4 + (j / N) * 4 - h.time;
          if (dt >= 0 && dt < 0.6) env[j] = Math.max(env[j], h.strength * Math.exp(-dt * 6));
        }
      }
      for (let s = 0; s < 4; s++) {
        for (let j = 0; j <= N; j++) {
          const x = b.x + (j / N) * (b.w - 14), y = cy + Math.sin(j * 0.9 + s * 1.6 + t * 1.5) * (1.5 + env[j] * (b.h / n) * 0.42) * (1 - s * 0.12);
          if (j) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.stroke({ width: 1.2, color: s < 2 ? this.themed(n > 1 ? k / (n - 1) : 0, c, 0.45) : c.ink, alpha: alpha * (s < 2 ? 0.8 : 0.35) });
      }
      g.circle(b.x + b.w - 8, cy, 3 + 4 * env[N]).fill({ color: env[N] > 0.4 ? c.main : c.ink, alpha });
    });
  }

  private waveform(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, n = Math.round(b.w / 3.2), seconds = b.w / 52, cy = b.y + b.h / 2, step = seconds / n;
    const k0 = Math.floor(t / step); // bars are fixed in song time and scroll past the head
    for (const past of [true, false]) {
      for (let i = -Math.ceil(n / 2); i < n / 2; i++) {
        const s = (k0 + i) * step, x = b.x + b.w / 2 + ((s - t) / seconds) * b.w;
        if (s < 0 || s > this.a.duration || s <= t !== past || x < b.x || x > b.x + b.w - 2) continue;
        const h = 2 + this.frame(s).rms * (b.h - 40);
        g.rect(x, cy - h / 2, 1.8, h);
      }
      g.fill({ color: past ? c.ink : c.main, alpha: alpha * (past ? 0.75 : 0.5) });
    }
    g.moveTo(b.x + b.w / 2, b.y).lineTo(b.x + b.w / 2, b.y + b.h).stroke({ width: HAIR, color: c.main, alpha });
  }

  private spectrum(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, spec = this.frame(t).spec, w = b.w / spec.length;
    spec.forEach((v, i) => g.rect(b.x + i * w + 1.5, b.y + b.h - v * (b.h - 20), w - 3, v * (b.h - 20))
      .fill({ color: this.themed(i / spec.length, c, 0.46), alpha: 0.9 * alpha }));
    for (let i = 1; i < 4; i++) g.moveTo(b.x, b.y + (i / 4) * b.h).lineTo(b.x + b.w, b.y + (i / 4) * b.h);
    g.stroke({ width: 1, color: c.ink, alpha: 0.1 * alpha });
  }

  /** Twelve pitch classes around a circle, in fifths. */
  private radar(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.min(b.w, b.h) / 2 - 6, chroma = this.frame(t).chroma;
    for (const r of [1, 0.66, 0.33]) g.circle(cx, cy, R * r);
    g.stroke({ width: 1, color: c.ink, alpha: 0.2 * alpha });
    const pts: number[] = [];
    for (let k = 0; k < 12; k++) {
      const v = clamp(chroma[(k * 7) % 12]), ang = (k / 12) * TAU;
      pts.push(cx + Math.sin(ang) * R * (0.1 + 0.9 * v), cy - Math.cos(ang) * R * (0.1 + 0.9 * v));
      g.moveTo(cx, cy).lineTo(cx + Math.sin(ang) * R, cy - Math.cos(ang) * R);
    }
    g.stroke({ width: 1, color: c.ink, alpha: 0.14 * alpha });
    g.poly(pts).fill({ color: c.sky, alpha: 0.5 * alpha }).stroke({ width: 2, color: c.main, alpha });
  }

  /** Spectrogram of the last seconds as square cells. */
  private heatmap(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, rows = 12, cell = b.h / rows, cols = Math.floor(b.w / cell), k0 = Math.floor(t * 8), LEVELS = 5;
    const level: number[][] = Array.from({ length: LEVELS }, () => []);
    for (let x = 0; x < cols; x++) {
      const k = k0 - (cols - 1 - x);
      if (k < 0) continue;
      const spec = this.frame(k / 8).spec;
      for (let y = 0; y < rows; y++) {
        const v = Math.max(spec[y * 2], spec[y * 2 + 1]), l = Math.min(LEVELS - 1, Math.floor(v * LEVELS));
        if (v > 0.06) level[l].push(b.x + x * cell, b.y + (rows - 1 - y) * cell);
      }
    }
    level.forEach((cells, l) => {
      for (let i = 0; i < cells.length; i += 2) g.rect(cells[i] + 1, cells[i + 1] + 1, cell - 2, cell - 2);
      if (cells.length) g.fill({ color: this.themed(l / (LEVELS - 1), c, 0.62 - 0.2 * (l / LEVELS)), alpha: alpha * (0.2 + (0.75 * l) / (LEVELS - 1)) });
    });
  }

  /** The current bar as a step sequencer, one row per ring. */
  private steps(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a, script } = this, cols = a.beatsPerBar * 4, rows = script.rings.length;
    const bar = Math.floor(barPosition(a.downbeats, t)), t0 = timeAtBar(a.downbeats, bar), t1 = timeAtBar(a.downbeats, bar + 1);
    const cw = b.w / cols, ch = b.h / rows, now = Math.floor(((t - t0) / (t1 - t0)) * cols);
    script.rings.forEach((ring, r) => {
      const lit = new Set<number>();
      for (let i = upperBound(ring.hits, t, (h) => h.time) - 1; i >= 0 && ring.hits[i].time >= t0 - 0.03; i--) {
        lit.add(Math.min(cols - 1, Math.max(0, Math.round(((ring.hits[i].time - t0) / (t1 - t0)) * cols))));
      }
      for (let i = 0; i < cols; i++) {
        g.rect(b.x + i * cw + 2, b.y + r * ch + 2, cw - 4, ch - 4)
          .fill(lit.has(i) ? { color: this.themed(rows > 1 ? r / (rows - 1) : 0, c, 0.5), alpha } : { color: c.ink, alpha: (i % 4 ? 0.06 : 0.12) * alpha });
      }
    });
    g.rect(b.x + now * cw, b.y, cw, b.h).stroke({ width: 2, color: c.ink, alpha: 0.8 * alpha });
  }

  /** Two piano octaves; sounding notes light up. */
  private keyboard(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, on = new Map<number, number>();
    for (const n of this.notes(t, t)) on.set(n.midi % 24, Math.max(on.get(n.midi % 24) ?? 0, n.velocity));
    const WHITE = [0, 2, 4, 5, 7, 9, 11], BLACK = [[1, 0], [3, 1], [6, 3], [8, 4], [10, 5]], w = b.w / 14, h = Math.min(b.h, w * 5.5), y = b.y + (b.h - h) / 2;
    for (let o = 0; o < 2; o++) WHITE.forEach((pc, i) => {
      const v = on.get(o * 12 + pc);
      g.rect(b.x + (o * 7 + i) * w, y, w, h).fill(v ? { color: this.note(pc, c), alpha } : { color: 0xffffff, alpha: 0.55 * alpha })
        .stroke({ width: HAIR, color: c.ink, alpha: 0.35 * alpha });
    });
    for (let o = 0; o < 2; o++) for (const [pc, after] of BLACK) {
      g.rect(b.x + (o * 7 + after + 1) * w - w * 0.3, y, w * 0.6, h * 0.6)
        .fill({ color: on.has(o * 12 + pc) ? this.note(pc, c) : c.ink, alpha });
    }
  }

  /** Loudness of the whole song with its sections and the current position. */
  private energy(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a, envelope } = this, n = envelope.length, p = clamp(t / a.duration);
    for (const s of a.sections) {
      const x = b.x + (s.start / a.duration) * b.w;
      if (s.label === 'drop') g.rect(x, b.y, ((s.end - s.start) / a.duration) * b.w, b.h).fill({ color: c.sky, alpha: 0.25 * alpha });
      g.moveTo(x, b.y).lineTo(x, b.y + b.h).stroke({ width: 1, color: c.ink, alpha: 0.18 * alpha });
    }
    envelope.forEach((v, i) => {
      const h = 2 + v * (b.h - 24);
      g.rect(b.x + (i / n) * b.w, b.y + b.h - h, b.w / n - 0.8, h).fill({ color: this.themed(i / n, c, 0.48), alpha: alpha * (i / n <= p ? 0.95 : 0.3) });
    });
    g.moveTo(b.x + p * b.w, b.y).lineTo(b.x + p * b.w, b.y + b.h).stroke({ width: 2, color: c.ink, alpha });
  }

  /** Every drum hit releases a bubble. */
  private bubbles(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a } = this, LIFE = 2.6;
    (['low', 'mid', 'high'] as const).forEach((band, k) => {
      const on = a.bands[band];
      for (let i = upperBound(on, t, (o) => o.time) - 1; i >= 0 && t - on[i].time < LIFE; i--) {
        const u = (t - on[i].time) / LIFE, r = Math.min(b.w, b.h) * [0.11, 0.07, 0.035][k] * (0.5 + 0.5 * on[i].strength) * easeOut(u * 6);
        const x = b.x + r + (b.w - 2 * r) * clamp(hash(i, k, 17) + 0.04 * Math.sin(t * 2 + i)), y = b.y + b.h - r - (b.h - 2 * r) * u;
        g.circle(x, y, r).fill({ color: this.themed(k / 2, c, 0.6), alpha: 0.35 * (1 - u) * alpha }).stroke({ width: HAIR, color: this.themed(k / 2, c, 0.42), alpha: (1 - u) * alpha });
      }
    });
  }

  /** The lead line: the highest strong note over the last 5 s, as sung pitch would be drawn. */
  private contour(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, from = t - 5, X = (s: number) => b.x + clamp((s - from) / 5) * b.w;
    const Y = (m: number) => b.y + b.h - 12 - ((m - this.midiLo) / (this.midiHi - this.midiLo)) * (b.h - 24);
    for (let i = 0; i <= 4; i++) g.moveTo(b.x, b.y + (i / 4) * b.h).lineTo(b.x + b.w, b.y + (i / 4) * b.h);
    g.stroke({ width: 1, color: c.ink, alpha: 0.1 * alpha });
    const all = this.notes(from, t).filter((n) => n.midi >= 55).sort((p, q) => p.start - q.start);
    const lead = all.filter((n) => !all.some((o) => o.midi > n.midi && o.velocity > 0.6 * n.velocity && o.start <= n.start + 0.02 && o.end > n.start + 0.05));
    lead.forEach((n, i) => {
      const x0 = X(n.start), x1 = X(Math.min(n.end, t, lead[i + 1]?.start ?? t));
      g.moveTo(x0, Y(n.midi)).lineTo(Math.max(x0, x1), Y(n.midi)).stroke({ width: 3 + 6 * n.velocity, color: this.note(n.midi, c), alpha, cap: 'round' });
      const next = lead[i + 1];
      if (next) g.moveTo(x1, Y(n.midi)).lineTo(X(next.start), Y(next.midi)).stroke({ width: HAIR, color: c.main, alpha: 0.5 * alpha });
    });
    const now = lead.findLast((n) => n.end > t);
    if (now) g.circle(b.x + b.w - 7, Y(now.midi), 7).fill({ color: c.ink, alpha });
  }

  // ───── added panels ─────

  /** Oscilloscope of the sounding notes: their sines summed, slowed down so the shape can be read. */
  private scope(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, cy = b.y + b.h / 2, on = this.notes(t, t), N = 140;
    g.moveTo(b.x, cy).lineTo(b.x + b.w, cy).moveTo(b.x + b.w / 2, b.y).lineTo(b.x + b.w / 2, b.y + b.h);
    g.stroke({ width: 1, color: c.ink, alpha: 0.15 * alpha });
    const total = on.reduce((s, n) => s + n.velocity, 0) || 1;
    for (const [lag, a] of [[0.12, 0.25], [0, 1]]) { // a fainter trace a moment older, like phosphor
      for (let i = 0; i <= N; i++) {
        const x = i / N;
        let v = 0;
        for (const n of on) v += n.velocity * Math.sin(TAU * (2 ** ((n.midi - this.midiLo) / 12) * 1.5 * x + (t - lag) * 2.2));
        const y = cy - (v / total) * (b.h / 2 - 8) * Math.min(1, on.length);
        if (i) g.lineTo(b.x + x * b.w, y); else g.moveTo(b.x, y);
      }
      g.stroke({ width: 2, color: c.main, alpha: alpha * a });
    }
  }

  /** The two strongest pitch classes drawn against each other: steady figures for consonant intervals. */
  private vector(b: Box, t: number, c: Ink, alpha: number): void {
    const { g } = this, s = Math.min(b.w, b.h) / 2 - 8, cx = b.x + b.w / 2, cy = b.y + b.h / 2, chroma = this.frame(t).chroma;
    const [p, q] = chroma.map((v, i) => ({ v, i })).sort((x, y) => y.v - x.v);
    g.moveTo(cx - s, cy - s).lineTo(cx + s, cy + s).moveTo(cx - s, cy + s).lineTo(cx + s, cy - s);
    g.stroke({ width: 1, color: c.ink, alpha: 0.15 * alpha });
    g.rect(cx - s, cy - s, 2 * s, 2 * s).stroke({ width: HAIR, color: c.ink, alpha: 0.22 * alpha });
    const ratio = 2 ** ((((q.i - p.i) % 12) + 12) % 12 / 12), ax = s * clamp(p.v), ay = s * clamp(q.v), N = 220;
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * TAU * 4, x = cx + ax * Math.sin(u + t * 0.7), y = cy - ay * Math.sin(u * ratio);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke({ width: 1.4, color: this.note(p.i, c), alpha: 0.9 * alpha });
  }

  /** One LED meter per ring with a falling peak marker. */
  private meters(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, script } = this, n = script.rings.length, SEG = 18, w = (b.w - 8 * (n - 1)) / n, sh = b.h / SEG;
    script.rings.forEach((ring, k) => {
      let level = 0, peak = 0;
      for (let i = upperBound(ring.hits, t, (h) => h.time) - 1; i >= 0 && t - ring.hits[i].time < 1.5; i--) {
        const age = t - ring.hits[i].time;
        level = Math.max(level, ring.hits[i].strength * Math.exp(-age * 5));
        peak = Math.max(peak, ring.hits[i].strength - Math.max(0, age - 0.6) * 0.8);
      }
      const x = b.x + k * (w + 8), color = this.themed(n > 1 ? k / (n - 1) : 0, c, 0.5);
      for (let s = 0; s < SEG; s++) {
        const lit = s < level * SEG;
        g.rect(x, b.y + b.h - (s + 1) * sh + 1.5, w, sh - 3).fill(lit ? { color: s > SEG * 0.8 ? c.ink : color, alpha } : { color: c.ink, alpha: 0.07 * alpha });
      }
      if (peak > 0.05) g.rect(x, b.y + b.h - Math.ceil(peak * SEG) * sh + 1.5, w, 3).fill({ color: c.ink, alpha });
    });
  }

  /** Circle of fifths as a ring of sectors lit by the chroma; the key's tonic is marked. */
  private wheel(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, a } = this, cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.min(b.w, b.h) / 2 - 6, r = R * 0.55, chroma = this.frame(t).chroma;
    for (let k = 0; k < 12; k++) {
      const pc = (k * 7) % 12, a0 = (k / 12) * TAU - Math.PI / 2 - TAU / 24 + 0.03, a1 = a0 + TAU / 12 - 0.06, v = clamp(chroma[pc]);
      g.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0)).arc(cx, cy, R * (0.75 + 0.25 * v), a0, a1).arc(cx, cy, r, a1, a0, true)
        .fill({ color: this.note(pc, c), alpha: alpha * (0.12 + 0.85 * v) });
      if (pc === a.key.tonic) g.circle(cx + (r - 9) * Math.cos(a0 + TAU / 24), cy + (r - 9) * Math.sin(a0 + TAU / 24), 3.5).fill({ color: c.ink, alpha });
    }
    g.circle(cx, cy, r - 18).stroke({ width: 1, color: c.ink, alpha: 0.2 * alpha });
  }

  /** Upcoming hits run down lanes toward the line where they sound, in perspective. */
  private runway(b: Box, t: number, c: Ink, alpha: number): void {
    const { g, script } = this, n = script.rings.length, AHEAD = 2.2, top = b.y + 10, line = b.y + b.h - 16, cx = b.x + b.w / 2;
    const lane = (k: number, depth: number) => cx + ((k + 0.5) / n - 0.5) * b.w * (0.25 + 0.75 * depth); // depth 1 = near
    for (let k = 0; k <= n; k++) g.moveTo(lane(k - 0.5, 0), top).lineTo(lane(k - 0.5, 1), line);
    g.stroke({ width: 1, color: c.ink, alpha: 0.15 * alpha });
    g.moveTo(b.x, line).lineTo(b.x + b.w, line).stroke({ width: 2, color: c.ink, alpha: 0.6 * alpha });
    script.rings.forEach((ring, k) => {
      const color = this.themed(n > 1 ? k / (n - 1) : 0, c, 0.5);
      for (let i = upperBound(ring.hits, t - 0.25, (h) => h.time); i < ring.hits.length && ring.hits[i].time < t + AHEAD; i++) {
        const dt = ring.hits[i].time - t, depth = (1 - Math.max(0, dt) / AHEAD) ** 2;
        const y = top + (line - top) * depth, size = (3 + 7 * depth) * (0.6 + 0.6 * ring.hits[i].strength);
        if (dt < 0) g.circle(lane(k, 1), line, size + 40 * -dt).stroke({ width: 2, color, alpha: alpha * (1 + 4 * dt) });
        else g.circle(lane(k, depth), y, size).fill({ color, alpha: alpha * (0.3 + 0.7 * depth) });
      }
    });
  }
}
