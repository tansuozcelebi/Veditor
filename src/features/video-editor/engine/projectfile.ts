// ===================== Project files =====================
// A .veditor file holds everything needed to carry on elsewhere: the project, where the user was in it,
// the fonts they brought and the media themselves. A web page never learns where on the disk a file
// came from, so a file that only names its media could not find them again.
//
// Layout: "VEDITOR1", the length of the JSON in 12 digits, the JSON, then the files end to end. Both
// ways the bytes stay on disk – a Blob is put together from, and cut into, references – so the size of
// the project does not matter for memory.
import type { SavedSession } from './autosave';
import type { ProjectFile } from './types';

const MAGIC = 'VEDITOR1', HEAD = MAGIC.length + 12;
interface Packed { id: string; name: string; type: string; size: number }
type PackedFile = ProjectFile & { packed: { media: Packed[]; fonts: Packed[] } };

export function packProject(s: SavedSession): Blob {
  const fonts = s.fonts ?? [];
  const file: PackedFile = { ...s.file, packed: {
    media: s.media.map((m) => ({ id: m.id, name: m.name, type: m.type || m.file.type, size: m.file.size })),
    fonts: fonts.map((f) => ({ id: f.family, name: f.file.name, type: f.file.type, size: f.file.size })),
  } };
  const json = new Blob([JSON.stringify(file)]);
  return new Blob([MAGIC, String(json.size).padStart(12, '0'), json, ...s.media.map((m) => m.file), ...fonts.map((f) => f.file)], { type: 'application/octet-stream' });
}

export class ProjectFileError extends Error {
  constructor(public reason: 'unknown' | 'incomplete') { super(reason); }
}

/** Reads a project file of either kind. A .json one (`packed` false) names its media without holding them. */
export async function readProjectFile(f: File): Promise<{ session: SavedSession; packed: boolean }> {
  const parse = (text: string) => {
    let data: PackedFile;
    try { data = JSON.parse(text) as PackedFile; } catch { throw new ProjectFileError('unknown'); }
    if (data?.app !== 'veditor' || !data.project) throw new ProjectFileError('unknown');
    return data;
  };
  const head = await f.slice(0, HEAD).text();
  if (!head.startsWith(MAGIC)) {
    if (f.size > 100 * 1024 * 1024) throw new ProjectFileError('unknown'); // a video picked by mistake is not worth reading as text
    const file: ProjectFile = parse(await f.text());
    return { session: { savedAt: f.lastModified, file, media: [] }, packed: false };
  }
  const length = Number(head.slice(MAGIC.length));
  if (!Number.isInteger(length) || HEAD + length > f.size) throw new ProjectFileError('incomplete');
  const { packed, ...file } = parse(await f.slice(HEAD, HEAD + length).text());
  let at = HEAD + length;
  const cut = (p: Packed) => { const part = new File([f.slice(at, at + p.size)], p.name, { type: p.type }); at += p.size; return part; };
  const media = packed.media.map((p) => ({ id: p.id, name: p.name, type: p.type, file: cut(p) }));
  const fonts = packed.fonts.map((p) => ({ family: p.id, file: cut(p) }));
  if (at > f.size) throw new ProjectFileError('incomplete');
  return { session: { savedAt: f.lastModified, file, media, fonts }, packed: true };
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000); // a phone asks first, and a large file takes a while
}
export const projectFileName = (name: string, ext: string) => `${(name || 'project').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;
