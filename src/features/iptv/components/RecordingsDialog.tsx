import { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { formatBytes, formatTime } from '@/features/video-editor';
import { useI18n } from '../engine/i18n';
import { deleteRecording, type SavedRecording } from '../engine/recordings';

/** Every recording this browser holds: download it, open it in the editor, or delete it. */
export function RecordingsDialog({ list, onClose, onSendToEditor }: { list: SavedRecording[]; onClose: () => void; onSendToEditor?: (file: File) => void }) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent id="recordings" className="dark bg-background text-foreground flex max-h-[80dvh] flex-col gap-3">
        <div className="pr-8"><DialogTitle>{t('recs.title')}</DialogTitle><DialogDescription>{t('recs.desc')}</DialogDescription></div>
        <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          {!list.length && <li className="text-muted-foreground text-sm">{t('recs.none')}</li>}
          {list.map((r) => (
            <li key={r.id} data-recording={r.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
              <span className="min-w-40 flex-1"><span className="block truncate text-sm font-medium">{r.fileName}</span>
                <span className="text-muted-foreground text-xs">{new Date(r.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} · {formatTime(r.durationMs / 1000, { ms: false })} · {formatBytes(r.blob.size)}</span></span>
              {onSendToEditor && <Button size="sm" onClick={() => { onClose(); onSendToEditor(new File([r.blob], r.fileName, { type: r.mimeType })); }}>{t('rec.toEditor')}</Button>}
              <SaveLink rec={r} label={t('rec.download')} />
              <Button size="icon-sm" variant="ghost" aria-label={t('recs.delete')} title={t('recs.delete')} onClick={() => { if (window.confirm(t('recs.confirm', { name: r.fileName }))) void deleteRecording(r.id); }}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
function SaveLink({ rec, label }: { rec: SavedRecording; label: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const u = URL.createObjectURL(rec.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [rec.blob]);
  return <Button size="icon-sm" variant="outline" asChild><a href={url} download={rec.fileName} aria-label={label} title={label}><Download /></a></Button>;
}
