import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useEditor, useI18n } from './useEditor';
import { supportedFormats } from '../engine/exporter';
import { downloadBlob, projectFileName } from '../engine/projectfile';
import { formatBytes, formatTime } from '../engine/state';
import type { ExportResult } from '../engine/types';

const KEY = 'veditor.export';
/** Format, quality and sound are a matter of habit and are remembered; the frame rate belongs to the project unless changed. */
export interface ExportSettings { mime: string; quality: number; mute: boolean; fps: number | null }
export interface ExportSize { w: number; h: number; /** Its shorter side: 720, 1080 … */ short: number }
function remembered(): ExportSettings {
  const base: ExportSettings = { mime: '', quality: 6000000, mute: false, fps: null };
  try { const { mime, quality, mute } = { ...base, ...JSON.parse(localStorage.getItem(KEY) || '{}') } as ExportSettings; return { ...base, mime, quality, mute }; } catch { return base; }
}

export type ExportState = { state: 'running'; realtime: boolean; ratio: number; text: string; about: string } | { state: 'failed'; text: string };

/** The project's shape in the usual sizes, its own among them. Encoders take even numbers only. */
export function exportSizes(w: number, h: number): ExportSize[] {
  const own = Math.min(w, h), even = (v: number) => Math.round(v / 2) * 2;
  return [...new Set([480, 720, 1080, 2160, own])].sort((a, b) => a - b).map((short) => ({ short, w: even((w * short) / own), h: even((h * short) / own) }));
}
/** The quality setting is the bit rate at 1080p; other sizes get their share. */
export const bitrateFor = (quality: number, s: { w: number; h: number }) => Math.round(quality * Math.pow((s.w * s.h) / (1920 * 1080), 0.75));

/** Picking a size starts the export; the finished file downloads by itself. */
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
  const start = async (size?: ExportSize) => {
    if (busy.current) return;
    if (!format) { toast.error(t('export.noSupport')); return; }
    if (store.projectDuration() <= 0) { toast.error(t('export.empty')); return; }
    busy.current = true;
    const p = store.project, before = { width: p.width, height: p.height }, fps = settings.fps ?? p.fps;
    if (size && format.video) { p.width = size.w; p.height = size.h; }
    const about = [format.label, ...(format.video ? [`${p.width}×${p.height}`, `${fps} FPS`] : [])].join(' · ');
    const began = performance.now();
    // a phone that goes to sleep stops working on the file
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    setStatus({ state: 'running', realtime: false, ratio: 0, text: t('export.progress', { p: 0, t: formatTime(0, { ms: false }), d: formatTime(store.projectDuration(), { ms: false }) }), about });
    try {
      const out = await exporter.run({ format, fps, videoBitrate: bitrateFor(settings.quality, { w: p.width, h: p.height }), audioBitrate: 192000, muteMonitor: settings.mute }, ({ time, duration, progress, realtime = false }) => {
        const spent = (performance.now() - began) / 1000, left = progress > 0.03 && spent > 2 ? ` · ${t('export.left', { d: formatTime((spent / progress) * (1 - progress), { ms: false }) })}` : '';
        setStatus({ state: 'running', realtime, ratio: progress, about, text: progress >= 1 ? t('export.finalizing') : t('export.progress', { p: Math.round(progress * 100), t: formatTime(time, { ms: false }), d: formatTime(duration, { ms: false }) }) + left });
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
      void awake?.release().catch(() => {});
      Object.assign(p, before);
    }
  };
  return { formats, format, settings, change, status, start, cancel: () => exporter.cancel(), dismiss: () => setStatus(null) };
}
export type Export = ReturnType<typeof useExport>;
