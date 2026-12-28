// ===================== Templates =====================
// A template is a cut without its pictures: shots with a length and a movement, how one goes into the
// next, a look, and texts that belong to shots. The user's photos and videos fill the shots; the
// result is an ordinary project in which everything can still be changed.
import { TEXT_BASE, type TemplateText } from './template-data';
import { ASPECT_RATIOS, defaultClip, defaultGrade, defaultProject, defaultVfx, uid } from './state';
import { GRADE_PRESETS } from './grade';
import { presetKeyframes, type MotionPreset } from './keyframes';
import { t } from './i18n';
import { TEXT_STYLES } from './textanim';
import type { MediaItem, Project, Track, TransitionType, VideoEffect } from './types';

export { TEMPLATE_CATEGORIES, TEMPLATES } from './template-data';
export type Lang2 = [tr: string, en: string];
export interface Shot { seconds: number; motion: MotionPreset | null }
export interface Template {
  id: string; category: string; ratio: [number, number]; name: Lang2; about: Lang2;
  shots: Shot[]; transition: TransitionType; transitionSeconds: number;
  look: string | null; effect: VideoEffect; fill: 'cover' | 'blur';
  texts: TemplateText[]; accent: string;
}
/** What the user put in a shot: a media item and, for a video, where in it to start. */
export interface Fill { mediaId: string; from: number }

export const templateSeconds = (t: Template) => t.shots.reduce((s, x) => s + x.seconds, 0);
const PLACE: Record<TemplateText['at'], number> = { top: -32, middle: 0, bottom: 30 };

/**
 * The project a template makes. `fills` has one entry per shot (null = still empty: another of the
 * user's items stands in, in order). A video shorter than its shot is slowed to half speed at most,
 * and past that the shot itself gets shorter; texts follow their shots.
 */
export function buildTemplate(tpl: Template, fills: (Fill | null)[], media: Map<string, MediaItem>, texts: string[], name: string, music?: { media: MediaItem } | null): Project {
  const project = defaultProject();
  const [a, b] = tpl.ratio, short = 1080, even = (n: number) => Math.round(n / 2) * 2;
  project.name = name;
  project.width = a >= b ? even((short * a) / b) : short; project.height = a >= b ? short : even((short * b) / a);
  const track = (kind: 'video' | 'audio', label: string): Track => ({ id: uid(), kind, name: label, muted: false, solo: false, locked: false, hidden: false, volume: 1, opacity: 1 });
  const words = track('video', t('tpl.texts.track')), pictures = track('video', `${t('track.video')} 1`), sound = track('audio', `${t('track.audio')} 1`);
  project.tracks = [words, pictures, sound];
  const mine = fills.filter((f): f is Fill => !!f && media.has(f.mediaId));
  const grade = defaultGrade(GRADE_PRESETS.find((g) => g.key === tpl.look)?.grade);
  const at: [start: number, end: number][] = [];
  let clock = 0, borrowed = 0;
  tpl.shots.forEach((shot, i) => {
    let seconds = shot.seconds;
    const own = fills[i], fill = own && media.has(own.mediaId) ? own : mine.length ? mine[borrowed++ % mine.length] : null;
    const m = fill ? media.get(fill.mediaId)! : null;
    if (m && fill) {
      let speed = 1, from = fill.from;
      if (m.kind === 'video') {
        from = Math.max(0, Math.min(from, m.duration - Math.min(m.duration, seconds)));
        const have = m.duration - from;
        if (have < seconds) { speed = Math.max(0.5, Math.floor((have / seconds) * 100) / 100); seconds = Math.max(0.3, Math.min(seconds, have / speed)); }
      }
      const clip = defaultClip({
        kind: 'media', trackId: pictures.id, mediaId: m.id, name: m.name, start: clock, duration: seconds, offset: from, speed,
        fit: tpl.fill === 'cover' ? 'cover' : 'contain', canvasFill: tpl.fill === 'blur' ? 'blur' : 'none', grade, vfx: defaultVfx({ type: tpl.effect, intensity: 45 }),
        volume: music ? 0 : 1, muted: !!music,
        transIn: i > 0 && tpl.transition !== 'none' ? { type: tpl.transition, duration: Math.min(tpl.transitionSeconds, seconds / 2) } : undefined,
      });
      // the very first frame is what a feed shows as the cover, so nothing may grow out of black there
      const motion = i === 0 && (shot.motion === 'pop' || shot.motion === 'spin-in') ? 'kenburns-in' : shot.motion;
      if (motion) clip.keyframes = presetKeyframes(clip, motion);
      project.clips.push(clip);
    }
    at.push([clock, clock + seconds]);
    clock += seconds;
  });
  tpl.texts.forEach((x, i) => {
    const text = texts[i];
    if (!text?.trim()) return;
    const last = at.length - 1, start = at[Math.min(x.from, last)][0], end = at[Math.min(x.to, last)][1];
    const style = TEXT_STYLES.find((s) => s.key === x.style)?.style;
    // sizes are in % of the height, so a tall frame takes smaller letters for the same width
    const size = x.size * Math.min(1, (project.width / project.height) * 0.9 + 0.1);
    project.clips.push(defaultClip({
      ...TEXT_BASE, ...style, kind: 'text', trackId: words.id, name: text.split('\n')[0], text, start, duration: end - start,
      ...(x.style === 'label' ? { bgColor: tpl.accent } : x.style === 'karaoke' ? { highlightColor: tpl.accent } : {}),
      // a slow entrance must not eat a short shot: the text stands still for at least half of it
      animInDur: Math.min(style?.animInDur ?? TEXT_BASE.animInDur ?? 0.6, (end - start) * 0.3), animOutDur: Math.min(style?.animOutDur ?? 0.5, (end - start) * 0.2),
      fontSize: Math.round(size * 10) / 10, y: PLACE[x.at], align: 'center',
    }));
  });
  if (music) {
    const m = music.media, seconds = Math.min(m.duration, clock);
    project.clips.push(defaultClip({ kind: 'media', trackId: sound.id, mediaId: m.id, name: m.name, start: 0, duration: seconds, volume: 0.8, fadeOut: Math.min(1.5, seconds / 3) }));
  }
  return project;
}

export const ratioLabel = (r: [number, number]) => (ASPECT_RATIOS.find(([a, b]) => a === r[0] && b === r[1]) ?? r).join(':');
