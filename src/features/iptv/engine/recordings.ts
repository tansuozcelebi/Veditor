// ===================== Finished recordings, kept in the browser =====================
// A recording cannot be made again, so it is stored the moment it exists – before it is converted,
// downloaded or sent to the editor – and stays until the user deletes it.
import type { Recording } from './recorder';

const DB = 'veditor-recordings', STORE = 'recordings';
export interface SavedRecording { id: string; at: number; fileName: string; mimeType: string; durationMs: number; blob: Blob }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function write(body: (s: IDBObjectStore) => void) {
  const db = await open();
  try {
    await new Promise<void>((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); body(tx.objectStore(STORE)); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
  } finally { db.close(); }
  listeners.forEach((f) => f());
}
const listeners = new Set<() => void>();
export const onRecordings = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

/** Stores a recording; with `id`, in place of the earlier form of the same one (before conversion). Throws if the browser refuses. */
export async function saveRecording(rec: Recording, id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`): Promise<string> {
  await write((s) => { s.put({ id, at: Date.now(), fileName: rec.fileName, mimeType: rec.mimeType, durationMs: rec.durationMs, blob: rec.blob } satisfies SavedRecording); });
  return id;
}
export const deleteRecording = (id: string) => write((s) => { s.delete(id); });
export async function savedRecordings(): Promise<SavedRecording[]> {
  try {
    const db = await open();
    return await new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).getAll(); q.onsuccess = () => { res((q.result as SavedRecording[]).sort((a, b) => b.at - a.at)); db.close(); }; q.onerror = () => { rej(q.error); db.close(); }; });
  } catch { return []; }
}
