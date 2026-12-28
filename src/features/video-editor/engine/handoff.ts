// ===================== Opening a file from elsewhere in the app =====================
// The live-TV page hands its recordings over while the editor is not on screen, and possibly before it
// has been opened at all in this visit – with last time's project still waiting in the browser's
// storage. Nothing here replaces that project: it is brought back first, or put on the shelf.
import { importFiles } from './media';
import { deleteKept, keepProject, keptProject, loadSession, sessionOf, type SavedSession } from './autosave';
import { defaultProject, Store } from './state';
import type { EditorSession } from '../hooks/useEditor';
import type { MediaItem } from './types';

type Importer = (files: File[]) => Promise<MediaItem[]>;

/** Loads a stored session into the store. Returns how many clips were left out because their file is gone. */
export async function restoreInto(store: Store, saved: SavedSession, importer: Importer = (f) => importFiles(store, f)): Promise<number> {
  const added = await importer(saved.media.map((r) => (r.file instanceof File ? r.file : new File([r.file], r.name, { type: r.type }))));
  // match the stored items to the freshly imported ones by name (import order can differ)
  const pool = [...added];
  const map = new Map<string, string>();
  for (const r of saved.media) { const i = pool.findIndex((m) => m.name === r.name); if (i >= 0) { map.set(r.id, pool[i].id); pool.splice(i, 1); } }
  const project = structuredClone(saved.file.project);
  let dropped = 0;
  project.clips = project.clips.filter((c) => {
    if (c.kind !== 'media') return true;
    const id = c.mediaId ? map.get(c.mediaId) : undefined;
    if (!id) { dropped++; return false; }
    c.mediaId = id;
    if (c.reversedFrom) { const from = map.get(c.reversedFrom.mediaId); c.reversedFrom = from ? { ...c.reversedFrom, mediaId: from } : null; }
    return true;
  });
  store.loadProject(project);
  return dropped;
}

const inUse = (store: Store) => store.project.clips.length > 0 || store.media.size > 0;

export interface OpenProject { name: string; clips: number; /** Still in storage, not yet loaded. */ stored: SavedSession | null }
/** The project a new file would meet: the one that is open, or the one last saved if the editor has not been opened yet. */
export async function projectInEditor({ store, ui }: EditorSession): Promise<OpenProject | null> {
  if (inUse(store)) return { name: store.project.name, clips: store.project.clips.length, stored: null };
  if (ui.restoreChecked) return null;
  const s = await loadSession();
  return s && { name: s.file.project.name, clips: s.file.project.clips.length, stored: s };
}

function empty(session: EditorSession) {
  const { store, player } = session;
  player.pause();
  const media = [...store.media.values()];
  const fresh = new Store().project;
  store.loadProject({ ...defaultProject(), tracks: fresh.tracks });
  for (const m of media) store.removeMedia(m.id);
}

/**
 * Brings a file into the editor and puts it on the timeline. `how` = 'add' puts it after everything
 * in the project, 'new' keeps that project on the shelf and starts another. Resolves to the number of
 * clips the earlier project lost on being restored; throws, with nothing replaced, if a step fails.
 */
export async function openInEditor(session: EditorSession, file: File, how: 'add' | 'new', open: OpenProject | null): Promise<number> {
  const { store, player, autosave, ui } = session;
  let missing = 0;
  if (open && how === 'new') {
    await keepProject(open.stored ?? sessionOf(store)); // first safe, then gone from the timeline
    empty(session);
    autosave.settle();
  } else if (open?.stored) {
    missing = await restoreInto(store, open.stored);
    if (!missing) autosave.settle();
  }
  ui.restoreChecked = true;
  let reason: unknown;
  const [m] = await importFiles(store, [file], { onError: (_f, e) => { reason = e; } });
  if (!m) { autosave.arm(); throw reason instanceof Error ? reason : new Error(file.name); }
  const end = store.projectDuration(), kind = m.kind === 'audio' ? 'audio' : 'video';
  const track = store.project.tracks.filter((x) => x.kind === kind && !x.locked).reverse().find((x) => store.isFree(x.id, end, m.duration)) ?? store.addTrack(kind);
  const clip = store.addClip({ trackId: track.id, mediaId: m.id, name: m.name, start: end, duration: m.duration, offset: 0 });
  store.selectClips([clip.id]);
  player.seek(clip.start);
  autosave.arm();
  await autosave.flush();
  return missing;
}

/** Opens a project from the shelf; the one it replaces goes there. */
export async function openKept(session: EditorSession, id: string): Promise<number> {
  const { store, autosave, player } = session;
  const saved = await keptProject(id);
  if (!saved) throw new Error('not found');
  if (inUse(store)) await keepProject(sessionOf(store));
  empty(session);
  const missing = await restoreInto(store, saved);
  player.seek(0);
  autosave.arm();
  await autosave.flush();
  // it stays on the shelf unless all of it is now in the auto-saved session
  if (!missing && autosave.status.state === 'saved' && !autosave.status.mediaSkipped) await deleteKept(id);
  return missing;
}
