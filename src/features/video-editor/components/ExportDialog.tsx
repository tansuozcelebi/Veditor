import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Field } from './Field';
import { useEditor, useI18n } from '../hooks/useEditor';
import type { Export } from '../hooks/useExport';
import { RESOLUTIONS, formatDurationShort } from '../engine/state';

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
        {running && <p className="text-muted-foreground text-xs leading-relaxed">{t('export.realtimeNote', { d: formatDurationShort(store.projectDuration()) })}</p>}
        <DialogFooter>
          {running
            ? <Button variant="destructive" data-testid="export-cancel" onClick={job.cancel}>{t('export.cancel')}</Button>
            : <Button variant="outline" data-testid="export-close" onClick={job.dismiss}>{t('export.close')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What the export button makes; every change is in force at once. */
export function ExportSettingsDialog({ job, onClose }: { job: Export; onClose: () => void }) {
  const { store } = useEditor();
  const { t } = useI18n();
  const { settings, change, formats, format } = job;
  const p = store.project, size = settings.size, key = (r: { w: number; h: number }) => `${r.w}×${r.h}`;
  const sizes = RESOLUTIONS.filter((r) => r.w !== p.width || r.h !== p.height);
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent id="exportSettings" className="dark bg-background text-foreground">
        <DialogHeader><DialogTitle>{t('export.settings')}</DialogTitle><DialogDescription>{t('export.settingsHint')}</DialogDescription></DialogHeader>
        <Field label={t('export.format')}>
          <NativeSelect id="exFormat" size="sm" value={format?.mime ?? ''} onChange={(e) => change({ mime: e.target.value })}>
            {formats.map((f) => <NativeSelectOption key={f.mime} value={f.mime}>{f.video ? f.label : `${f.label} – ${t('export.audioOnly')}`}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('export.resolution')}>
            <NativeSelect id="exRes" size="sm" value={size ? key(size) : ''} onChange={(e) => { const r = sizes.find((x) => key(x) === e.target.value); change({ size: r ? { w: r.w, h: r.h } : null }); }}>
              <NativeSelectOption value="">{key({ w: p.width, h: p.height })}</NativeSelectOption>
              {sizes.map((r) => <NativeSelectOption key={r.label} value={key(r)}>{r.label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label={t('export.fps')}>
            <NativeSelect id="exFps" size="sm" value={String(settings.fps ?? p.fps)} onChange={(e) => change({ fps: Number(e.target.value) === p.fps ? null : Number(e.target.value) })}>
              {[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map((f) => <NativeSelectOption key={f} value={String(f)}>{f}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
        <Field label={t('export.quality')}>
          <NativeSelect id="exQ" size="sm" value={String(settings.quality)} onChange={(e) => change({ quality: Number(e.target.value) })}>
            <NativeSelectOption value="2000000">{t('export.qLow')}</NativeSelectOption><NativeSelectOption value="6000000">{t('export.qMed')}</NativeSelectOption>
            <NativeSelectOption value="12000000">{t('export.qHigh')}</NativeSelectOption><NativeSelectOption value="25000000">{t('export.qUltra')}</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Label className="text-muted-foreground gap-2 text-xs"><Switch id="exMute" checked={settings.mute} onCheckedChange={(mute) => change({ mute })} /> {t('export.muteMonitor')}</Label>
      </DialogContent>
    </Dialog>
  );
}
