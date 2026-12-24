import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useEditor, useI18n, usePlayerTime, useStoreEvents } from '../hooks/useEditor';
import { ASPECT_RATIOS, formatTime } from '../engine/state';
import { TransformOverlay } from './TransformOverlay';

export function Preview({ recording, onOpenInspector }: { recording?: boolean; onOpenInspector?: () => void }) {
  const { player, canvas, store } = useEditor();
  const { t } = useI18n();
  const { time, playing } = usePlayerTime();
  useStoreEvents(['change']);
  const stageRef = useRef<HTMLDivElement>(null);
  // monitor settings live on the player so they survive a remount of this panel
  const [muted, setMuted] = useState(player.monitorMuted);
  const [volume, setVolume] = useState(player.monitorVolume);

  useEffect(() => {
    const stage = stageRef.current!;
    canvas.className = 've-preview-canvas';
    // a click plays / pauses, a double click opens the layer under the pointer – so the single click
    // waits a moment to be sure it is not the first half of a double one
    let timer: ReturnType<typeof setTimeout> | undefined;
    canvas.onclick = (e) => { clearTimeout(timer); if (e.detail > 1) return; timer = setTimeout(() => void player.toggle(), 230); };
    stage.appendChild(canvas);
    return () => { clearTimeout(timer); canvas.onclick = null; canvas.remove(); };
  }, [canvas, player]);

  const openLayerAt = (e: React.MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const k = store.project.width / r.width;
    const hit = player.hitTest((e.clientX - r.left) * k, (e.clientY - r.top) * k);
    if (!hit) return;
    e.preventDefault();
    store.selectClips([hit.id]);
    onOpenInspector?.();
  };
  const total = store.projectDuration();
  const { width: pw, height: ph } = store.project;
  const ratio = ASPECT_RATIOS.find(([a, b]) => Math.abs(pw / ph - a / b) < 0.01);
  /** Another shape at the same resolution class: the short side stays, the layers keep their place. */
  const setRatio = (v: string) => {
    const [a, b] = v.split(':').map(Number);
    if (!a || !b) return;
    const short = Math.min(pw, ph), even = (n: number) => Math.round(n / 2) * 2;
    store.pushHistory();
    store.project.width = a >= b ? even((short * a) / b) : short; store.project.height = a >= b ? short : even((short * b) / a);
    store.changed('project');
  };
  return (
    <section className="flex min-h-0 min-w-0 flex-col" id="previewPanel">
      <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center p-3 max-[900px]:p-1.5" id="previewStage" title={t('preview.dblHint')} onDoubleClick={openLayerAt}>
        <TransformOverlay stage={stageRef} />
        {recording && <div className="rec-indicator absolute top-4 right-4 rounded-md bg-black/70 px-2.5 py-1.5 text-xs text-white">REC</div>}
      </div>
      <div className="bg-card grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t px-3 py-1.5 max-[900px]:flex max-[900px]:flex-wrap max-[900px]:justify-between max-[900px]:gap-1 max-[900px]:px-1.5 max-[900px]:py-1">
        <div className="flex items-center">
          <Button id="btnGoStart" variant="ghost" size="icon-sm" title={t('player.goStart')} onClick={() => player.seek(0)}><SkipBack /></Button>
          <Button id="btnBack5" className="max-[900px]:hidden" variant="ghost" size="icon-sm" title={t('player.back5')} onClick={() => player.seek(player.currentTime - 5)}>-5</Button>
          <Button id="btnPrevFrame" variant="ghost" size="icon-sm" title={t('player.prevFrame')} onClick={() => player.stepFrame(-1)}><ChevronLeft /></Button>
          <Button id="btnPlay" variant="secondary" size="icon" title={t('player.play')} onClick={() => void player.toggle()}>{playing ? <Pause /> : <Play />}</Button>
          <Button id="btnNextFrame" variant="ghost" size="icon-sm" title={t('player.nextFrame')} onClick={() => player.stepFrame(1)}><ChevronRight /></Button>
          <Button id="btnFwd5" className="max-[900px]:hidden" variant="ghost" size="icon-sm" title={t('player.fwd5')} onClick={() => player.seek(player.currentTime + 5)}>+5</Button>
          <Button id="btnGoEnd" variant="ghost" size="icon-sm" title={t('player.goEnd')} onClick={() => player.seek(player.duration)}><SkipForward /></Button>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-sm tabular-nums max-[900px]:order-first max-[900px]:text-xs">
          <span id="timeCurrent">{formatTime(time)}</span>
          <span className="text-muted-foreground">/</span>
          <span id="timeTotal" className="text-muted-foreground">{formatTime(total)}</span>
        </div>
        <div className="flex items-center justify-end gap-2">
          <div className="w-28 max-[900px]:w-20"><NativeSelect id="ratioSelect" size="sm" value={ratio ? ratio.join(':') : ''} onChange={(e) => setRatio(e.target.value)} title={t('ratio.title')} aria-label={t('ratio.title')}>
            {!ratio && <NativeSelectOption value="">{t('inspector.custom')}</NativeSelectOption>}
            {ASPECT_RATIOS.map(([a, b]) => <NativeSelectOption key={`${a}:${b}`} value={`${a}:${b}`}>{a}:{b}</NativeSelectOption>)}
          </NativeSelect></div>
          <div className="w-36 max-[900px]:hidden"><NativeSelect id="viewMode" size="sm" defaultValue="composite" onChange={(e) => { player.viewMode = e.target.value as 'composite' | 'grid'; }} title={t('player.viewMode')}>
            <NativeSelectOption value="composite">{t('player.composite')}</NativeSelectOption>
            <NativeSelectOption value="grid">{t('player.grid')}</NativeSelectOption>
          </NativeSelect></div>
          <Button id="btnMonitorMute" variant="ghost" size="icon-sm" title={t('player.mute')} onClick={() => { player.ensureAudio(); const m = !muted; setMuted(m); player.setMonitorMuted(m); }}>{muted ? <VolumeX /> : <Volume2 />}</Button>
          <Slider id="monitorVolume" className="w-20 max-[900px]:hidden" min={0} max={1} step={0.01} value={[volume]} onValueChange={(v) => { player.ensureAudio(); setVolume(v[0]); player.setMonitorVolume(v[0]); }} />
          <Button id="btnFullscreen" variant="ghost" size="icon-sm" title={t('player.fullscreen')} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void stageRef.current?.requestFullscreen?.(); }}><Maximize2 /></Button>
        </div>
      </div>
    </section>
  );
}
