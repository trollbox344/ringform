import type { AnalysisResult, SceneScript, Theme } from '../types';
import { barPosition, timeAtBar } from './grid';
import { chooseMood, MOODS } from './mood';
import { choosePalette } from './palette';
import { buildRings } from './rings';
import { chooseStyle } from './style';
import { buildFade, buildTimeline } from './timeline';

/** AnalysisResult → SceneScript. Pure: the same arguments always give the same script. */
export function direct(a: AnalysisResult, layoutSeed = a.seed, theme: Theme = MOODS[chooseMood(a)]): SceneScript {
  const rings = buildRings(a);
  return {
    canvas: { width: 1080, height: 1920, fps: 30 },
    style: chooseStyle(a),
    theme,
    layoutSeed,
    palette: choosePalette(a.key, rings.length, theme),
    timeline: buildTimeline(a, rings),
    rings,
    barDuration: (t) => {
      const bar = Math.floor(barPosition(a.downbeats, t));
      return timeAtBar(a.downbeats, bar + 1) - timeAtBar(a.downbeats, bar);
    },
    seed: a.seed,
    fade: buildFade(a),
  };
}
