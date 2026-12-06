import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowDownToLine, ArrowRightToLine, Plus, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useEditor, useI18n, useStoreEvents } from '../hooks/useEditor';
import { useImportFiles } from '../hooks/useImportFiles';
import { ACCEPT_ATTRIBUTE } from '../engine/media';
import { formatDurationShort, formatTime } from '../engine/state';
import { cn } from '@/lib/utils';

/**
 * Source monitor: plays one media item on its own, next to the timeline monitor.
 * It shows whatever is selected in the library and anything dropped straight onto it, so a clip can
 * be watched before it is placed. It never shares the timeline's clock – only one of the two plays
 * at a time, so their audio cannot overlap.
 */
export function SourcePlayer({ mediaId, onSelect, onAdd, onInsert, onOverwrite }: {
  mediaId: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (mediaId: string) => void;
  /** Three-point edits of the marked range onto the timeline. */
  onInsert?: (mediaId: string) => void;
  onOverwrite?: (mediaId: string) => void;
}) {
  const { store, player } = useEditor();
  const { t } = useI18n();
  useStoreEvents(['media', 'marks']);
  const importFiles = useImportFiles();
  const mediaRef = useRef<HTMLVideoElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const m = mediaId ? store.media.get(mediaId) ?? null : null;

  // the timeline monitor takes over the speakers when it starts
  useEffect(() => player.on('play', () => mediaRef.current?.pause()), [player]);

  const drop = async (e: DragEvent) => {
    setDragOver(false);
    const id = e.dataTransfer.getData('application/x-veditor-media');
    if (id && store.media.has(id)) { e.preventDefault(); onSelect(id); return; }
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    const added = await importFiles([...e.dataTransfer.files]);
    if (added.length) onSelect(added[0].id);
  };

  return (
    <section className="bg-card flex min-h-0 min-w-0 flex-col" id="sourcePanel">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <h2 className="truncate text-sm font-semibold" title={m?.name}>{m ? m.name : t('source.title')}</h2>
        <div className="flex shrink-0 gap-1.5">
          <Button id="btnSourceOpen" variant="outline" size="xs" title={t('source.open')} onClick={() => fileInput.current?.click()}><Upload /></Button>
          <Button id="btnSourceAdd" size="xs" disabled={!m} title={t('source.add')} onClick={() => m && onAdd(m.id)}><Plus /> {t('source.addShort')}</Button>
        </div>
      </div>
      <input
        ref={fileInput} type="file" id="sourceFileInput" multiple accept={ACCEPT_ATTRIBUTE} hidden
        onChange={async (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; const added = await importFiles(files); if (added.length) onSelect(added[0].id); }}
      />
      <div
        id="sourceStage"
        className={cn('relative flex min-h-0 flex-1 items-center justify-center bg-black/60 p-1', dragOver && 'drag-over')}
        onDragOver={(e) => { const types = [...e.dataTransfer.types]; if (types.includes('Files') || types.includes('application/x-veditor-media')) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => void drop(e)}
      >
        {m && m.kind === 'image' && <img id="sourceImage" src={m.url} alt={m.name} className="max-h-full max-w-full object-contain" />}
        {m && m.kind !== 'image' && (
          <video
            // a new element per item: reusing one keeps the previous frame visible while the next loads
            key={m.id}
            ref={mediaRef}
            id="sourceVideo"
            src={m.url}
            controls
            playsInline
            className={cn('max-h-full max-w-full', m.kind === 'audio' ? 'w-full' : 'object-contain')}
            onPlay={() => player.pause()}
          />
        )}
        {!m && (
          <div className="text-muted-foreground pointer-events-none flex flex-col items-center gap-2 p-4 text-center text-xs" id="sourceEmpty">
            <div className="text-3xl">🎬</div>
            <p>{t('source.empty')}</p>
          </div>
        )}
      </div>
      {m && <MarkBar mediaId={m.id} duration={m.kind === 'image' ? 0 : m.duration} video={mediaRef} onInsert={onInsert} onOverwrite={onOverwrite} />}
      {m && (
        <div className="text-muted-foreground flex items-center gap-2 border-t px-3 py-1.5 text-[11px]">
          <Badge variant="secondary" className="text-[10px] uppercase">{t('kind.' + m.kind)}</Badge>
          <span>{formatDurationShort(m.duration)}</span>
          {m.width > 0 && <span>{m.width}×{m.height}</span>}
          {m.transcoded && <span title={t(m.convertedBy === 'server' ? 'source.convertedServer' : 'source.convertedBrowser')}>↻</span>}
        </div>
      )}
    </section>
  );
}

/** In / Out of the source, shown over its length, with the three-point edit buttons. */
function MarkBar({ mediaId, duration, video, onInsert, onOverwrite }: {
  mediaId: string; duration: number; video: React.RefObject<HTMLVideoElement | null>;
  onInsert?: (id: string) => void; onOverwrite?: (id: string) => void;
}) {
  const { store } = useEditor();
  const { t } = useI18n();
  const marks = store.sourceMarks.get(mediaId) ?? { in: null, out: null };
  const mark = (which: 'in' | 'out') => { store.setActiveMonitor('source'); store.setSourceMark(mediaId, which, video.current?.currentTime ?? 0); };
  const a = marks.in ?? 0, b = marks.out ?? duration;
  const pct = (v: number) => `${duration ? (v / duration) * 100 : 0}%`;
  const has = marks.in != null || marks.out != null;
  return (
    <div className="flex flex-col gap-1.5 border-t px-3 py-1.5" id="sourceMarks" data-in={marks.in ?? ''} data-out={marks.out ?? ''}>
      {duration > 0 && (
        <div className="bg-muted relative h-1.5 rounded" aria-hidden>
          <div className="absolute inset-y-0 rounded bg-sky-500/70" style={{ left: pct(a), width: pct(Math.max(0, b - a)) }} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {duration > 0 && (
          <>
            <Button id="btnMarkIn" variant="outline" size="xs" title={t('tp.markInHint')} onClick={() => mark('in')}><ArrowRightToLine /> I</Button>
            <Button id="btnMarkOut" variant="outline" size="xs" title={t('tp.markOutHint')} onClick={() => mark('out')}>O <ArrowRightToLine className="rotate-180" /></Button>
            <span className="text-muted-foreground font-mono text-[10px] tabular-nums" id="sourceMarkRange">
              {formatTime(a, { ms: false })}–{formatTime(b, { ms: false })}
            </span>
            {has && <Button id="btnMarkClear" variant="ghost" size="icon-xs" title={t('tp.clear')} onClick={() => store.clearMarks('source', mediaId)}><X /></Button>}
          </>
        )}
        <div className="ml-auto flex gap-1">
          <Button id="btnInsertEdit" variant="outline" size="xs" title={t('tp.insertHint')} disabled={!onInsert} onClick={() => onInsert?.(mediaId)}><ArrowDownToLine /> {t('tp.insert')}</Button>
          <Button id="btnOverwriteEdit" variant="outline" size="xs" title={t('tp.overwriteHint')} disabled={!onOverwrite} onClick={() => onOverwrite?.(mediaId)}><ArrowDownToLine /> {t('tp.overwrite')}</Button>
        </div>
      </div>
    </div>
  );
}
