import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useEditor, useI18n } from '../hooks/useEditor';
import { findStoredMedia, type SavedSession } from '../engine/autosave';
import { cn } from '@/lib/utils';

/**
 * A project file without its media: finds them in the library and in this browser's storage, and asks
 * for the rest.
 */
export function OpenProjectDialog({ data, onLoad, onOpenChange }: { data: SavedSession; onLoad: (s: SavedSession) => Promise<unknown>; onOpenChange: (o: boolean) => void }) {
  const { store } = useEditor();
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Map<string, File>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const needed = data.file.media ?? [];

  useEffect(() => {
    let alive = true;
    const here = new Map<string, File>();
    for (const m of needed) { const hit = [...store.media.values()].find((x) => x.name === m.name && x.size === m.size); if (hit) here.set(m.id, hit.file); }
    setFiles(here);
    void findStoredMedia(needed.filter((m) => !here.has(m.id))).then((found) => { if (alive && found.size) setFiles((f) => new Map([...found, ...f])); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const choose = (list: File[]) => setFiles((f) => {
    const next = new Map(f);
    for (const m of needed) { const same = list.filter((x) => x.name === m.name), hit = same.find((x) => x.size === m.size) ?? same[0]; if (hit) next.set(m.id, hit); }
    return next;
  });
  const load = async () => {
    setBusy(true);
    try { await onLoad({ ...data, media: needed.flatMap((m) => { const file = files.get(m.id); return file ? [{ id: m.id, name: m.name, type: file.type, file }] : []; }) }); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent id="openProjectDialog">
        <DialogHeader><DialogTitle>{t('project.openTitle')}</DialogTitle><DialogDescription>{t('project.relinkHint')}</DialogDescription></DialogHeader>
        <div className="grid max-h-[50dvh] gap-1 overflow-y-auto text-sm">
          {needed.map((m) => { const hit = files.has(m.id); return (
            <div key={m.id} data-found={hit} className="flex justify-between gap-2 border-b py-1"><span className="truncate">{m.name}</span><span className={cn('shrink-0', hit ? 'text-green-500' : 'text-destructive')}>{hit ? '✓ ' + t('project.found') : '✕ ' + t('project.missing')}</span></div>
          ); })}
        </div>
        <input ref={fileInput} id="relinkInput" type="file" multiple hidden onChange={(e) => { choose([...(e.target.files || [])]); e.target.value = ''; }} />
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>{t('project.chooseFiles')}</Button>
          <Button id="btnLoadProject" disabled={busy} onClick={() => void load()}>{t('project.load')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
