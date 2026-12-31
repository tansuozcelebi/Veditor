import { useEffect, useRef, useState } from 'react';
import { AudioLines, ArrowUpFromLine, BookmarkPlus, Captions, MicVocal, Copy, FoldHorizontal, ListX, Music, SquareArrowOutUpLeft, Redo2, Scissors, Search, Smile, Snowflake, Trash2, Type, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Timeline, type TimelineHooks } from '../engine/timeline';
import { STICKERS } from '../engine/textanim';
import { useEditor, useI18n, useStoreEvents } from '../hooks/useEditor';

export interface TimelineActions {
  split: () => void; deleteSelected: () => void; duplicate: () => void; detachAudio: () => void; crossfade: () => void; addText: () => void; addMagnifier: () => void;
  rippleDelete: () => void; closeGap: () => void; addMarker: () => void; autoCaptions: () => void; lyrics: () => void; importCaptions: (file: File) => unknown;
  lift: () => void; extract: () => void; addSticker: (emoji: string) => unknown; freeze: () => void;
  addTrack: (kind: 'video' | 'audio') => void; onDropMedia: (mediaId: string, trackId: string, time: number) => void; onDropFiles: (files: File[], trackId: string, time: number) => void;
  revealMedia: (mediaId: string) => void;
  /** The marker between two touching clips was clicked. */
  junction?: (clipId: string) => void;
}

