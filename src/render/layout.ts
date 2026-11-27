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
/**
 * The shape of the image's box: the picture's own proportions, pulled into the range the page can hold well.
 * The picture then fills the box and the overflow is cropped, so any image fits.
 */
export const fitRatio = (aspect: number) => (aspect >= 2.6 ? Math.min(aspect, 3.6) : Math.min(1.8, Math.max(0.6, aspect)));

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

  const ratio = aspect && fitRatio(aspect);
  const left = rand() < 0.5;
  if (ratio && ratio < 0.9) {
    // Portrait at one edge; beside it a few small panels over the piano roll.
    const maxH = Math.min(950, 520 / ratio), h0 = Math.min(between(560, 700), maxH); // the image is at most 520 wide
    const top = Math.max(0, Math.min(minis - 2, int(1, 2))), topH = top ? between(130, 180) : -30; // leave two for the rings and the strip
    minis -= top;
    biggest = Math.max(h0 * ratio * h0, (AREA.w - 520 - 40) * (h0 - topH - 30)); // the roll beside it is large too
    hero = { h: h0, grow: maxH - h0, build: (y, h) => {
      const w = h * ratio, sideX = left ? AREA.x + w + 40 : AREA.x, sideW = AREA.w - w - 40;
      const cols = top && Math.floor((sideW - (top - 1) * TIGHT + COL_GAP) / (col + COL_GAP) / top);
      sky = { x: left ? AREA.x : AREA.x + AREA.w - w, y, w, h };
      row(left ? sideX : sideX + sideW - top * span(cols) - (top - 1) * TIGHT, y, top, cols, topH);
      roll = { x: sideX, y: y + topH + 30, w: sideW, h: h - topH - 30 };
    } };
  } else if (ratio) {
    // Landscape across the top, unless very wide; maybe a small cluster beside it.
    const wide = ratio >= 2.6, w = wide ? AREA.w : Math.min(span(int(7, 9)), between(430, 500) * ratio), h = w / ratio;
    const side = wide ? 0 : Math.min(Math.max(0, minis - 2), int(0, 2), Math.floor((h + TIGHT) / (100 + TIGHT))), // each at least 100 tall
      sideCols = Math.floor((AREA.w - w - 30 + COL_GAP) / (col + COL_GAP));
    minis -= side;
    biggest = w * h;
    hero = { h, build: (y) => {
      sky = { x: left ? AREA.x : AREA.x + AREA.w - w, y, w, h };
      if (side) column(left ? AREA.x + AREA.w - span(sideCols) : AREA.x, y, span(sideCols), h, side);
    } };
  } else {
    // No image: a lead panel, with small panels filling the rest of its row (two are kept for the rings and the
    // strip). Without one to spare the lead takes the whole row.
    const side = Math.max(0, Math.min(minis - 3, int(1, 2))), cols = side ? int(7, 9) : 12, h0 = between(320, 400);
    minis -= 1 + side;
    biggest = span(cols) * h0;
    hero = { h: h0, grow: 150, build: (y, h) => {
      const lead = { x: left ? AREA.x : AREA.x + AREA.w - span(cols), y, w: span(cols), h };
      place(lead);
      if (side) column(left ? lead.x + lead.w + COL_GAP : AREA.x, y, AREA.w - lead.w - COL_GAP, h, side);
    } };
  }
  blocks.push(hero);
  if (!(ratio && ratio < 0.9)) {
    const cols = int(11, 12), h = between(250, 310), x = rand() < 0.5 ? AREA.x : at(12 - cols);
    biggest = Math.max(biggest, span(cols) * h);
    rollBlock = { h, grow: 160, build: (y, h) => { roll = { x, y, w: span(cols), h }; } };
    blocks.push(rollBlock);
  }
  // The rings with a tight cluster beside them; whatever small panels are left form a strip.
  const size = Math.min(between(330, 430), 0.95 * Math.sqrt(biggest), 440);
  const most = Math.min(3, Math.floor((size + TIGHT) / (100 + TIGHT))); // cluster boxes stay at least 100 tall
  // Two or more left: at least one goes to the strip, which can grow to fill the page.
  const cluster = Math.max(minis - 3, Math.min(most, minis >= 2 ? minis - 1 : minis, int(minis >= 2 ? 1 : minis, Math.min(most, minis))));
  const strip = minis - cluster; // at most 3
  const ringCol = 0, ringLeft = rand() < 0.5;
  // A taller row keeps the rings centred and makes the cluster beside them taller.
  blocks.push({ h: size, grow: 200, build: (y, rowH) => {
    const x = ringLeft ? at(ringCol) : AREA.x + AREA.w - size - ringCol * (col + COL_GAP);
    ring = { x, y: y + (rowH - size) / 2, w: size, h: size };
    if (!cluster) return;
    const gap = between(24, 36), w = AREA.w - size - ringCol * (col + COL_GAP) - gap, h = rowH; // fills the rest of the row
    const cx = ringLeft ? x + size + gap : x - gap - w, cy = y;
    column(Math.max(AREA.x, Math.min(cx, AREA.x + AREA.w - w)), cy, w, h, cluster);
  } });
  if (strip) {
    // Full width, split into equal boxes.
    const h = between(210, 270), w = (AREA.w - (strip - 1) * TIGHT) / strip;
    blocks.push({ h, grow: 200, build: (y, h) => { for (let i = 0; i < strip; i++) place({ x: AREA.x + i * (w + TIGHT), y, w, h }); } });
  }

  // Hero first (usually), often followed by the roll, the rest in random order.
  let order = rand() < 0.85 ? [hero, ...shuffle(blocks.slice(1))] : shuffle(blocks);
  if (rollBlock && order[0] === hero && rand() < 0.65) order = [hero, rollBlock, ...order.filter((b) => b !== hero && b !== rollBlock)]; // as in the references
  // Spare height first makes the growable blocks taller (shared evenly), then the gaps a little wider.
  let spare = AREA.h - order.reduce((s, b) => s + b.h, 0) - 36 * (order.length - 1); // 36: the first draft's gap
  for (let growing = order.filter((b) => b.grow); spare > 1 && growing.length; growing = growing.filter((b) => b.grow! > 0.5)) {
    const share = spare / growing.length;
    for (const b of growing) { const d = Math.min(b.grow!, share); b.h += d; b.grow! -= d; spare -= d; }
  }
  const gap = Math.min(60, 36 + Math.max(0, spare) / Math.max(1, order.length - 1));
  let y = AREA.y;
  for (const b of order) {
    b.build(y, b.h);
    y += b.h + gap;
  }
  // Round panels go to the squarest boxes and wide ones to the long boxes, so each drawing fills its box.
  const round = new Set<PanelKind>(['radar', 'wheel', 'vector', 'constellation', 'bubbles']);
  const used = panels.map((p) => p.kind), byShape = [...panels].sort((a, b) => Math.abs(Math.log(a.box.w / a.box.h)) - Math.abs(Math.log(b.box.w / b.box.h)));
  const ordered = [...used.filter((k) => round.has(k)), ...used.filter((k) => !round.has(k))];
  byShape.forEach((p, i) => { p.kind = ordered[i]; });
  return { ring: { box: ring, cx: ring.x + ring.w / 2, cy: ring.y + ring.h / 2, scale: ring.w / 2 / RING_REACH }, roll, sky, panels };
}
