import { useEffect, useRef, useState } from 'react';
import { History, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useEditor, useI18n } from '../hooks/useEditor';
import { useImportFiles } from '../hooks/useImportFiles';
import { clearSession, loadSession, type AutosaveStatus, type SavedSession } from '../engine/autosave';
import { cn } from '@/lib/utils';

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * On a fresh editor with nothing in it, offers the session saved last time in this browser. Saving
 * starts once that question is answered, or as soon as the user starts on something new.
 */
export function RestoreBanner() {
  const { store, autosave, ui } = useEditor();
  const { t } = useI18n();
  const importFiles = useImportFiles();
  const [saved, setSaved] = useState<SavedSession | null>(null);
  const [busy, setBusy] = useState(false);
  // a ref too: the restore's own imports must not count as "starting on something new"
  const restoring = useRef(false);

  useEffect(() => {
    if (ui.restoreChecked) { autosave.arm(); return; }
    ui.restoreChecked = true;
    const empty = !store.project.clips.length && !store.media.size;
    if (!empty) { autosave.arm(); return; }
    let alive = true;
    void loadSession().then((s) => { if (!alive) return; if (s) setSaved(s); else autosave.arm(); });
    return () => { alive = false; };
  }, [store, autosave, ui]);

  // starting on something new answers the question too: the new work is what gets saved from now on
  useEffect(() => {
    if (!saved) return;
    const fresh = () => { if (!restoring.current) { setSaved(null); autosave.arm(); } };
    const off = store.on('change', fresh), offM = store.on('media', fresh);
    return () => { off(); offM(); };
  }, [saved, store, autosave]);

  if (!saved) return null;

  const restore = async () => {
    setBusy(true);
    restoring.current = true;
    try {
      const files = saved.media.map((r) => (r.file instanceof File ? r.file : new File([r.file], r.name, { type: r.type })));
      const added = await importFiles(files);
      // match the stored items to the freshly imported ones by name (import order can differ)
      const pool = [...added];
      const map = new Map<string, string>();
      for (const r of saved.media) { const i = pool.findIndex((m) => m.name === r.name); if (i >= 0) { map.set(r.id, pool[i].id); pool.splice(i, 1); } }
      const project = saved.file.project;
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
      toast.success(t('autosave.restored', { n: project.clips.length }));
      if (dropped) toast.error(t('project.missingDropped', { n: dropped }));
    } finally {
      restoring.current = false;
      setBusy(false);
      setSaved(null);
      autosave.arm();
    }
  };
  const discard = async () => { setSaved(null); await clearSession(); autosave.arm(); };

  return (
    <div id="restoreBanner" role="status" className="flex flex-wrap items-center gap-2 border-b border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-sm">
      <History className="size-4 shrink-0 text-sky-400" />
      <span className="min-w-0 flex-1">
        {t('autosave.found', { name: saved.file.project.name || '—', time: time(saved.savedAt), n: saved.file.project.clips.length, m: saved.media.length })}
      </span>
      <Button id="btnRestoreSession" size="xs" disabled={busy} onClick={() => void restore()}>{busy ? t('autosave.restoring') : t('autosave.restore')}</Button>
      <Button id="btnDiscardSession" size="xs" variant="ghost" disabled={busy} onClick={() => void discard()}><X /> {t('autosave.discard')}</Button>
    </div>
  );
}

/** "Saved 12:03" beside the project name. */
export function AutosaveIndicator() {
  const { autosave } = useEditor();
  const { t } = useI18n();
  const [s, setS] = useState<AutosaveStatus>(autosave.status);
  useEffect(() => autosave.onStatus(setS), [autosave]);
  if (s.state === 'idle') return null;
  const label = s.state === 'saving' ? t('autosave.saving')
    : s.state === 'saved' ? t('autosave.saved', { time: s.savedAt ? time(s.savedAt) : '' })
    : s.state === 'off' ? t('autosave.off')
    : t('autosave.failed');
  return (
    <span id="autosaveStatus" data-state={s.state}
      title={s.state === 'error' ? s.error : s.mediaSkipped ? t('autosave.mediaSkipped', { n: s.mediaSkipped }) : t('autosave.hint')}
      className={cn('text-muted-foreground shrink-0 text-[11px] max-[900px]:hidden', s.state === 'error' && 'text-destructive', s.mediaSkipped && 'text-amber-400')}>
      {s.state === 'saved' ? '✓ ' : s.state === 'error' ? '⚠ ' : ''}{label}
    </span>
  );
}
