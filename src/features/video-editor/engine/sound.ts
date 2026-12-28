// Which files can be listened to, on the timeline or still only in the library.
import type { Store } from './state';
import type { Clip, MediaItem } from './types';

export const soundMedia = (store: Store): MediaItem[] => [...store.media.values()].filter((m) => m.kind !== 'image' && m.hasAudio !== false);
/** The clips that play a file, in order; one that is not on the timeline yet is put there. */
export function clipsOfMedia(store: Store, mediaId: string, add: (mediaId: string) => Clip | null): Clip[] {
  const clips = store.project.clips.filter((c) => c.mediaId === mediaId).sort((a, b) => a.start - b.start);
  if (clips.length) {
    // the sound detached from a video leaves a muted twin behind: listening to both would double every line
    const heard = clips.filter((c) => !c.muted && c.volume > 0);
    return heard.length ? heard : clips;
  }
  const c = add(mediaId);
  return c ? [c] : [];
}
