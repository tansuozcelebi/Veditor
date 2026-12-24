// ===================== Clip speed and speed curves =====================
// Every mapping between a clip's own time (seconds from its start on the timeline) and its source's
// time goes through here. A clip plays its source at `speed`, optionally shaped by a curve: a factor
// over the clip's length whose average is 1, so a curve changes the rhythm but not the duration.
// A curve covers `curveSpan` seconds; `curveFrom` is the fraction of it that lies before the clip's
// start, so splitting or trimming a curved clip keeps every remaining frame where it was.
import type { Clip, SpeedCurveKey } from './types';

/** Speed limits of the controls; browsers play media elements between 0.0625× and 16×. */
export const SPEED_MIN = 0.1, SPEED_MAX = 10;
const RATE_MIN = 0.0625, RATE_MAX = 16;

/** [position 0…1, relative speed]; scaled below so the average is 1. */
const SHAPES: Record<Exclude<SpeedCurveKey, 'none'>, [number, number][]> = {
  montage: [[0, 1], [0.25, 3], [0.45, 0.6], [0.6, 0.6], [0.8, 3], [1, 1]],
  hero: [[0, 3], [0.3, 3], [0.42, 0.4], [0.62, 0.4], [0.75, 3], [1, 3]],
  bullet: [[0, 4], [0.38, 4], [0.46, 0.35], [0.56, 0.35], [0.64, 4], [1, 4]],
  jumpCut: [[0, 1], [0.35, 1], [0.45, 5], [0.55, 5], [0.65, 1], [1, 1]],
  flashIn: [[0, 5], [0.4, 3], [0.6, 1], [1, 1]],
  flashOut: [[0, 1], [0.4, 1], [0.6, 3], [1, 5]],
};
export const SPEED_CURVES = Object.keys(SHAPES) as Exclude<SpeedCurveKey, 'none'>[];

const area = (p: [number, number][]) => p.slice(1).reduce((s, [x, y], i) => s + ((x - p[i][0]) * (y + p[i][1])) / 2, 0);
const CURVES = Object.fromEntries(SPEED_CURVES.map((k) => { const a = area(SHAPES[k]); return [k, SHAPES[k].map(([x, y]) => [x, y / a])]; })) as typeof SHAPES;

/** Relative speed at position u; the ends carry on beyond 0…1. */
function factor(key: Exclude<SpeedCurveKey, 'none'>, u: number): number {
  const p = CURVES[key];
  if (u <= 0) return p[0][1];
  for (let i = 1; i < p.length; i++) if (u <= p[i][0]) { const [x0, y0] = p[i - 1], [x1, y1] = p[i]; return y0 + ((y1 - y0) * (u - x0)) / (x1 - x0); }
  return p[p.length - 1][1];
}
/** Its integral from 0 to u. */
function integral(key: Exclude<SpeedCurveKey, 'none'>, u: number): number {
  const p = CURVES[key];
  if (u <= 0) return u * p[0][1];
  let s = 0;
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1], x1 = p[i][0];
    if (u <= x1) return s + ((u - x0) * (y0 + factor(key, u))) / 2;
    s += ((x1 - x0) * (y0 + p[i][1])) / 2;
  }
  return s + (u - 1) * p[p.length - 1][1];
}

type Timed = Pick<Clip, 'offset' | 'duration' | 'speed' | 'speedCurve' | 'curveFrom' | 'curveSpan'>;

/** Source time shown `local` seconds into the clip (also valid a little before and after it). */
export function sourceAt(c: Timed, local: number): number {
  if (c.speedCurve === 'none' || !(c.curveSpan > 0)) return c.offset + local * c.speed;
  return c.offset + c.speed * c.curveSpan * (integral(c.speedCurve, c.curveFrom + local / c.curveSpan) - integral(c.speedCurve, c.curveFrom));
}
/** Playback rate `local` seconds into the clip, within what a media element accepts. */
export function rateAt(c: Timed, local: number): number {
  const f = c.speedCurve === 'none' || !(c.curveSpan > 0) ? 1 : factor(c.speedCurve, c.curveFrom + local / c.curveSpan);
  return Math.min(RATE_MAX, Math.max(RATE_MIN, c.speed * f));
}
/** Clip time at which a source time is shown (the inverse of sourceAt). */
export function localAt(c: Timed, source: number): number {
  const flat = (source - c.offset) / c.speed;
  if (c.speedCurve === 'none' || !(c.curveSpan > 0)) return flat;
  let lo = Math.min(0, flat) * 8 - 1, hi = Math.max(0, flat) * 8 + 1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (sourceAt(c, mid) < source) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/** Seconds of source the clip uses. */
export function sourceLength(c: Timed): number { return sourceAt(c, c.duration) - c.offset; }
/** Where the source starts, and how much of the curve is behind it, once `cut` seconds are taken off the clip's start. */
export function afterCut(c: Timed, cut: number): Pick<Clip, 'offset' | 'curveFrom'> {
  return { offset: Math.max(0, sourceAt(c, cut)), curveFrom: c.curveSpan > 0 ? c.curveFrom + cut / c.curveSpan : c.curveFrom };
}
