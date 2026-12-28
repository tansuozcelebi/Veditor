// ===================== Auto-save and recovery =====================
// About a second after each edit the project is written to this browser's IndexedDB, together with
// the media files it uses (once each), so a closed tab, a crash or a reload loses nothing: the next
// visit offers to bring the session back – FilmCraft's auto-save and crash-recovery journal, for a
// browser. Everything stays on this device; nothing is uploaded.
import type { Store } from './state';
import type { ProjectFile, ViewState } from './types';
import { fontFilesFor } from './fonts';

const DB = 'veditor-autosave';
const VERSION = 2; // 2 added the shelf of kept projects
const DELAY = 1000;
const ENABLED_KEY = 'veditor.autosave';

export interface SavedSession { savedAt: number; file: ProjectFile; media: { id: string; name: string; type: string; file: File }[]; /** Fonts the user brought, where the texts use them. */ fonts?: { family: string; file: File }[] }
export interface AutosaveStatus { state: 'idle' | 'saving' | 'saved' | 'error' | 'off'; savedAt?: number; error?: string; mediaSkipped?: number }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('project')) db.createObjectStore('project');
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects');
    };
    // a tab with a newer version must not wait for this one
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
    req.onerror = () => reject(req.error);
  });
}
const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const get = <T,>(req: IDBRequest<T>) => new Promise<T>((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export function autosaveEnabled(): boolean { try { return localStorage.getItem(ENABLED_KEY) !== 'off'; } catch { return true; } }

/** The session saved last, if there is one with anything in it. */
export async function loadSession(): Promise<SavedSession | null> {
  try {
    const db = await open();
    const tx = db.transaction(['project', 'media'], 'readonly');
    const rec = await get(tx.objectStore('project').get('current')) as Omit<SavedSession, 'media'> | undefined;
    if (!rec || !rec.file?.project) { db.close(); return null; }
    const media: SavedSession['media'] = [];
    for (const m of rec.file.media) {
      const row = await get(tx.objectStore('media').get(m.id)) as SavedSession['media'][number] | undefined;
      if (row?.file) media.push(row);
    }
    db.close();
    if (!rec.file.project.clips.length && !media.length) return null;
    return { ...rec, media };
  } catch { return null; }
}

/** Forgets the saved session (after it was restored into a new one, or the user discarded it). */
export async function clearSession() {
  try {
    const db = await open();
    const tx = db.transaction(['project', 'media'], 'readwrite');
    tx.objectStore('project').clear(); tx.objectStore('media').clear();
    await done(tx); db.close();
  } catch { /* nothing to clear */ }
}

// ---------- projects put aside ----------
// Whatever is about to be replaced – by a recording opened as a new project, or by new work started
// without answering the restore question – is kept whole on this shelf until the user deletes it.
export interface KeptProject { id: string; name: string; savedAt: number; clips: number; media: number; bytes: number }
type KeptRow = SavedSession & { id: string };

const changed = new Set<() => void>();
/** Calls back whenever the shelf changes. */
export const onKeptChange = (fn: () => void) => { changed.add(fn); return () => { changed.delete(fn); }; };

/** Puts a session on the shelf. Throws when the browser will not store it, so nothing gets replaced. */
export async function keepProject(s: SavedSession): Promise<string> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const db = await open();
  try {
    const tx = db.transaction('projects', 'readwrite');
    tx.objectStore('projects').put({ id, savedAt: s.savedAt, file: structuredClone(s.file), media: s.media, fonts: s.fonts } satisfies KeptRow, id);
    await done(tx);
  } finally { db.close(); }
  changed.forEach((f) => f());
  return id;
}
export async function keptProjects(): Promise<KeptProject[]> {
  try {
    const db = await open();
    const rows = await get(db.transaction('projects', 'readonly').objectStore('projects').getAll()) as KeptRow[];
    db.close();
    return rows.map((r) => ({ id: r.id, name: r.file.project.name, savedAt: r.savedAt, clips: r.file.project.clips.length, media: r.media.length, bytes: r.media.reduce((n, m) => n + m.file.size, 0) })).sort((a, b) => b.savedAt - a.savedAt);
  } catch { return []; }
}
export async function keptProject(id: string): Promise<SavedSession | null> {
  const db = await open();
  try { return (await get(db.transaction('projects', 'readonly').objectStore('projects').get(id)) as KeptRow | undefined) ?? null; } finally { db.close(); }
}
export async function deleteKept(id: string) {
  const db = await open();
  try { const tx = db.transaction('projects', 'readwrite'); tx.objectStore('projects').delete(id); await done(tx); } finally { db.close(); }
  changed.forEach((f) => f());
}
/**
 * Looks in this browser's storage for files a project names: the last session's and those of the kept
 * projects. Name and size must both match.
 */
export async function findStoredMedia(wanted: { id: string; name: string; size: number }[]): Promise<Map<string, File>> {
  const found = new Map<string, File>();
  if (!wanted.length) return found;
  try {
    const db = await open();
    const look = (rows: { name: string; file: File }[]) => { for (const w of wanted) { const hit = !found.has(w.id) && rows.find((r) => r.name === w.name && r.file.size === w.size); if (hit) found.set(w.id, hit.file); } };
    look(await get(db.transaction('media', 'readonly').objectStore('media').getAll()) as { name: string; file: File }[]);
    if (found.size < wanted.length) for (const p of await get(db.transaction('projects', 'readonly').objectStore('projects').getAll()) as KeptRow[]) look(p.media);
    db.close();
  } catch { /* nothing stored */ }
  return found;
}
/**
 * The same files, held by the browser. Files cut out of a project file stop being readable once that
 * file is saved over or deleted; ones that have been through the browser's storage do not. Where the
 * storage refuses them they are used as they are.
 */
export async function holdFiles<T extends { file: File }>(list: T[]): Promise<T[]> {
  const out: T[] = [];
  for (const [i, m] of list.entries()) {
    const key = `hold-${Date.now()}-${Math.random()}-${i}`;
    try {
      const db = await open();
      try {
        const put = db.transaction('media', 'readwrite'); put.objectStore('media').put(m, key); await done(put);
        const tx = db.transaction('media', 'readwrite'), row = await get(tx.objectStore('media').get(key)) as T | undefined;
        tx.objectStore('media').delete(key); await done(tx);
        out.push(row ?? m); // gone if the auto-saver tidied up in between
      } finally { db.close(); }
    } catch { out.push(m); }
  }
  return out;
}
const projectFonts = (store: Store) => fontFilesFor(store.project.clips.filter((c) => c.kind === 'text').map((c) => c.fontFamily));
/** What is open in the editor right now, in the shape it is stored in. */
export const sessionOf = (store: Store, view?: ViewState): SavedSession => ({
  savedAt: Date.now(), file: { ...store.toJSON(), view }, fonts: projectFonts(store), media: [...store.media.values()].map((m) => ({ id: m.id, name: m.name, type: m.type, file: m.file })),
});

/**
 * Keeps the project saved while the editor is open. Saving starts once `arm()` is called – after
 * the user has answered the "restore the last session?" question, or made a change – so an empty
 * new tab never overwrites the session it is about to offer back.
 */
export class Autosaver {
  status: AutosaveStatus = { state: 'idle' };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private armed = false;
  /** Whether the session saved last time has been dealt with: restored, discarded, or put on the shelf. */
  private settled = false;
  private saving: Promise<void> | null = null;
  private again = false;
  private stored = new Set<string>();
  private listeners = new Set<(s: AutosaveStatus) => void>();
  private off: (() => void)[] = [];

  constructor(private store: Store, private view?: () => ViewState) {
    const schedule = () => this.schedule();
    this.off.push(store.on('change', schedule), store.on('media', schedule));
  }
  onStatus(fn: (s: AutosaveStatus) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private set(s: AutosaveStatus) { this.status = s; this.listeners.forEach((f) => f(s)); }

  arm() { if (!this.armed) { this.armed = true; this.schedule(); } }
  get isArmed() { return this.armed; }
  /** The earlier session was restored or discarded: the next save may take its place. */
  settle() { this.settled = true; }
  setEnabled(on: boolean) {
    try { localStorage.setItem(ENABLED_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
    if (on) this.schedule(); else { clearTimeout(this.timer); this.set({ state: 'off' }); }
  }
  schedule() {
    if (!this.armed) return;
    if (!autosaveEnabled()) { this.set({ state: 'off' }); return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), DELAY);
  }
  /** Saves now (also used before the page goes away). */
  async flush(): Promise<void> {
    if (!this.armed || !autosaveEnabled()) return;
    if (this.saving) { this.again = true; return this.saving; }
    this.saving = this.write().finally(() => { this.saving = null; if (this.again) { this.again = false; this.schedule(); } });
    return this.saving;
  }
  private async write() {
    this.set({ ...this.status, state: 'saving' });
    try {
      // Work can begin without the earlier session ever having been looked at (a recording sent over from
      // the live-TV page, a file dropped beside the restore banner). It is put aside, never written over.
      if (!this.settled) { const earlier = await loadSession(); if (earlier) await keepProject(earlier); this.settled = true; }
      const file: ProjectFile = { ...this.store.toJSON(), view: this.view?.() };
      const db = await open();
      // media first, one file per transaction, so a file the quota refuses does not lose the project
      let skipped = 0;
      for (const m of this.store.media.values()) {
        if (this.stored.has(m.id)) continue;
        try {
          const tx = db.transaction('media', 'readwrite');
          tx.objectStore('media').put({ id: m.id, name: m.name, type: m.type, file: m.file }, m.id);
          await done(tx);
          this.stored.add(m.id);
        } catch { skipped++; }
      }
      const tx = db.transaction(['project', 'media'], 'readwrite');
      tx.objectStore('project').put({ savedAt: Date.now(), file, fonts: projectFonts(this.store) }, 'current');
      // files no longer in the library go
      const keys = await get(tx.objectStore('media').getAllKeys()) as string[];
      for (const k of keys) if (!this.store.media.has(k)) { tx.objectStore('media').delete(k); this.stored.delete(k); }
      await done(tx);
      db.close();
      this.set({ state: 'saved', savedAt: Date.now(), mediaSkipped: skipped || undefined });
    } catch (e) {
      this.set({ state: 'error', error: String((e as Error)?.message ?? e) });
    }
  }
  destroy() { clearTimeout(this.timer); this.off.forEach((f) => f()); }
}
