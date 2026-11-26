import { hash } from './easing';

export interface Box { x: number; y: number; w: number; h: number }
export const PANEL_KINDS = ['constellation', 'ridges', 'strands', 'waveform', 'spectrum', 'radar',
  'heatmap', 'steps', 'keyboard', 'energy', 'bubbles', 'contour',
  'scope', 'vector', 'meters', 'wheel', 'runway'] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];
export interface Layout {
  ring: { box: Box; cx: number; cy: number; scale: number };
  roll: Box;
  sky: Box | null; // the sky strip, or the user's image at its own proportions
  panels: { kind: PanelKind; box: Box }[];
}

/** Radius of everything the ring scene draws, in world units, at the largest zoom pulse. */
export const RING_REACH = 526 * 1.1;
export const AREA: Box = { x: 50, y: 115, w: 980, h: 1690 };
const GAP = 30, BLOCK_GAP = 36;

/**
 * Rows stacked in random order, each split into boxes that cannot overlap. A page holds 5–7 panels in all (rings and
 * piano roll included; the user's image is not counted), so each one gets room. The rings stay a modest square
 * (at most 440 px) and are never the largest thing on the page. An image keeps its own proportions.
 */
export function makeLayout(seed: number, aspect?: number): Layout {
  let n = 0;
  const rand = () => hash(seed, n++, 913);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const shuffle = <T>(xs: readonly T[]): T[] => xs.map((v) => ({ v, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.v);

  const kinds = shuffle(PANEL_KINDS), panels: Layout['panels'] = [];
  let left = 3 + Math.floor(rand() * 3); // small panels not yet given a row: 5–7 minus rings and roll
  const place = (box: Box) => panels.push({ kind: kinds[panels.length], box });
  /** Splits a row into `count` boxes of random widths. */
  const split = (row: Box, count: number): Box[] => {
    const ws = Array.from({ length: count }, () => between(0.75, 1.3)), free = row.w - GAP * (count - 1), sum = ws.reduce((a, b) => a + b, 0);
    let x = row.x;
    return ws.map((v) => {
      const b = { ...row, x, w: (free * v) / sum };
      x += b.w + GAP;
      return b;
    });
  };
  /** Divides a row into a `w` wide part on a random side and the rest. */
  const beside = (row: Box, w: number): [Box, Box] => {
    const l = rand() < 0.5, rest = row.w - w - GAP;
    return [{ ...row, x: l ? row.x : row.x + rest + GAP, w }, { ...row, x: l ? row.x + w + GAP : row.x, w: rest }];
  };

  let sky: Box | null = null, roll!: Box, ring!: Box;
  /** The rings as a square with 0–2 panels beside it; a taller row only makes those panels taller. */
  const ringIn = (row: Box, extra: number) => {
    const size = Math.min(row.h, row.w - extra * (140 + GAP), 440), top = row.y + (row.h - size) / 2;
    if (extra === 2) {
      const side = (row.w - size - 2 * GAP) / 2;
      ring = { x: row.x + side + GAP, y: top, w: size, h: size };
      place({ ...row, w: side });
      place({ ...row, x: row.x + side + size + 2 * GAP, w: side });
    } else if (extra === 1) {
      const [r, rest] = beside(row, size);
      ring = { ...r, y: top, h: size };
      place(rest);
    } else ring = { x: row.x + (row.w - size) / 2, y: top, w: size, h: size };
  };
  const rollIn = (row: Box, extra: number) => {
    if (!extra) { roll = row; return; }
    const [p, r] = beside(row, row.w * between(0.28, 0.36));
    roll = r;
    place(p);
  };

  type Row = { h: number; build: (row: Box) => void; grow?: boolean };
  let fixed: Row[] = [];
  let hasRing = false, hasRoll = false;
  if (aspect) {
    const ratio = Math.min(5, Math.max(0.2, aspect)); // beyond that the image is cropped
    if (ratio < 0.9) { // portrait: rings and piano roll stand beside it
      const h = Math.min(between(600, 850), 430 / ratio), w = h * ratio, colW = AREA.w - w - GAP, ringH = h * between(0.45, 0.6);
      const extra = colW - Math.min(ringH, 440) - GAP >= 140 && left > 2 ? 1 : 0, ringTop = rand() < 0.5;
      fixed.push({ h, build: (row) => {
        const [image, col] = beside(row, w), rollH = h - ringH - GAP;
        sky = image;
        ringIn({ ...col, y: ringTop ? col.y : col.y + rollH + GAP, h: ringH }, extra);
        rollIn({ ...col, y: ringTop ? col.y + ringH + GAP : col.y, h: rollH }, 0);
      } });
      hasRing = hasRoll = true;
      left -= extra;
    } else { // landscape or square, with one panel beside it unless it spans the page
      const wide = ratio > 3.2, w = wide ? AREA.w : Math.min(between(540, 740), between(380, 460) * ratio), h = w / ratio;
      fixed.push({ h, build: (row) => {
        if (wide) { sky = row; return; }
        const [image, side] = beside(row, w);
        sky = image;
        place(side);
      } });
      if (!wide) left--;
    }
  }
  // At least two small panels are left for the open rows; those rows are what fills the page.
  if (!hasRing) {
    const extra = left - 2 >= 2 && rand() < 0.35 ? 2 : left - 2 >= 1 ? 1 : 0;
    fixed.push({ h: between(340, 430), build: (row) => ringIn(row, extra), grow: true });
    left -= extra;
  }
  if (!hasRoll) {
    const extra = left - 2 >= 1 && rand() < 0.4 ? 1 : 0;
    fixed.push({ h: between(220, 290), build: (row) => rollIn(row, extra) });
    left -= extra;
  }
  const open = Math.max(1, left), rowCount = Math.min(open, Math.max(1, Math.round((AREA.h - fixed.reduce((s, r) => s + r.h + BLOCK_GAP, 0)) / 430)));
  const perRow = Array.from({ length: rowCount }, (_, i) => Math.floor(open / rowCount) + (i < open % rowCount ? 1 : 0));
  const skyRow = !aspect && rand() < 0.35 ? Math.floor(rand() * rowCount) : -1;
  const rows: Row[] = perRow.map((count, i) => ({ h: 0, grow: true, build: (row) => {
    let rest = row;
    if (i === skyRow) [sky, rest] = beside(row, between(110, 170));
    split(rest, count).forEach(place);
  } }));
  // Height left over goes to the open rows, but no row taller than 560: beyond that the ring row grows instead.
  const free = AREA.h - fixed.reduce((s, r) => s + r.h, 0) - BLOCK_GAP * (fixed.length + rows.length - 1);
  const ws = rows.map(() => between(0.85, 1.15)), sum = ws.reduce((a, b) => a + b, 0);
  rows.forEach((r, i) => { r.h = Math.min(560, (free * ws[i]) / sum); });
  const spare = free - rows.reduce((s, r) => s + r.h, 0);
  (fixed.find((r) => r.grow) ?? rows[0]).h += spare;

  const [hero, ...others] = fixed;
  fixed = aspect && rand() < 0.8 ? [hero, ...shuffle([...others, ...rows])] : shuffle([...fixed, ...rows]); // images usually lead
  let y = AREA.y;
  for (const r of fixed) {
    r.build({ x: AREA.x, y, w: AREA.w, h: r.h });
    y += r.h + BLOCK_GAP;
  }
  return { ring: { box: ring, cx: ring.x + ring.w / 2, cy: ring.y + ring.h / 2, scale: ring.w / 2 / RING_REACH }, roll, sky, panels };
}
