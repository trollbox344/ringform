import { type Application, Container, Graphics, Particle, ParticleContainer, Sprite, type Texture, TilingSprite } from 'pixi.js';
import { clamp, upperBound } from '../analysis/stats';
import { barPosition, timeAtBar } from '../director/grid';
import { hsl, noteColor, toHsl } from '../director/palette';
import type { Media } from '../ui/media';
import type { AnalysisResult, RingSpec, SceneScript, Section, StylePreset, TimelineEvent } from '../types';
import { easeInOut, easeOut, hash } from './easing';
import { Panels } from './Panels';
import { makeLayout } from './layout';
import { gradientTexture, makeTextures } from './textures';

const W = 1080, H = 1920, TAU = Math.PI * 2;
const MAX_DOTS = 2000, MAX_SPARKS = 1500, MAX_TRAILS = 200, SPARK_LIFE = 0.7, DUST = 120;

let textures: ReturnType<typeof makeTextures> | undefined; // shared by every song

interface StyleParams { dot: number; fade: number; glow: number; sparks: number; square: boolean; spin: number; noise: number; vignette: number; dust: number; line: number }
/** Spec 6.1 table. */
const STYLES: Record<StylePreset, StyleParams> = {
  calm:      { dot: 11, fade: 3.0, glow: 0.45, sparks: 0,  square: false, spin: 0.25, noise: 0,    vignette: 0.3, dust: 0,    line: 2 },
  groove:    { dot: 15, fade: 2.0, glow: 0.7,  sparks: 4,  square: false, spin: 0.5,  noise: 0.04, vignette: 0.4, dust: 0,    line: 2.5 },
  energetic: { dot: 19, fade: 1.0, glow: 1.0,  sparks: 10, square: true,  spin: 1,    noise: 0.03, vignette: 0.4, dust: 0,    line: 3 },
  cinematic: { dot: 8,  fade: 3.5, glow: 1.1,  sparks: 1,  square: false, spin: 0.12, noise: 0.02, vignette: 1,   dust: DUST, line: 1.2 },
};

/** Draws the scene for any time t. Holds no state between frames: render(t) depends on t only. */
export class Renderer {
  private tex = (textures ??= makeTextures());
  private bg: Sprite;
  private noise = new TilingSprite({ texture: this.tex.noise, width: W, height: H });
  private world = new Container();
  private core = new Sprite(this.tex.glow);
  private lines = new Graphics();
  private trails = new Graphics();
  private glows: Pool;
  private dots: Pool;
  private sparks: Pool;
  private vignette = new Sprite(this.tex.vignette);
  private cover = new Graphics().rect(0, 0, W, H).fill(0xffffff); // fades the ending to the background
  private panels: Panels;
  private layout;
  private st: StyleParams;
  private colors: { bg: number; rings: number[]; accent: number; glow: number };
  private events: Record<'zoomPulse' | 'paletteShift', TimelineEvent[]>;

  constructor(private app: Application, private script: SceneScript, private a: AnalysisResult, media?: Media) {
    this.layout = makeLayout(script.layoutSeed, media?.aspect);
    // The rings are drawn small now; thicker dots and lines keep them legible.
    const k = Math.min(1.6, Math.sqrt(0.62 / this.layout.ring.scale)), style = STYLES[script.style];
    this.st = { ...style, dot: style.dot * k, line: style.line * k };
    const n = (s: string) => parseInt(s.slice(1), 16), p = script.palette;
    this.colors = { bg: n(p.background), rings: p.rings.map(n), accent: n(p.accent), glow: n(p.glow) };
    const of = (type: TimelineEvent['type']) => script.timeline.filter((e) => e.type === type);
    this.events = { zoomPulse: of('zoomPulse'), paletteShift: of('paletteShift') };

    this.glows = new Pool(this.tex.glow, MAX_DOTS);
    this.dots = new Pool(this.st.square ? this.tex.square : this.tex.circle, MAX_DOTS);
    this.sparks = new Pool(this.tex.glow, MAX_SPARKS + DUST);
    this.bg = new Sprite(gradientTexture(p.gradient));
    for (const s of [this.bg, this.vignette]) { s.width = W; s.height = H; }
    this.core.anchor.set(0.5);
    this.noise.tint = 0x000000;
    this.noise.alpha = this.st.noise;
    this.noise.visible = this.st.noise > 0;
    this.panels = new Panels(script, a, this.layout, this.colors.accent, media);
    this.cover.tint = this.colors.bg;
    this.world.addChild(this.core, this.lines, this.trails, this.glows.view, this.dots.view, this.sparks.view);
    app.stage.addChild(this.bg, this.noise, this.panels.view, this.world, this.vignette, this.cover);
  }

