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

/**
 * Editorial layout on a 12-column grid, after the reference videos: a hero (the user's image or a lead panel) near the
 * top, a wide piano-roll band, the rings with a tight cluster of small panels beside them, and maybe a strip of small
 * panels. Blocks sit on random columns and leave white space instead of filling every gap. A page holds 5–7 panels
 * (rings and roll included, the image not), and the rings are never the largest thing on it.
 */
export function makeLayout(seed: number, aspect?: number): Layout {
  let n = 0;
  const rand = () => hash(seed, n++, 913);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const shuffle = <T>(xs: readonly T[]): T[] => xs.map((v) => ({ v, k: rand() })).sort((a, b) => a.k - b.k).map((x) => x.v);

  const kinds = shuffle(PANEL_KINDS), panels: Layout['panels'] = [];
  const place = (box: Box) => panels.push({ kind: kinds[panels.length], box });
  const COL_GAP = 20, col = (AREA.w - 11 * COL_GAP) / 12;
  const span = (cols: number) => cols * col + (cols - 1) * COL_GAP;
  const at = (c: number) => AREA.x + c * (col + COL_GAP); // left edge of column c
  const TIGHT = 14; // inside a cluster
  /** Lays `count` boxes of height `h` side by side from x, each `cols` wide, tightly. */
  const row = (x: number, y: number, count: number, cols: number, h: number) => {
    for (let i = 0; i < count; i++) place({ x: x + i * (span(cols) + TIGHT), y, w: span(cols), h });
  };
  /** Stacks `count` boxes in a column, tightly. */
  const column = (x: number, y: number, w: number, h: number, count: number) => {
    const each = (h - TIGHT * (count - 1)) / count;
    for (let i = 0; i < count; i++) place({ x, y: y + i * (each + TIGHT), w, h: each });
  };

  type Block = { h: number; grow?: number; build: (y: number, h: number) => void }; // grow: how much taller it may get
  let sky: Box | null = null, roll!: Box, ring!: Box;
  let minis = 3 + Math.floor(rand() * 3); // small panels: 5–7 minus rings and roll
  const blocks: Block[] = [];
  let hero: Block | undefined, rollBlock: Block | undefined, biggest = 0;

  const ratio = aspect && Math.min(5, Math.max(0.2, aspect)); // beyond that the image is cropped
  const left = rand() < 0.5;
  if (ratio && ratio < 0.9) {
    // Portrait at one edge; beside it a few small panels over the piano roll.
    const h = Math.min(between(560, 780), 400 / ratio), w = h * ratio, sideX = left ? AREA.x + w + 40 : AREA.x, sideW = AREA.w - w - 40;
    const top = Math.min(minis - 1, int(1, 2)), topH = between(120, 170), cols = Math.min(4, Math.floor((sideW - (top - 1) * TIGHT + COL_GAP) / (col + COL_GAP) / top));
    minis -= top;
    biggest = w * h;
    hero = { h, build: (y) => {
      sky = { x: left ? AREA.x : AREA.x + AREA.w - w, y, w, h };
      row(left ? sideX : sideX + sideW - top * span(cols) - (top - 1) * TIGHT, y, top, cols, topH);
      roll = { x: sideX, y: y + topH + 30, w: sideW, h: h - topH - 30 };
    } };
  } else if (ratio) {
    // Landscape across the top, unless very wide; maybe a small cluster beside it.
    const wide = ratio > 3.2, w = wide ? AREA.w : Math.min(span(int(6, 8)), between(380, 460) * ratio), h = w / ratio;
    const side = wide ? 0 : Math.min(minis - 1, int(0, 2), Math.floor((h + TIGHT) / (100 + TIGHT))), // each at least 100 tall
      sideCols = Math.min(4, Math.floor((AREA.w - w - 40 + COL_GAP) / (col + COL_GAP)));
    minis -= side;
    biggest = w * h;
    hero = { h, build: (y) => {
      sky = { x: left ? AREA.x : AREA.x + AREA.w - w, y, w, h };
      if (side) column(left ? AREA.x + AREA.w - span(sideCols) : AREA.x, y, span(sideCols), Math.min(h, side * between(130, 180)), side);
    } };
  } else {
    // No image: a lead panel, sometimes next to the sky strip.
    const cols = int(6, 8), h = between(300, 420), strip = rand() < 0.4;
    minis -= 1;
    biggest = span(cols) * h;
    hero = { h, build: (y) => {
      const lead = { x: left ? AREA.x : AREA.x + AREA.w - span(cols), y, w: span(cols), h };
      place(lead);
      if (strip) sky = { x: left ? lead.x + lead.w + COL_GAP : lead.x - COL_GAP - span(2), y, w: span(2), h };
    } };
  }
  blocks.push(hero);
  if (!(ratio && ratio < 0.9)) {
    const cols = int(9, 12), h = between(220, 290), x = rand() < 0.5 ? AREA.x : at(12 - cols);
    biggest = Math.max(biggest, span(cols) * h);
    rollBlock = { h, grow: 90, build: (y, h) => { roll = { x, y, w: span(cols), h }; } };
    blocks.push(rollBlock);
  }
  // The rings with a tight cluster beside them; whatever small panels are left form a strip.
  const size = Math.min(between(330, 430), 0.95 * Math.sqrt(biggest), 440);
  const most = Math.min(3, Math.floor((size + TIGHT) / (100 + TIGHT))); // cluster boxes stay at least 100 tall
  const cluster = Math.max(minis - 3, Math.min(most, minis, int(minis >= 2 ? 1 : minis, Math.min(most, minis))));
  const strip = minis - cluster; // at most 3
  const ringCol = int(0, 1), ringLeft = rand() < 0.5;
  blocks.push({ h: size, build: (y) => {
    const x = ringLeft ? at(ringCol) : AREA.x + AREA.w - size - ringCol * (col + COL_GAP);
    ring = { x, y, w: size, h: size };
    if (!cluster) return;
    const cols = int(3, 5), w = span(cols), gap = between(40, 90), h = cluster === 1 ? size * between(0.5, 0.8) : size;
    const cx = ringLeft ? x + size + gap : x - gap - w, cy = y + (cluster === 1 && rand() < 0.5 ? size - h : 0);
    column(Math.max(AREA.x, Math.min(cx, AREA.x + AREA.w - w)), cy, w, h, cluster);
  } });
  if (strip) {
    const cols = strip === 1 ? int(4, 6) : 3, h = between(170, 230), w = strip * span(cols) + (strip - 1) * TIGHT;
    const x = rand() < 0.5 ? AREA.x : AREA.x + AREA.w - w;
    blocks.push({ h, grow: 80, build: (y, h) => row(x, y, strip, cols, h) });
  }

  // Hero first (usually), often followed by the roll, the rest in random order; spare height becomes larger gaps, the rest stays at the foot.
  let order = rand() < 0.85 ? [hero, ...shuffle(blocks.slice(1))] : shuffle(blocks);
  if (rollBlock && order[0] === hero && rand() < 0.65) order = [hero, rollBlock, ...order.filter((b) => b !== hero && b !== rollBlock)]; // as in the references
  let spare = AREA.h - order.reduce((s, b) => s + b.h, 0) - 70 * (order.length - 1);
  for (const b of order) if (b.grow && spare > 0) { const d = Math.min(b.grow, spare); b.h += d; spare -= d; }
  const gap = Math.min(110, 70 + Math.max(0, spare) / Math.max(1, order.length - 1));
  let y = AREA.y + Math.max(0, AREA.h - order.reduce((s, b) => s + b.h, 0) - gap * (order.length - 1)) * between(0, 0.3);
  for (const b of order) {
    b.build(y, b.h);
    y += b.h + gap;
  }
  return { ring: { box: ring, cx: ring.x + ring.w / 2, cy: ring.y + ring.h / 2, scale: ring.w / 2 / RING_REACH }, roll, sky, panels };
}
