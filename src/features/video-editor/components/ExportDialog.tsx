import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Field } from './Field';
import { useEditor, useI18n } from '../hooks/useEditor';
import { bitrateFor, exportSizes, type Export, type ExportSize } from '../hooks/useExport';
import { formatBytes, formatDurationShort } from '../engine/state';

/** While an export runs: how far it is, and a way to stop it. It closes by itself once the file downloads. */
export function ExportDialog({ job }: { job: Export }) {
  const { store } = useEditor();
  const { t } = useI18n();
  const s = job.status;
  if (!s) return null;
  const running = s.state === 'running';
  return (
    // a stray tap beside the dialog must not throw a long export away
    <Dialog open onOpenChange={() => (running ? job.cancel() : job.dismiss())}>
      <DialogContent id="exportDialog" className="dark bg-background text-foreground" onInteractOutside={(e) => { if (running) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>{t('export.title')}</DialogTitle><DialogDescription>{running ? s.about : t('export.failedHint')}</DialogDescription></DialogHeader>
        {running && <div className="bg-muted h-2 overflow-hidden rounded-full"><div id="exBar" className="h-full bg-red-500 transition-[width]" style={{ width: `${(s.ratio * 100).toFixed(1)}%` }} /></div>}
        <p id="exStatus" role="status" className={running ? 'text-sm tabular-nums' : 'text-destructive text-sm'}>{s.text}</p>
        {running && <p className="text-muted-foreground text-xs leading-relaxed">{s.realtime ? t('export.realtimeNote', { d: formatDurationShort(store.projectDuration()) }) : t('export.fastNote')}</p>}
        <DialogFooter>
          {running
            ? <Button variant="destructive" data-testid="export-cancel" onClick={job.cancel}>{t('export.cancel')}</Button>
            : <Button variant="outline" data-testid="export-close" onClick={job.dismiss}>{t('export.close')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What to make. Each size is a button that starts at once: there is no separate start, and no download to press afterwards. */
export function ExportChooser({ job, onClose }: { job: Export; onClose: () => void }) {
  const { store } = useEditor();
  const { t } = useI18n();
  const { settings, change, formats, format } = job;
  const p = store.project, own = Math.min(p.width, p.height), duration = store.projectDuration();
  const go = (size?: ExportSize) => { onClose(); void job.start(size); };
  const about = (video: number) => `~${formatBytes(((video + 192000) / 8) * duration)}`;
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent id="exportChooser" className="dark bg-background text-foreground max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader><DialogTitle>{t('export.choose')}</DialogTitle><DialogDescription>{t('export.chooseHint')}</DialogDescription></DialogHeader>
        <div className="grid gap-2">
          {format?.video === false
            ? <Button data-size="audio" size="lg" className="h-14 justify-between px-4" onClick={() => go()}><span className="font-semibold">{t('export.audioOnly')}</span><span className="text-xs opacity-75">{about(0)}</span></Button>
            : exportSizes(p.width, p.height).map((s) => (
              <Button key={s.short} data-size={s.short} size="lg" variant={s.short === own ? 'default' : 'secondary'} className="h-14 justify-between px-4" onClick={() => go(s)}>
                <span className="flex min-w-0 flex-col items-start leading-tight">
                  <span className="font-semibold">{s.short === 2160 ? '4K' : `${s.short}p`}{s.short === own && ` · ${t('export.own')}`}</span>
                  <span className="max-w-full truncate text-xs font-normal opacity-75">{t(s.short < 720 ? 'export.forShare' : s.short < 1080 ? 'export.forFast' : s.short < 2160 ? 'export.forSharp' : 'export.forBig')}</span>
                </span>
                <span className="flex flex-col items-end text-xs leading-tight font-normal tabular-nums opacity-75"><span>{s.w}×{s.h}</span><span>{about(bitrateFor(settings.quality, s))}</span></span>
              </Button>
            ))}
        </div>
        <div className="grid grid-cols-2 gap-3 border-t pt-3">
          <Field label={t('export.format')} className="col-span-2">
            <NativeSelect id="exFormat" size="sm" value={format?.mime ?? ''} onChange={(e) => change({ mime: e.target.value })}>
              {formats.map((f) => <NativeSelectOption key={f.mime} value={f.mime}>{f.video ? f.label : `${f.label} – ${t('export.audioOnly')}`}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label={t('export.quality')}>
            <NativeSelect id="exQ" size="sm" value={String(settings.quality)} onChange={(e) => change({ quality: Number(e.target.value) })}>
              <NativeSelectOption value="2000000">{t('export.qLow')}</NativeSelectOption><NativeSelectOption value="6000000">{t('export.qMed')}</NativeSelectOption>
              <NativeSelectOption value="12000000">{t('export.qHigh')}</NativeSelectOption><NativeSelectOption value="25000000">{t('export.qUltra')}</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field label={t('export.fps')}>
            <NativeSelect id="exFps" size="sm" value={String(settings.fps ?? p.fps)} onChange={(e) => change({ fps: Number(e.target.value) === p.fps ? null : Number(e.target.value) })}>
              {[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map((f) => <NativeSelectOption key={f} value={String(f)}>{f}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
        <Label className="text-muted-foreground gap-2 text-xs"><Switch id="exMute" checked={settings.mute} onCheckedChange={(mute) => change({ mute })} /> {t('export.muteMonitor')}</Label>
      </DialogContent>
    </Dialog>
  );
}