  render(t: number): void {
    const { a, st, script } = this;
    const f = this.features(t);
    const hue = this.hueShift(t);
    const brk = this.amount('break', t), build = this.buildRamp(t);
    const bar = barPosition(a.downbeats, t);
    const beatAge = t - (a.beats[upperBound(a.beats, t, (b) => b) - 1] ?? t - 9);
    const glow = st.glow * 0.85 * (1 + 0.6 * build); // constant in loudness and pitch: the page must not flicker

    let zoom = 1; // the spec's per-frame bass pulse and flux shake are left out on request: the rings must not tremble
    for (const e of this.events.zoomPulse) {
      const u = (t - e.time) / 0.4;
      if (u >= 0 && u < 1) zoom += 0.08 * Math.sin(Math.PI * Math.sqrt(u));
    }
    if (script.style === 'cinematic') {
      const i = this.sectionAt(t), s = a.sections[i];
      zoom *= 1 + 0.05 * (i % 2 ? 1 - easeInOut((t - s.start) / (s.end - s.start)) : easeInOut((t - s.start) / (s.end - s.start)));
    }
    this.world.scale.set(zoom * this.layout.ring.scale);
    this.world.position.set(this.layout.ring.cx, this.layout.ring.cy);
    this.panels.draw(t, {
      ink: this.colors.accent, main: this.shift(this.colors.rings[0], hue), sky: this.shift(this.colors.glow, hue), hue,
    }, 1 + 0.25 * Math.exp(-beatAge * 9));

    this.core.tint = this.shift(this.colors.glow, hue);
    this.core.width = this.core.height = 750;
    const arrive = easeOut((t - script.rings[0].visibleFrom) / 0.8); // nothing of the ring panel shows before its first ring
    this.core.alpha = 0.35 * glow * arrive;

    this.lines.clear();
    this.trails.clear();
    this.glows.begin();
    this.dots.begin();
    this.sparks.begin();
    this.drawOrnament(bar, hue, build, arrive);
    const sameSpeed = script.rings.every((r) => r.barsPerRevolution === script.rings[0].barsPerRevolution);
    script.rings.forEach((r, i) => this.drawRing(r, i, t, bar, { hue, brk, build, glow, rms: f.rms, beatAge, sameSpeed }));
    if (sameSpeed) this.drawBar(bar / script.rings[0].barsPerRevolution, arrive);
    this.drawDust(t, hue, f.rms);
    this.glows.end();
    this.dots.end();
    this.sparks.end();

    this.vignette.alpha = st.vignette * 0.05;
    this.cover.alpha = clamp((t - script.fade.start) / Math.max(0.01, script.fade.end - script.fade.start));
    this.app.render();
  }

