import type { AnalysisResult, Mood, Theme } from '../types';
import { energyScore } from './style';

/** One end always stays in the blues. */
export const MOODS: Record<Mood, Theme> = {
  fresh:      { from: 190, to: 218, sat: 0.8 }, // 청량
  calm:       { from: 148, to: 196, sat: 0.6 }, // 차분
  warm:       { from: 30, to: -155, sat: 0.75 }, // 따뜻함: −155 = 205: blends through pink and violet
  dreamy:     { from: 205, to: 282, sat: 0.65 }, // 몽환
  passionate: { from: 208, to: 352, sat: 0.78 }, // 열정
  wistful:    { from: 206, to: 238, sat: 0.5 }, // 서정
};

/** Sky blue unless the song clearly points elsewhere. */
export function chooseMood(a: Pick<AnalysisResult, 'global' | 'bpm' | 'key'>): Mood {
  const e = energyScore(a), minor = a.key.scale === 'minor' && a.key.strength > 0.5, dark = a.global.brightness < 1800;
  if (e < 0.4) return minor ? 'wistful' : dark ? 'calm' : a.bpm < 100 ? 'warm' : 'fresh';
  if (minor) return e > 0.58 ? 'passionate' : 'dreamy';
  return 'fresh';
}
