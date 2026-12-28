// ===================== Where the user was =====================
// Playhead, zoom, selection and marks are not part of the film, but a project that opens without them
// does not open where it was left.
import type { EditorSession } from '../hooks/useEditor';
import type { ViewState } from './types';

export function viewOf({ store, player, ui }: Pick<EditorSession, 'store' | 'player' | 'ui'>): ViewState {
  const tl = ui.timeline;
  return {
    time: player.currentTime, pps: tl ? tl.pps : ui.timelinePps, scrollLeft: tl ? tl.els.body.scrollLeft : ui.timelineScrollLeft,
    clipIds: [...store.selection.clipIds], trackId: store.selection.trackId, source: ui.source,
    programMarks: { ...store.programMarks }, sourceMarks: [...store.sourceMarks].map(([id, m]) => [id, { ...m }]),
  };
}

/** Puts the user back. `media` says which id each file has now; without a view the project opens at its start. */
export function applyView({ store, player, ui }: Pick<EditorSession, 'store' | 'player' | 'ui'>, view: ViewState | undefined, media: Map<string, string>) {
  store.programMarks = view ? { ...view.programMarks } : { in: null, out: null };
  store.sourceMarks = new Map((view?.sourceMarks ?? []).flatMap(([id, m]) => (media.has(id) ? [[media.get(id)!, { ...m }]] : [])));
  store.emit('marks');
  player.seek(view?.time ?? 0);
  if (!view) return;
  const clips = view.clipIds.filter((id) => store.getClip(id));
  if (clips.length) store.selectClips(clips);
  else if (view.trackId && store.getTrack(view.trackId)) store.selectTrack(view.trackId);
  if (view.source && media.has(view.source)) store.emit('source', media.get(view.source));
  if (view.pps) { ui.timelinePps = view.pps; ui.timelineScrollLeft = view.scrollLeft; ui.timeline?.setView(view.pps, view.scrollLeft); }
}
