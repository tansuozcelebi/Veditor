import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useEditor, useI18n } from '../hooks/useEditor';
import { deleteKept, type KeptProject } from '../engine/autosave';
import { openKept } from '../engine/handoff';
import { formatBytes } from '../engine/state';

/** The projects that made way for another one, to open again or to delete. */
export function KeptProjectsDialog({ projects, onClose }: { projects: KeptProject[]; onClose: () => void }) {
  const session = useEditor();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const open = async (p: KeptProject) => {
    setBusy(true);
    try {
      const missing = await openKept(session, p.id);
      toast.success(t('kept.opened', { name: p.name || '—' }));
      if (missing) toast.warning(t('handoff.missing', { n: missing }), { duration: 10000 });
      onClose();
    } catch (e) { toast.error(t('kept.failed', { e: String((e as Error)?.message ?? e) })); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent id="keptProjects" className="dark bg-background text-foreground flex max-h-[80dvh] flex-col gap-3">
        <div className="pr-8"><DialogTitle>{t('kept.title')}</DialogTitle><DialogDescription>{t('kept.desc')}</DialogDescription></div>
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {!projects.length && <li className="text-muted-foreground text-sm">{t('kept.none')}</li>}
          {projects.map((p) => (
            <li key={p.id} data-kept={p.id} className="flex items-center gap-2 rounded-md border px-3 py-2">
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{p.name || '—'}</span>
                <span className="text-muted-foreground text-xs">{t('kept.row', { time: new Date(p.savedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }), n: p.clips, m: p.media, size: formatBytes(p.bytes) })}</span></span>
              <Button size="sm" disabled={busy} onClick={() => void open(p)}>{t('kept.open')}</Button>
              <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={t('kept.delete')} title={t('kept.delete')} onClick={() => { if (window.confirm(t('kept.confirm', { name: p.name || '—' }))) void deleteKept(p.id); }}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