  destroy(): void {
    const own = [this.bg.texture, ...this.panels.textures()]; // per song; the other textures are shared
    this.app.stage.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const x of own) x.destroy(true);
  }

  // ───── values at time t ─────

  private features(t: number) {
    const { frames, frameHop } = this.a;
    const x = clamp(t / frameHop, 0, frames.length - 1), i = Math.floor(x), k = x - i;
    const p = frames[i], q = frames[Math.min(i + 1, frames.length - 1)];
    const mix = (u: number, v: number) => u + (v - u) * k;
    return { rms: mix(p.rmsSmooth, q.rmsSmooth) };
  }

  private sectionAt(t: number): number {
    return Math.max(0, upperBound(this.a.sections, t, (s) => s.start) - 1);
  }

  /** 0→1→0 over a section kind, with 0.5 s edges. */
  private amount(label: Section['label'], t: number): number {
    let v = 0;
    for (const s of this.a.sections) if (s.label === label) v = Math.max(v, easeInOut((t - s.start) / 0.5) * easeInOut((s.end - t) / 0.5));
    return v;
  }

  private buildStart(s: Section): number {
    return Math.max(s.start, timeAtBar(this.a.downbeats, barPosition(this.a.downbeats, s.end) - 4));
  }
  private buildRamp(t: number): number {
    for (const s of this.a.sections) if (s.label === 'build' && t < s.end) {
      const from = this.buildStart(s);
      if (t > from) return (t - from) / (s.end - from);
    }
    return 0;
  }

  private hueShift(t: number): number {
    let v = 0;
    for (const e of this.events.paletteShift) if (t >= e.time) v += ((e.payload as { hue: number }).hue - v) * easeOut((t - e.time) / 0.4);
    return v;
  }
  private shift(c: number, hue: number): number {
    if (!hue) return c;
    const [h, s, l] = toHsl(c);
    return hsl(h + hue, s, l);
  }
  private lighten(c: number, d: number): number {
    const [h, s, l] = toHsl(c);
    return hsl(h, s, clamp(l + d, 0, 0.95));
  }

  private ringAlpha(r: RingSpec, t: number, brk: number): number {
    const exit = r.visibleTo < this.a.duration ? 1 - clamp((t - r.visibleTo) / 0.8) : 1;
    return easeOut((t - r.visibleFrom) / 0.8) * exit * (r.role === 'melody' ? 1 : 1 - 0.7 * brk);
  }

  // ───── layers ─────

  /**
   * Outer dashes carry the "rotation speed" effects of 6.1 / 6.6. The playheads themselves must stay
   * locked to the bar grid or dots would no longer light up on the beat.
   */
  private drawOrnament(bar: number, hue: number, build: number, alpha: number): void {
    let pos = this.script.style === 'calm' ? Math.floor(bar) + easeOut(bar - Math.floor(bar)) : bar;
    for (const s of this.a.sections) {
      const at = (x: number) => barPosition(this.a.downbeats, x);
      if (s.label === 'build') { // speed ramps 1→1.5, so the extra distance is its integral
        const from = at(this.buildStart(s)), len = Math.max(0.01, at(s.end) - from), u = clamp((bar - from) / len);
        pos += 0.25 * u * u * len;
      }
      if (s.label === 'drop' && this.script.style === 'energetic') pos += clamp(bar - at(s.start), 0, at(s.end) - at(s.start));
    }
    const rot = (pos * this.st.spin * Math.PI) / 4, R = 512, col = this.shift(this.colors.accent, hue);
    for (let i = 0; i < 48; i++) {
      const x = rot + (i / 48) * TAU, len = i % 4 ? 6 : 14;
      this.lines.moveTo(R * Math.sin(x), -R * Math.cos(x)).lineTo((R + len) * Math.sin(x), -(R + len) * Math.cos(x));
    }
    this.lines.stroke({ width: 2, color: col, alpha: (0.22 + 0.4 * build) * alpha });
  }

  private drawRing(r: RingSpec, index: number, t: number, bar: number, c: {
    hue: number; brk: number; build: number; glow: number; rms: number; beatAge: number; sameSpeed: boolean;
  }): void {
    const { st } = this;
    const alpha = this.ringAlpha(r, t, c.brk);
    if (alpha <= 0) return;
    const R = r.radius * easeOut((t - r.visibleFrom) / 0.8);
    const base = this.shift(this.colors.rings[index], c.hue);
    const bright = r.role === 'hat' ? 1 + 0.6 * c.build : 1;
    const g = this.lines;
    const at = (ang: number, rad: number): [number, number] => [rad * Math.sin(ang), -rad * Math.cos(ang)];

    g.circle(0, 0, R).stroke({ width: st.line * (0.7 + 0.9 * c.rms), color: base, alpha: clamp(0.4 * alpha * bright) });
    for (let i = 0; i < r.steps; i++) {
      const x = (i / r.steps) * TAU;
      g.moveTo(...at(x, R - 5)).lineTo(...at(x, R + 5));
    }
    g.stroke({ width: 1.5, color: base, alpha: 0.3 * alpha });

    const guide = r.guides[Math.min(this.sectionAt(t), r.guides.length - 1)];
    for (const s of guide.steps) g.circle(...at((s / r.steps) * TAU, R), st.dot * 0.75);
    if (guide.steps.length) g.fill({ color: base, alpha: 0.25 * alpha });

    const rev = bar / r.barsPerRevolution, head = (rev - Math.floor(rev)) * TAU;
    if (!c.sameSpeed) {
      for (let k = 0; k < 4; k++) {
        const to = head - k * 0.09 - Math.PI / 2;
        g.moveTo(R * Math.cos(to - 0.09), R * Math.sin(to - 0.09)).arc(0, 0, R, to - 0.09, to)
          .stroke({ width: 6, color: this.colors.accent, alpha: alpha * (0.9 - k * 0.22) });
      }
    }

    // Newest first, so the caps drop the oldest dots.
    const revSec = this.script.barDuration(t) * r.barsPerRevolution;
    const maxAge = st.fade * 4, cap = Math.floor(MAX_DOTS / this.script.rings.length);
    const bounce = this.script.style === 'groove' ? 1 + 0.15 * Math.exp(-c.beatAge * 10) : 1;
    let n = 0, trails = 0;
    for (let i = upperBound(r.hits, t, (h) => h.time) - 1; i >= 0 && n < cap; i--, n++) {
      const h = r.hits[i], age = t - h.time;
      if (age > maxAge) break;
      const held = Math.min(age, h.duration ?? 0), pop = 1 + 0.6 * (1 - easeOut(age / 0.12));
      let since = ((head - h.angle) / TAU) % 1; // revolutions since the playhead last crossed this dot
      if (since < 0) since += 1;
      const again = age > revSec * 0.5 ? 0.35 * Math.exp(-since * revSec * 5) * Math.exp(-age / (st.fade * 3)) : 0;
      const life = Math.exp(-Math.max(0, age - 0.12) / st.fade) * (1 - age / maxAge);
      const color = h.pitchClass === undefined ? base : noteColor(h.pitchClass, this.script.theme, c.hue);
      const size = st.dot * (0.6 + 0.7 * h.strength) * pop * bounce;
      const radius = R + (h.offset ?? 0), [x, y] = at(h.angle, radius);
      const vis = clamp((life + again) * alpha * bright * (0.55 + 0.45 * h.strength));
      const hot = age < 0.12 ? this.lighten(color, -0.25 * (1 - age / 0.12)) : color;
      this.dots.put(x, y, (size * 2) / 64, hot, vis, st.square ? h.angle : 0);
      this.glows.put(x, y, (size * 7) / 128, color, clamp(vis * c.glow * (0.35 + 0.65 * Math.exp(-age * 5))));
      if (h.duration && held > 0.03 && trails < MAX_TRAILS && vis > 0.03) {
        trails++;
        const a0 = h.angle - Math.PI / 2, a1 = a0 + Math.min((held / revSec) * TAU, TAU * 0.98);
        this.trails.moveTo(radius * Math.cos(a0), radius * Math.sin(a0)).arc(0, 0, radius, a0, a1)
          .stroke({ width: size * 0.5, color, alpha: vis * 0.45, cap: 'round' });
      }
      if (age < SPARK_LIFE && this.amount('break', h.time) < 0.5) {
        const count = Math.round(st.sparks * (0.4 + 0.6 * h.strength));
        for (let k = 0; k < count; k++) {
          const dir = hash(this.script.seed + index, i, k) * TAU, v = 90 + 260 * hash(this.script.seed, i, k + 99 * index + 50);
          const d = (v * (1 - Math.exp(-3 * age))) / 1.5;
          this.sparks.put(x + d * Math.sin(dir), y - d * Math.cos(dir), 0.16, color, (1 - age / SPARK_LIFE) ** 2 * 0.8 * alpha);
        }
      }
    }
  }

  private drawBar(rev: number, arrive: number): void {
    const x = (rev - Math.floor(rev)) * TAU, end = 70 + 430 * arrive;
    this.lines.moveTo(70 * Math.sin(x), -70 * Math.cos(x)).lineTo(end * Math.sin(x), -end * Math.cos(x))
      .stroke({ width: 3, color: this.colors.accent, alpha: 0.9 * arrive, cap: 'round' });
  }

  private drawDust(t: number, hue: number, rms: number): void {
    const s = this.script.seed, col = this.shift(this.colors.glow, hue);
    for (let i = 0; i < this.st.dust; i++) {
      const h = (k: number) => hash(s, i, k), wrap = (v: number, m: number) => ((v % m) + m) % m - m / 2;
      // Dust fills the whole frame, so screen positions are mapped into the (small, offset) ring space.
      const { cx, cy, scale } = this.layout.ring;
      const x = (wrap(h(1) * W + t * (h(2) - 0.5) * 30, W) + W / 2 - cx) / scale, y = (wrap(h(3) * H - t * (6 + 18 * h(4)), H) + H / 2 - cy) / scale;
      this.sparks.put(x, y, (0.05 + 0.09 * h(5)) / scale, col, (0.15 + 0.35 * h(6)) * (0.5 + 0.5 * rms) * (0.6 + 0.4 * Math.sin(t * 0.8 + h(7) * TAU)));
    }
  }
}

/** Fixed set of particles rewritten every frame; unused ones are hidden. */
class Pool {
  readonly view: ParticleContainer;
  private items: Particle[];
  private n = 0;
  private prev = 0;

  constructor(texture: Texture, size: number) {
    this.items = Array.from({ length: size }, () => new Particle({ texture, anchorX: 0.5, anchorY: 0.5, alpha: 0 }));
    this.view = new ParticleContainer({
      texture, particles: this.items,
      dynamicProperties: { vertex: true, position: true, rotation: true, color: true },
    });
    this.view.update(); // particles passed to the constructor do not upload their static buffer
  }
  begin(): void { this.prev = this.n; this.n = 0; }
  put(x: number, y: number, scale: number, tint: number, alpha: number, rotation = 0): void {
    if (this.n >= this.items.length) return;
    const p = this.items[this.n++];
    p.x = x; p.y = y; p.scaleX = p.scaleY = scale; p.tint = tint; p.alpha = alpha; p.rotation = rotation;
  }
  end(): void { for (let i = this.n; i < this.prev; i++) this.items[i].alpha = 0; }
}
