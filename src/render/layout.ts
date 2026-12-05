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
  template: 'editorial' | 'columns' | 'grid';
  frame: 'line' | 'card' | 'corners' | 'none'; // how every panel is framed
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

const ROUND = new Set<PanelKind>(['radar', 'wheel', 'vector', 'constellation', 'bubbles']);
/** Gives the round kinds to the squarest boxes and the wide ones to the long boxes, so each drawing fills its box. */
export function assignKinds(boxes: Box[], kinds: PanelKind[]): PanelKind[] {
  const skew = (b: Box) => Math.abs(Math.log(b.w / b.h)), order = boxes.map((_, i) => i).sort((a, b) => skew(boxes[a]) - skew(boxes[b]));
  const ordered = [...kinds.filter((k) => ROUND.has(k)), ...kinds.filter((k) => !ROUND.has(k))], out: PanelKind[] = [];
  order.forEach((box, i) => { out[box] = ordered[i]; });
  return out;
}

/** The panels' kinds after the `edit`-th cut: a fresh, seeded pick, fitted to the same boxes. */
export function kindsAfterEdit(seed: number, edit: number, boxes: Box[]): PanelKind[] {
  const picked = PANEL_KINDS.map((k, i) => ({ k, r: hash(seed, edit, 777 + i) })).sort((a, b) => a.r - b.r).slice(0, boxes.length).map((x) => x.k);
  return assignKinds(boxes, picked);
}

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
  const frame = (['line', 'card', 'corners', 'none'] as const)[int(0, 3)];
  /** Round panels go to the squarest boxes and wide ones to the long boxes, so each drawing fills its box. */
  const finish = (template: Layout['template']): Layout => {
    assignKinds(panels.map((p) => p.box), panels.map((p) => p.kind)).forEach((k, i) => { panels[i].kind = k; });
    return { ring: { box: ring, cx: ring.x + ring.w / 2, cy: ring.y + ring.h / 2, scale: ring.w / 2 / RING_REACH }, roll, sky, panels, template, frame };
  };

  // Two other arrangements seen in the references; portraits always use the editorial one.
  const pickTemplate = rand();
  if (!(ratio && ratio < 0.9) && pickTemplate < 0.3) {
    // Columns: a wide column with the lead (or image), the piano roll and maybe a row of panels; a narrow one with
    // the rings above a tight stack.
    const s = between(340, 420), L = AREA.w - s - 60, narrowLeft = rand() < 0.5; // 60: a clear gutter between the columns
    const lx = narrowLeft ? AREA.x + s + 60 : AREA.x, rx = narrowLeft ? AREA.x : AREA.x + L + 60;
    const lead = ratio ? 0 : 1, stack = Math.min(3, Math.max(2, minis - lead - int(0, 2))), below = minis - lead - stack;
    const heroH = ratio ? Math.min(560, L / ratio) : between(380, 480), rollH = between(260, 330);
    const room = AREA.h - heroH - rollH - 2 * 36, belowH = below ? Math.min(room, between(260, 380)) : 0;
    const extra = room - belowH - (below ? 0 : -36); // left over in the wide column
    const heroAt = AREA.y, grownHero = ratio ? heroH : heroH + extra / 2, grownRoll = rollH + (ratio ? extra : extra / 2);
    if (ratio) {
      const w = heroH * ratio;
      sky = { x: narrowLeft ? lx + L - w : lx, y: heroAt, w, h: heroH };
    } else place({ x: lx, y: heroAt, w: L, h: grownHero });
    roll = { x: lx, y: heroAt + grownHero + 36, w: L, h: grownRoll };
    if (below) {
      const by = roll.y + roll.h + 36, bw = (L - (below - 1) * TIGHT) / below;
      for (let i = 0; i < below; i++) place({ x: lx + i * (bw + TIGHT), y: by, w: bw, h: AREA.y + AREA.h - by });
    }
    const size = Math.min(s, 0.95 * Math.sqrt(Math.max(L * grownHero, L * grownRoll)), 440), ringTop = rand() < 0.7;
    const stackH = AREA.h - size - 36; // both columns reach the foot
    ring = { x: rx + (s - size) / 2, y: ringTop ? AREA.y : AREA.y + stackH + 36, w: size, h: size };
    column(rx, ringTop ? AREA.y + size + 36 : AREA.y, s, stackH, stack);
    return finish('columns');
  }
  if (!ratio && pickTemplate < 0.55) {
    // Grid: the piano roll, a row with the rings and one panel, and two rows of panels, all rows alike in height.
    const rollH = between(240, 300), rowH = (AREA.h - rollH - 3 * 56) / 3, rest = minis - 1, firstRow = Math.ceil(rest / 2);
    const rows = shuffle([
      (y: number) => { roll = { x: AREA.x, y, w: AREA.w, h: rollH }; return rollH; },
      (y: number) => { ringIn(y); return rowH; },
      (y: number) => { evenRow(y, firstRow); return rowH; },
      (y: number) => { evenRow(y, rest - firstRow); return rowH; },
    ]);
    const size = Math.min(rowH, 440, 0.95 * Math.sqrt(AREA.w * rollH)), ringLeft = rand() < 0.5;
    function ringIn(y: number) {
      ring = { x: ringLeft ? AREA.x : AREA.x + AREA.w - size, y: y + (rowH - size) / 2, w: size, h: size };
      place({ x: ringLeft ? AREA.x + size + 30 : AREA.x, y, w: AREA.w - size - 30, h: rowH });
    }
    function evenRow(y: number, count: number) {
      const w = (AREA.w - (count - 1) * 30) / count;
      for (let i = 0; i < count; i++) place({ x: AREA.x + i * (w + 30), y, w, h: rowH });
    }
    let y = AREA.y;
    for (const r of rows) y += r(y) + 56; // wider row gaps than the editorial layout: the grid reads as separate tiles
    return finish('grid');
  }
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
  return finish('editorial');
}
