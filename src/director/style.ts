import { clamp } from '../analysis/stats';
import type { AnalysisResult, StylePreset } from '../types';

const MAX_DENSITY = 10; // onsets per second that count as "full"

type Input = Pick<AnalysisResult, 'global' | 'bpm'>;

export const energyScore = ({ global: g, bpm }: Input) =>
  0.4 * g.meanEnergy + 0.4 * clamp(g.onsetDensity / MAX_DENSITY) + 0.2 * clamp((bpm - 60) / 120);

export function chooseStyle(a: Input): StylePreset {
  const { global: g, bpm } = a, energetic = energyScore(a);
  if (g.dynamicRange > 0.5 && g.onsetDensity < 2) return 'cinematic';
  // The spec's groove stops at 130 BPM; without this, busy fast songs scoring 0.5–0.65 would fall through to calm.
  if (energetic > 0.65 || (energetic > 0.5 && bpm > 130)) return 'energetic';
  if (energetic > 0.35 && bpm >= 90 && bpm <= 130) return 'groove';
  return 'calm';
}
