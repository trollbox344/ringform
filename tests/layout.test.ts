import { describe, expect, it } from 'vitest';
import { AREA, type Box, fitRatio, kindsAfterEdit, makeLayout, RING_REACH } from '../src/render/layout';

const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

describe('layout', () => {
  it('never overlaps, stays inside the frame and repeats no panel, for 400 seeds and any image shape', () => {
    for (let seed = 0; seed < 400; seed++) for (const aspect of [undefined, 0.1, 0.35, 0.5625, 0.62, 0.75, 0.89, 0.9, 1, 1.5, 1.78, 2.4, 3.2, 3.3, 8]) {
      const l = makeLayout(seed * 7919, aspect), boxes = [l.roll, ...(l.sky ? [l.sky] : []), ...l.panels.map((p) => p.box)];
      for (const [i, b] of boxes.entries()) {
        expect(b.x >= AREA.x - 0.01 && b.y >= AREA.y - 0.01 && b.x + b.w <= AREA.x + AREA.w + 0.01 && b.y + b.h <= AREA.y + AREA.h + 0.01, `seed ${seed} aspect ${aspect}`).toBe(true);
        expect(Math.min(b.w, b.h), `seed ${seed} aspect ${aspect}`).toBeGreaterThanOrEqual(100);
        for (const c of boxes.slice(i + 1)) expect(overlap(b, c), `seed ${seed} aspect ${aspect}`).toBe(false);
        const { cx, cy, scale } = l.ring; // distance from the ring centre to the box
        const d = Math.hypot(Math.max(b.x - cx, 0, cx - b.x - b.w), Math.max(b.y - cy, 0, cy - b.y - b.h));
        expect(d, `seed ${seed} aspect ${aspect}`).toBeGreaterThanOrEqual(RING_REACH * scale - 0.01);
      }
      const kinds = l.panels.map((p) => p.kind);
      expect(new Set(boxes).size).toBe(boxes.length);
      expect(l.panels.length + 2, `seed ${seed} aspect ${aspect}`).toBeGreaterThanOrEqual(5); // rings and roll count too
      expect(l.panels.length + 2, `seed ${seed} aspect ${aspect}`).toBeLessThanOrEqual(7);
      const used = boxes.reduce((s, b) => s + b.w * b.h, l.ring.box.w ** 2);
      expect(used / (AREA.w * AREA.h), `seed ${seed} aspect ${aspect}`).toBeGreaterThan(0.6); // some white space, but no empty stretches
      expect(used / (AREA.w * AREA.h), `seed ${seed} aspect ${aspect}`).toBeLessThan(0.92); // never wall-to-wall
      const bottom = Math.max(...boxes.map((b) => b.y + b.h), l.ring.box.y + l.ring.box.h);
      expect(AREA.y + AREA.h - bottom, `seed ${seed} aspect ${aspect}`).toBeLessThan(260); // no empty foot
      expect(kinds.every(Boolean) && new Set(kinds).size === kinds.length, `seed ${seed} aspect ${aspect}`).toBe(true);
      expect(l.ring.box.w).toBe(l.ring.box.h);
      expect(l.ring.box.w, `seed ${seed} aspect ${aspect}`).toBeGreaterThanOrEqual(180);
      expect(l.ring.box.w).toBeLessThanOrEqual(440); // the rings are one panel among many, not the centrepiece
      expect(Math.max(...l.panels.map((p) => p.box.w * p.box.h), l.sky ? l.sky.w * l.sky.h : 0, l.roll.w * l.roll.h), `seed ${seed} aspect ${aspect}`).toBeGreaterThan(l.ring.box.w ** 2);
      if (aspect) {
        expect(l.sky!.w / l.sky!.h).toBeCloseTo(fitRatio(aspect), 5);
        expect(fitRatio(aspect)).toBeGreaterThanOrEqual(0.6); // never a sliver
        expect(l.sky!.x === AREA.x || Math.abs(l.sky!.x + l.sky!.w - AREA.x - AREA.w) < 0.01).toBe(true);
        expect(l.sky!.w * l.sky!.h, `seed ${seed} aspect ${aspect}`).toBeGreaterThan(60_000);
      }
    }
  }, 60000);
  it('keeps ordinary shapes and pulls extreme ones into range', () => {
    expect([0.1, 0.28, 0.75, 1, 1.5, 2.2, 2.6, 8].map(fitRatio)).toEqual([0.6, 0.6, 0.75, 1, 1.5, 1.8, 2.6, 3.6]);
  });
  it('puts round panels in the squarest boxes', () => {
    const round = new Set(['radar', 'wheel', 'vector', 'constellation', 'bubbles']), skew = (b: Box) => Math.abs(Math.log(b.w / b.h));
    for (let seed = 0; seed < 300; seed++) {
      const ps = makeLayout(seed).panels, r = ps.filter((p) => round.has(p.kind)), o = ps.filter((p) => !round.has(p.kind));
      if (r.length && o.length) expect(Math.max(...r.map((p) => skew(p.box)))).toBeLessThanOrEqual(Math.min(...o.map((p) => skew(p.box))) + 1e-9);
    }
  });
  it('leaves no empty stretch beside the panels when there is no image', () => {
    for (let seed = 0; seed < 400; seed++) {
      const l = makeLayout(seed * 7919), boxes = [l.roll, l.ring.box, ...l.panels.map((p) => p.box)];
      expect(l.sky, `seed ${seed}`).toBeNull();
      for (const b of boxes) { // the boxes beside each box, gaps included, span (almost) the whole width
        const across = boxes.filter((c) => c.y < b.y + b.h - 1 && c.y + c.h > b.y + 1).sort((p, q) => p.x - q.x);
        const covered = across[across.length - 1].x + across[across.length - 1].w - across[0].x - across.slice(1).reduce((s, c, i) => s + Math.max(0, c.x - (across[i].x + across[i].w) - 40), 0);
        expect(covered, `seed ${seed}`).toBeGreaterThan(AREA.w - 100);
      }
    }
  });
  it('uses all three arrangements and all four frame styles', () => {
    const ls = Array.from({ length: 300 }, (_, i) => makeLayout(i * 31));
    expect(new Set(ls.map((l) => l.template))).toEqual(new Set(['editorial', 'columns', 'grid']));
    expect(new Set(ls.map((l) => l.frame))).toEqual(new Set(['line', 'card', 'corners', 'none']));
    expect(new Set(Array.from({ length: 100 }, (_, i) => makeLayout(i, 0.5625).template))).toEqual(new Set(['editorial'])); // portraits
  });
  it('picks fresh, distinct, shape-fitted kinds on each cut', () => {
    const round = new Set(['radar', 'wheel', 'vector', 'constellation', 'bubbles']), skew = (b: Box) => Math.abs(Math.log(b.w / b.h));
    const boxes = makeLayout(9).panels.map((p) => p.box);
    const cuts = Array.from({ length: 6 }, (_, e) => kindsAfterEdit(9, e + 1, boxes));
    for (const k of cuts) {
      expect(new Set(k).size).toBe(boxes.length);
      const r = boxes.filter((_, i) => round.has(k[i])), o = boxes.filter((_, i) => !round.has(k[i]));
      if (r.length && o.length) expect(Math.max(...r.map(skew))).toBeLessThanOrEqual(Math.min(...o.map(skew)) + 1e-9);
    }
    expect(new Set(cuts.map((k) => k.join())).size).toBeGreaterThan(3);
    expect(kindsAfterEdit(9, 2, boxes)).toEqual(kindsAfterEdit(9, 2, boxes));
  });
  it('uses every count from 5 to 7', () => {
    expect(new Set(Array.from({ length: 200 }, (_, i) => makeLayout(i).panels.length + 2))).toEqual(new Set([5, 6, 7]));
  });
  it('is fixed for one seed and varies between seeds', () => {
    expect(makeLayout(5)).toEqual(makeLayout(5));
    expect(new Set(Array.from({ length: 50 }, (_, i) => JSON.stringify(makeLayout(i)))).size).toBeGreaterThan(45);
  });
});
