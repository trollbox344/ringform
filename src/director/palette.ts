import type { AnalysisResult, Palette, PitchClass, Theme } from '../types';

/** h in degrees, s/l in 0–1 → 0xRRGGBB. */
export function hsl(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (((n + h / 30) % 12) + 12) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}
export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

export function toHsl(c: number): [number, number, number] {
  const r = (c >> 16) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

/** Hue at position k (0–1) of the theme's gradient. */
export function themeHue({ from, to, jump }: Theme, k: number): number {
  const h = !jump ? from + (to - from) * k : k < 0.5 ? from + 40 * (k - 0.25) : to + 40 * (k - 0.75);
  return ((h % 360) + 360) % 360;
}
/** Full strength for every mood; only muted images fall below. */
export const vividness = ({ sat }: Theme) => Math.min(1, sat / 0.5);

/**
 * Pitches in circle-of-fifths order run along the theme's gradient (the spec uses the full hue wheel). Lightness
 * differs too, because neighbouring hues can be close.
 */
export function noteColor(pc: PitchClass, theme: Theme, hueShift: number): number {
  const k = ((pc * 7) % 12) / 11;
  return hsl(themeHue(theme, k) + hueShift, theme.sat, 0.38 + 0.22 * k);
}

function luminance(c: number): number {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c >> 16) + 0.7152 * f((c >> 8) & 255) + 0.0722 * f(c & 255);
}
export function contrast(a: number, b: number): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function choosePalette(key: AnalysisResult['key'], rings: number, theme: Theme): Palette {
  const { sat } = theme, v = vividness(theme), L = key.scale === 'major' ? 0.93 : 0.92;
  const wash = (s: number, l: number) => [0, 0.5, 1].map((k) => hsl(themeHue(theme, k), s * v, l + (k === 0.5 ? 0.015 : 0)));
  const gradient = wash(0.1, L); // off-white with a hint of the theme
  // The rings run along the gradient, darkened until they reach 3:1 on the whole background.
  const ringColors = Array.from({ length: rings }, (_, i) => {
    const h = themeHue(theme, rings > 1 ? i / (rings - 1) : 0);
    let l = 0.52;
    while (l > 0 && gradient.some((bg) => contrast(hsl(h, sat, l), bg) < 3)) l -= 0.01;
    return hsl(h, sat, l);
  });
  return {
    background: hex(gradient[1]),
    gradient: gradient.map(hex) as Palette['gradient'],
    rings: ringColors.map(hex),
    accent: hex(hsl(themeHue(theme, 0.25), 0.3 * v, 0.13)), // ink
    glow: hex(hsl(themeHue(theme, 0.3), 0.85 * v, 0.72)),
  };
}
