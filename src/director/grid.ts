import { upperBound } from '../analysis/stats';

/** Continuous bar number at time t (bar 0 = first downbeat), extrapolated past both ends. */
export function barPosition(downbeats: number[], t: number): number {
  const n = downbeats.length;
  if (n < 2) return (t - (downbeats[0] ?? 0)) / 8;
  const i = Math.min(n - 2, Math.max(0, upperBound(downbeats, t, (v) => v) - 1));
  return i + (t - downbeats[i]) / (downbeats[i + 1] - downbeats[i]);
}

/** Inverse of barPosition. */
export function timeAtBar(downbeats: number[], bar: number): number {
  const n = downbeats.length;
  if (n < 2) return (downbeats[0] ?? 0) + bar * 8;
  const i = Math.min(n - 2, Math.max(0, Math.floor(bar)));
  return downbeats[i] + (bar - i) * (downbeats[i + 1] - downbeats[i]);
}

/** Spec 6.3: 0 at the top of the revolution, clockwise radians. */
export function angleAt(downbeats: number[], t: number, barsPerRevolution: number): number {
  const rev = barPosition(downbeats, t) / barsPerRevolution;
  return (rev - Math.floor(rev)) * 2 * Math.PI;
}
