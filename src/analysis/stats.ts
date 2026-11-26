export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

export function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
}

export function percentile(a: ArrayLike<number>, p: number): number {
  if (!a.length) return 0;
  const s = Float64Array.from(a).sort();
  return s[Math.round(clamp(p) * (s.length - 1))];
}

/** Index of the first element whose key is > x in a sorted array. */
export function upperBound<T>(a: ArrayLike<T>, x: number, key: (v: T) => number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(a[mid]) <= x) lo = mid + 1; else hi = mid;
  }
  return lo;
}
