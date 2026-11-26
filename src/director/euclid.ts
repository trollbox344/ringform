import type { Euclid } from '../types';

export function bjorklund(hits: number, steps: number): boolean[] {
  let head: boolean[][] = Array.from({ length: hits }, () => [true]);
  let tail: boolean[][] = Array.from({ length: steps - hits }, () => [false]);
  while (head.length && tail.length > 1) {
    const n = Math.min(head.length, tail.length);
    const rest = head.length > n ? head.slice(n) : tail.slice(n);
    head = head.slice(0, n).map((h, i) => [...h, ...tail[i]]);
    tail = rest;
  }
  return [...head, ...tail].flat();
}

export function euclidSteps({ hits, steps, rotation }: Euclid): number[] {
  return bjorklund(hits, steps).flatMap((on, i) => (on ? [(i + rotation) % steps] : [])).sort((a, b) => a - b);
}

/** Spec 6.4: best Euclidean pattern with Jaccard similarity ≥ 0.6 to the step set. */
export function fitEuclid(set: number[], steps: number): Euclid | undefined {
  const P = new Set(set);
  let best: Euclid | undefined, top = 0.6 - 1e-9;
  for (let hits = 1; hits <= steps; hits++) {
    if (Math.min(hits, P.size) / Math.max(hits, P.size) < 0.6) continue;
    const base = euclidSteps({ hits, steps, rotation: 0 });
    for (let rotation = 0; rotation < steps; rotation++) {
      let both = 0;
      for (const b of base) if (P.has((b + rotation) % steps)) both++;
      const score = both / (P.size + hits - both);
      if (score > top + 1e-9) { top = score; best = { hits, steps, rotation }; }
    }
  }
  return best;
}
