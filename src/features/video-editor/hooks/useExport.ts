import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useEditor, useI18n } from './useEditor';
import { supportedFormats } from '../engine/exporter';
import { downloadBlob, projectFileName } from '../engine/projectfile';
import { formatBytes, formatTime } from '../engine/state';
import type { ExportResult } from '../engine/types';

const KEY = 'veditor.export';
/** Format, quality and sound are a matter of habit and are remembered; size and frame rate belong to the project unless changed. */
export interface ExportSettings { mime: string; quality: number; mute: boolean; size: { w: number; h: number } | null; fps: number | null }
function remembered(): ExportSettings {
  const base: ExportSettings = { mime: '', quality: 6000000, mute: false, size: null, fps: null };
  try { const { mime, quality, mute } = { ...base, ...JSON.parse(localStorage.getItem(KEY) || '{}') } as ExportSettings; return { ...base, mime, quality, mute }; } catch { return base; }
}

export type ExportState = { state: 'running'; ratio: number; text: string; about: string } | { state: 'failed'; text: string };

/** Export in one press: it starts at once with the settings in force, and the finished file downloads by itself. */
export function useExport(onExported?: (r: ExportResult, fileName: string) => void) {
  const { store, exporter } = useEditor();
  const { t } = useI18n();
  const formats = useMemo(() => supportedFormats(), []);
  const [settings, setSettings] = useState(remembered);
  const [status, setStatus] = useState<ExportState | null>(null);
  const busy = useRef(false);
  const format = formats.find((f) => f.mime === settings.mime) ?? formats[0];

  const change = (patch: Partial<ExportSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try { localStorage.setItem(KEY, JSON.stringify({ mime: next.mime, quality: next.quality, mute: next.mute })); } catch { /* private mode */ }
  };
  const start = async () => {
    if (busy.current) return;
    if (!format) { toast.error(t('export.noSupport')); return; }
    if (store.projectDuration() <= 0) { toast.error(t('export.empty')); return; }
    busy.current = true;
    const p = store.project, before = { width: p.width, height: p.height }, fps = settings.fps ?? p.fps;
    if (settings.size) { p.width = settings.size.w; p.height = settings.size.h; }
    const about = [format.label, ...(format.video ? [`${p.width}×${p.height}`, `${fps} FPS`] : [])].join(' · ');
    setStatus({ state: 'running', ratio: 0, text: t('export.progress', { p: 0, t: formatTime(0, { ms: false }), d: formatTime(store.projectDuration(), { ms: false }) }), about });
    try {
      const out = await exporter.run({ format, fps, videoBitrate: settings.quality, audioBitrate: 192000, muteMonitor: settings.mute }, ({ time, duration, progress }) => {
        setStatus({ state: 'running', ratio: progress, about, text: progress >= 1 ? t('export.finalizing') : t('export.progress', { p: Math.round(progress * 100), t: formatTime(time, { ms: false }), d: formatTime(duration, { ms: false }) }) });
      });
      const name = projectFileName(p.name || 'export', out.ext);
      downloadBlob(out.blob, name);
      setStatus(null);
      toast.success(t('export.saved', { name, size: formatBytes(out.blob.size) }), { duration: 10000 });
      onExported?.(out, name);
    } catch (e) {
      const why = (e as Error)?.message ?? String(e);
      if (why === 'cancelled') { setStatus(null); toast(t('export.cancelled')); }
      else { console.error(e); setStatus({ state: 'failed', text: t('export.error', { e: why }) }); }
    } finally {
      busy.current = false;
      Object.assign(p, before);
    }
  };
  return { formats, format, settings, change, status, start, cancel: () => exporter.cancel(), dismiss: () => setStatus(null) };
}
export type Export = ReturnType<typeof useExport>;