export function TimelinePanel({ actions, timelineRef }: { actions: TimelineActions; timelineRef: React.MutableRefObject<Timeline | null> }) {
  const { store, player, ui } = useEditor();
  const ccRef = useRef<HTMLInputElement>(null);
  const { t } = useI18n();
  useStoreEvents(['selection', 'history', 'change', 'marks']);
  const refs = { body: useRef<HTMLDivElement>(null), rulerWrap: useRef<HTMLDivElement>(null), ruler: useRef<HTMLCanvasElement>(null), headers: useRef<HTMLDivElement>(null), lanes: useRef<HTMLDivElement>(null), lanesInner: useRef<HTMLDivElement>(null), playhead: useRef<HTMLDivElement>(null) };
  const [zoom, setZoom] = useState(35);
  const [snap, setSnap] = useState(true);
  const [menuClip, setMenuClip] = useState<string | null>(null);
  const menuOpenedAt = useRef(0);
  const actionsRef = useRef(actions); actionsRef.current = actions;

  useEffect(() => {
    const hooks: TimelineHooks = {
      onDropMedia: (m, tr, time) => actionsRef.current.onDropMedia(m, tr, time),
      onDropFiles: (files, tr, time) => actionsRef.current.onDropFiles(files, tr, time),
      onZoom: (v) => setZoom(v),
      onJunction: (id) => actionsRef.current.junction?.(id),
    };
    const tl = new Timeline(store, player, {
      body: refs.body.current!, rulerWrap: refs.rulerWrap.current!, ruler: refs.ruler.current!, headers: refs.headers.current!,
      lanes: refs.lanes.current!, lanesInner: refs.lanesInner.current!, playhead: refs.playhead.current!,
    }, hooks);
    timelineRef.current = tl; ui.timeline = tl;
    // restore the zoom / scroll position from the previous mount of this session
    if (ui.timelinePps) { tl.pps = ui.timelinePps; tl.render(); }
    if (ui.timelineScrollLeft) refs.body.current!.scrollLeft = ui.timelineScrollLeft;
    setZoom(tl.zoomSliderValue());
    return () => {
      ui.timelinePps = tl.pps; ui.timelineScrollLeft = refs.body.current?.scrollLeft ?? 0;
      tl.destroy(); timelineRef.current = null; ui.timeline = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, player]);

  useEffect(() => { if (timelineRef.current) timelineRef.current.snap = snap; }, [snap, timelineRef]);

  const n = store.selection.clipIds.size;
  const single = n === 1 ? store.selectedClips()[0] : null;
  const hasRange = store.programMarks.in != null && store.programMarks.out != null;
  const menu = menuClip ? store.getClip(menuClip) : null;

  return (
    <section className="bg-card flex min-h-0 min-w-0 flex-col" id="timelinePanel">
      <div className="flex flex-wrap items-center gap-3 border-b px-3 py-1.5 max-[900px]:gap-1 max-[900px]:px-1.5" id="timelineToolbar">
        <div className="flex items-center gap-1">
          <Button id="btnUndo" variant="ghost" size="xs" disabled={!store.canUndo()} onClick={() => store.undo()}><Undo2 /> <span className="max-[900px]:hidden">{t('edit.undo')}</span></Button>
          <Button id="btnRedo" variant="ghost" size="xs" disabled={!store.canRedo()} onClick={() => store.redo()}><Redo2 /> <span className="max-[900px]:hidden">{t('edit.redo')}</span></Button>
        </div>
        <div className="flex items-center gap-1">
          <Button id="btnSplit" variant="outline" size="xs" title={t('edit.splitHint')} onClick={actions.split}><Scissors /> <span className="max-[900px]:hidden">{t('edit.split')}</span></Button>
          <Button id="btnDelete" variant="outline" size="xs" disabled={n === 0} title={t('edit.deleteHint')} onClick={actions.deleteSelected}><Trash2 /> <span className="max-[900px]:hidden">{t('edit.delete')}</span></Button>
          <Button id="btnRippleDelete" variant="outline" size="xs" disabled={n === 0} title={t('edit.rippleDeleteHint')} onClick={actions.rippleDelete}><ListX /> <span className="max-[1800px]:hidden">{t('edit.rippleDelete')}</span></Button>
          <Button id="btnCloseGap" variant="outline" size="xs" title={t('edit.closeGapHint')} onClick={actions.closeGap}><FoldHorizontal /> <span className="max-[1800px]:hidden">{t('edit.closeGap')}</span></Button>
          {hasRange && (
            <>
              <Button id="btnLift" variant="outline" size="xs" title={t('tp.liftHint')} onClick={actions.lift}><ArrowUpFromLine /> <span className="max-[1800px]:hidden">{t('tp.lift')}</span></Button>
              <Button id="btnExtract" variant="outline" size="xs" title={t('tp.extractHint')} onClick={actions.extract}><SquareArrowOutUpLeft /> <span className="max-[1800px]:hidden">{t('tp.extract')}</span></Button>
            </>
          )}
          <Button id="btnDuplicate" variant="outline" size="xs" disabled={n === 0} onClick={actions.duplicate}><Copy /> <span className="max-[900px]:hidden">{t('edit.duplicate')}</span></Button>
          <Button id="btnDetachAudio" variant="outline" size="xs" disabled={!single || single.kind !== 'media'} title={t('edit.detachAudioHint')} onClick={actions.detachAudio}><Music /> <span className="max-[900px]:hidden">{t('edit.detachAudio')}</span></Button>
        </div>
        <div className="flex items-center gap-1">
          <Button id="btnAddVideoTrack" variant="outline" size="xs" onClick={() => actions.addTrack('video')}>＋🎞 <span className="max-[900px]:hidden">{t('track.addVideo')}</span></Button>
          <Button id="btnAddAudioTrack" variant="outline" size="xs" onClick={() => actions.addTrack('audio')}>＋🎵 <span className="max-[900px]:hidden">{t('track.addAudio')}</span></Button>
          <Button id="btnAddText" variant="outline" size="xs" title={t('text.addHint')} onClick={actions.addText}><Type /> <span className="max-[900px]:hidden">{t('text.add')}</span></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button id="btnAddSticker" variant="outline" size="xs" title={t('sticker.hint')}><Smile /> <span className="max-[1800px]:hidden">{t('sticker.add')}</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent id="stickerMenu" className="dark bg-popover text-popover-foreground w-72">
              {STICKERS.map((g) => (
                <div key={g.key}>
                  <DropdownMenuLabel className="text-muted-foreground py-1 text-xs">{t('sticker.' + g.key)}</DropdownMenuLabel>
                  <div className="grid grid-cols-6">
                    {g.items.map((e) => <DropdownMenuItem key={e} data-sticker={e} className="justify-center text-xl" onSelect={() => actions.addSticker(e)}>{e}</DropdownMenuItem>)}
                  </div>
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button id="btnFreezeFrame" variant="outline" size="xs" title={t('freeze.hint')} onClick={actions.freeze}><Snowflake /> <span className="max-[1800px]:hidden">{t('freeze.action')}</span></Button>
          <Button id="btnAddMagnifier" variant="outline" size="xs" title={t('mag.addHint')} onClick={actions.addMagnifier}><Search /> <span className="max-[900px]:hidden">{t('mag.add')}</span></Button>
          <Button id="btnAddMarker" variant="outline" size="xs" title={t('marker.addHint')} onClick={actions.addMarker}><BookmarkPlus /> <span className="max-[1800px]:hidden">{t('marker.add')}</span></Button>
          <Button id="btnAutoCaptions" variant="outline" size="xs" title={t('autocc.hint')} onClick={actions.autoCaptions}><AudioLines /> <span className="max-[1800px]:hidden">{t('autocc.add')}</span></Button>
          <Button id="btnLyrics" variant="outline" size="xs" title={t('lyrics.hint')} onClick={actions.lyrics}><MicVocal /> <span className="max-[1800px]:hidden">{t('lyrics.add')}</span></Button>
          <Button id="btnImportCaptions" variant="outline" size="xs" title={t('cc.importHint')} onClick={() => ccRef.current?.click()}><Captions /> <span className="max-[1800px]:hidden">{t('cc.import')}</span></Button>
          <input ref={ccRef} id="captionFileInput" type="file" hidden accept=".srt,.vtt,.lrc,.txt,text/vtt,text/plain,application/x-subrip" onChange={(e) => { const f = e.target.files?.[0]; if (f) void actions.importCaptions(f); e.target.value = ''; }} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Label className="text-muted-foreground gap-1.5 text-xs"><Switch id="snapToggle" checked={snap} onCheckedChange={setSnap} /> <span className="max-[900px]:hidden">{t('timeline.snap')}</span></Label>
          <Button id="btnZoomOut" variant="ghost" size="icon-xs" title={t('timeline.zoomOut')} onClick={() => timelineRef.current?.zoomBy(1 / 1.3, player.currentTime)}><ZoomOut /></Button>
          <Slider id="zoomSlider" className="w-32 max-[900px]:w-20" min={0} max={100} step={1} value={[zoom]} onValueChange={(v) => { setZoom(v[0]); timelineRef.current?.setZoomSlider(v[0]); }} />
          <Button id="btnZoomIn" variant="ghost" size="icon-xs" title={t('timeline.zoomIn')} onClick={() => timelineRef.current?.zoomBy(1.3, player.currentTime)}><ZoomIn /></Button>
          <Button id="btnZoomFit" variant="ghost" size="xs" title={t('timeline.zoomFit')} onClick={() => timelineRef.current?.zoomFit()}>⤢</Button>
        </div>
      </div>
      <ContextMenu onOpenChange={(open) => { if (open) menuOpenedAt.current = performance.now(); else setMenuClip(null); }}>
        <ContextMenuTrigger asChild>
          <div
            ref={refs.body} className="tl-body" id="tlBody"
            onContextMenuCapture={(e) => {
              const el = (e.target as HTMLElement).closest('.clip') as HTMLElement | null;
              const id = el?.dataset.clipId || null;
              if (!id) { e.preventDefault(); e.stopPropagation(); return; }
              if (!store.selection.clipIds.has(id)) store.selectClips([id]);
              setMenuClip(id);
            }}
          >
            <div className="tl-corner" />
            <div ref={refs.rulerWrap} className="tl-ruler-wrap" id="tlRulerWrap"><canvas ref={refs.ruler} id="tlRuler" /></div>
            <div ref={refs.headers} className="tl-headers" id="tlHeaders" />
            <div ref={refs.lanes} className="tl-lanes" id="tlLanes"><div ref={refs.lanesInner} className="tl-lanes-inner" id="tlLanesInner" /></div>
            <div ref={refs.playhead} className="tl-playhead" id="tlPlayhead"><div className="tl-playhead-hit" id="tlPlayheadHit" /><div className="tl-playhead-cap" /></div>
          </div>
        </ContextMenuTrigger>
        {(
          <ContextMenuContent
            id="contextMenu" className="dark bg-popover text-popover-foreground w-56"
            // On Linux/macOS the browser fires `contextmenu` on mouse-down; the following mouse-up would land on the
            // item under the pointer when the menu had to shift to stay on screen and select it. Ignore that first release.
            onPointerUpCapture={(e) => { if (performance.now() - menuOpenedAt.current < 300) { e.preventDefault(); e.stopPropagation(); } }}
          >
            <ContextMenuItem onSelect={actions.split}>✂ {t('menu.split')}</ContextMenuItem>
            <ContextMenuItem onSelect={actions.duplicate}>⧉ {t('menu.duplicate')}</ContextMenuItem>
            {menu?.kind !== 'text' && <ContextMenuItem onSelect={actions.detachAudio}>🎵 {t('menu.detach')}</ContextMenuItem>}
            <ContextMenuItem onSelect={actions.crossfade}>⟋ {t('menu.crossfade')}</ContextMenuItem>
            <ContextMenuItem onSelect={() => { if (menu) store.updateClip(menu.id, { muted: !menu.muted }); }}>{menu?.muted ? '🔊 ' + t('menu.unmute') : '🔇 ' + t('menu.mute')}</ContextMenuItem>
            {menu?.mediaId && <ContextMenuItem onSelect={() => actions.revealMedia(menu.mediaId!)}>🔍 {t('menu.selectMedia')}</ContextMenuItem>}
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={actions.deleteSelected}>🗑 {t('menu.delete')}</ContextMenuItem>
          </ContextMenuContent>
        )}
      </ContextMenu>
    </section>
  );
}
