// How timed lines become text layers: a caption track of their own, in one of three looks.
import { TEXT_STYLES } from './textanim';
import { ensureFont } from './fonts';
import type { CaptionLine } from './autocaptions';
import type { Store } from './state';
import type { Clip, Track } from './types';

export type Look = 'classic' | 'social' | 'karaoke';
export const LOOKS: Look[] = ['karaoke', 'social', 'classic'];
const styleOf = (k: string) => TEXT_STYLES.find((s) => s.key === k)!.style;
const LOOK: Record<Look, Partial<Clip>> = {
  classic: { fontFamily: 'Arial', fontSize: 5, bold: false, shadow: false, bgEnabled: true, bgColor: '#000000', bgOpacity: 0.6 },
  social: { ...styleOf('social'), fontSize: 6, animInDur: 0.2 },
  karaoke: { ...styleOf('karaoke'), fontSize: 6 },
};

/** Puts the lines on a new track as one undoable step. */
export function addCaptionTrack(store: Store, lines: CaptionLine[], look: Look, name: string): Track {
  const style = LOOK[look];
  if (look !== 'classic') void ensureFont(style.fontFamily!);
  store.pushHistory();
  const track = store.addTrack('video', name, { silent: true });
  const tall = store.project.height > store.project.width;
  for (const l of lines) {
    store.addClip({
      ...style, kind: 'text', trackId: track.id, name: l.text, text: l.text, start: l.start, duration: l.end - l.start, wordTimes: l.wordTimes,
      // sizes are in % of the height: a tall frame needs smaller letters for the same width, and room for the app's buttons below
      fontSize: (style.fontSize ?? 6) * (tall ? 0.62 : 1), y: tall ? 24 : 38, transIn: { type: 'none', duration: 0.2 }, transOut: { type: 'none', duration: 0.2 },
    }, { silent: true });
  }
  store.changed('captions');
  store.selectTrack(track.id);
  return track;
}
