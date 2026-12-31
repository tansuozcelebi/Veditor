import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { EditorProvider, useEditor, useI18n, type EditorContextValue, type EditorSession } from '../hooks/useEditor';
import { TopBar } from './TopBar';
import { useImportFiles } from '../hooks/useImportFiles';
import { EditorDock, LayoutMenu, MobileWorkspace, type DockHandle, type DockPanelProps, type MobileTab } from './EditorDock';
import { ExportDialog, ExportChooser } from './ExportDialog';
import { useExport } from '../hooks/useExport';
import { RecordDialog } from './RecordDialog';
import { AutoCaptionDialog } from './AutoCaptionDialog';
import { LyricsDialog } from './LyricsDialog';
import { TemplatesDialog } from './TemplatesDialog';
import { KeptProjectsDialog } from './KeptProjectsDialog';
import { useKeptProjects } from '../hooks/useKeptProjects';
import { HelpDialog } from './HelpDialog';
import { Tour } from './Tour';
import { tourSeen } from '../engine/tour';
import { TEMPLATES, buildTemplate } from '../engine/templates';
import { OpenProjectDialog } from './OpenProjectDialog';
import { IMAGE_DEFAULT_DURATION, TEXT_DEFAULT_DURATION, formatTime, uid } from '../engine/state';
import { supportedFormats } from '../engine/exporter';
import { loadFFmpeg, runFFmpeg, transcodeToPlayable } from '../engine/transcode';
import { chooseFormat, playableFormats, probeServer, resetServerProbe, setServerToken, transcodeOnServer } from '../engine/serverTranscode';
import { cspViolations, isLocalMediaBlock, onCspViolation } from '../engine/csp';
import { diagnostics, log, logDiagnostics } from '../engine/diagnostics';
import type { Timeline } from '../engine/timeline';
import { parseCaptions } from '../engine/captions';
import { recogniser, splitAtPauses, wordsToLines } from '../engine/autocaptions';
import { detectBeats } from '../engine/beats';
import { PEAKS_PER_SECOND } from '../engine/media';
import { reverseMedia, reverseWidth } from '../engine/reverse';
import { localAt, sourceAt, sourceLength } from '../engine/speed';
import { buildAudioFx } from '../engine/audiofx';
import { autosaveEnabled, holdFiles, sessionOf, type SavedSession } from '../engine/autosave';
import { openSaved } from '../engine/handoff';
import { downloadBlob, packProject, ProjectFileError, projectFileName, readProjectFile } from '../engine/projectfile';
import { alignLyrics, parseLyrics } from '../engine/lyrics';
import { viewOf } from '../engine/view';
import { AutosaveIndicator, RestoreBanner } from './AutosaveUI';
import type { Clip, ExportResult, MediaItem, Track } from '../engine/types';
import { cn } from '@/lib/utils';
import '../editor.css';

/** Same origin as the app, so the report says whether this deployment ships its own codec core. */
const CODEC_CORE_URL = `${import.meta.env.BASE_URL}ffmpeg/ffmpeg-core.js`;

export interface VideoEditorProps {
  /** Hide the Veditor brand in the top bar (when the host app already has a header/menu). */
  embedded?: boolean;
  /** Opens with this window in front (a route of the host app can point at it). */
  show?: 'templates' | 'help';
  /** Offer the introduction on the first visit. Default true. */
  tour?: boolean;
  className?: string;
  /** Called with the exported file after a successful export. */
  onExport?: (result: ExportResult, fileName: string) => void;
  /** Called once the engine is ready; exposes store/player for host integrations. */
  onReady?: (ctx: EditorContextValue) => void;
  /**
   * Editor session (project + engine) to mount. Create it once with createEditorSession() and keep it
   * outside the component tree (module scope, a store, a context) so the project survives route changes.
   * Defaults to a shared session, which also persists across mounts.
   */
  session?: EditorSession;
}

/** Below this width the docked panels give way to the phone layout (preview on top, the rest as tabs). */
const PHONE_QUERY = '(max-width: 900px)';
function usePhoneLayout() {
  return useSyncExternalStore(
    (cb) => { const mq = window.matchMedia(PHONE_QUERY); mq.addEventListener('change', cb); return () => mq.removeEventListener('change', cb); },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

/** Multi-track video editor. Self-contained: mount it anywhere (a route, a tab, a dialog) inside a shadcn/Tailwind app. */
export function VideoEditor(props: VideoEditorProps) {
  return (
    <EditorProvider session={props.session} onReady={props.onReady}>
      <TooltipProvider>
        <EditorShell {...props} />
        <Toaster position="bottom-center" richColors />
      </TooltipProvider>
    </EditorProvider>
  );
}

function EditorShell({ embedded, className, onExport, show, tour = true }: VideoEditorProps) {
  const ctx = useEditor();
  const { store, player, exporter } = ctx;
  const { t } = useI18n();
  const importFiles = useImportFiles();
  const timelineRef = useRef<Timeline | null>(null);
  const exporting = useExport(onExport);
  const [choosing, setChoosing] = useState(false);
  // what the video should be is asked first; picking a size starts it
  const askExport = () => { if (exporting.status?.state === 'running') return; if (store.projectDuration() <= 0) { toast.error(t('export.empty')); return; } setChoosing(true); };
  const startExport = useRef(askExport); startExport.current = askExport;
  const phone = usePhoneLayout();
  const [mobileTab, setMobileTab] = useState<MobileTab>(() => (store.project.clips.length ? 'timeline' : 'library'));
  const [recordOpen, setRecordOpen] = useState(false);
  const [captionsFor, setCaptionsFor] = useState<{ mediaId?: string } | null>(null);
  const [lyrics, setLyrics] = useState<{ file?: File } | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(show === 'templates');
  const kept = useKeptProjects();
  const [keptOpen, setKeptOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(show === 'help');
  const [touring, setTouring] = useState(() => tour && !show && !tourSeen());
  const [projectData, setProjectData] = useState<SavedSession | null>(null);
  const [libSelected, setLibSelected] = useState<string | null>(null);
  const [dock, setDock] = useState<DockHandle | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // ---------- editing operations ----------
  const addMediaToTimeline = useCallback((mediaId: string, { trackId = null, time = null, quiet = false }: { trackId?: string | null; time?: number | null; quiet?: boolean } = {}): Clip | null => {
    const m = store.media.get(mediaId); if (!m) return null;
    let track: Track | null = trackId ? store.getTrack(trackId) : null;
    if (track && (!store.canPlaceKind(m.kind, track.kind) || track.locked)) track = null;
    const wantKind = m.kind === 'audio' ? 'audio' : 'video';
    const start = time == null ? player.currentTime : Math.max(0, time);
    if (!track) {
      let candidates = store.project.tracks.filter((tr) => tr.kind === wantKind && !tr.locked);
      if (wantKind === 'video') candidates = candidates.slice().reverse();
      track = candidates.find((tr) => { const pos = store.findPlacement(tr.id, start, m.duration, []); return pos != null && Math.abs(pos - start) < 0.5; })
        || candidates.find((tr) => store.isFree(tr.id, start, m.duration)) || candidates[0] || null;
      if (!track) { track = store.addTrack(wantKind); if (!quiet) toast(t('timeline.autoTrack')); }
    }
    const pos = store.findPlacement(track.id, start, m.duration, []);
    if (pos == null) { toast.error(t('timeline.noSpace')); return null; }
    const clip = store.addClip({ trackId: track.id, mediaId: m.id, name: m.name, start: pos, duration: m.duration, offset: 0 });
    store.selectClips([clip.id]);
    return clip;
  }, [store, player, t]);

  const addTextClip = useCallback((time: number = player.currentTime, text: string = t('text.default')): Clip => {
    const dur = TEXT_DEFAULT_DURATION;
    let track = store.project.tracks.find((tr) => tr.kind === 'video' && !tr.locked && store.isFree(tr.id, time, dur));
    if (!track) track = store.addTrack('video');
    const clip = store.addClip({ kind: 'text', trackId: track.id, name: text.split('\n')[0], text, start: Math.max(0, time), duration: dur, transIn: { type: 'fade', duration: 0.4 }, transOut: { type: 'fade', duration: 0.4 } });
    store.selectClips([clip.id]);
    toast.success(t('text.added'));
    return clip;
  }, [store, player, t]);

  /** A magnifying lens over the layers below it, at the playhead, on a free video track above them. */
  const addMagnifierClip = useCallback((time: number = player.currentTime): Clip => {
    const dur = TEXT_DEFAULT_DURATION;
    let track = store.project.tracks.find((tr) => tr.kind === 'video' && !tr.locked && store.isFree(tr.id, time, dur));
    if (!track) track = store.addTrack('video');
    const clip = store.addClip({ kind: 'magnifier', trackId: track.id, name: t('mag.name'), start: Math.max(0, time), duration: dur, transIn: { type: 'zoom', duration: 0.3 }, transOut: { type: 'fade', duration: 0.3 } });
    store.selectClips([clip.id]);
    toast.success(t('mag.added'));
    return clip;
  }, [store, player, t]);

  /** An emoji sticker: a big text layer of one character, popping in. */
  const addSticker = useCallback((emoji: string) => {
    const time = player.currentTime, dur = 3;
    let track = store.project.tracks.find((tr) => tr.kind === 'video' && !tr.locked && store.isFree(tr.id, time, dur));
    if (!track) track = store.addTrack('video');
    const clip = store.addClip({ kind: 'text', trackId: track.id, name: emoji, text: emoji, start: time, duration: dur, fontSize: 25, bold: false, shadow: false, animIn: 'pop', animInDur: 0.5 });
    store.selectClips([clip.id]);
    return clip;
  }, [store, player]);

  /** The one selected clip that plays media, or the topmost one under the playhead. */
  const targetClip = useCallback((): Clip | null => {
    const sel = store.selectedClips().filter((c) => c.kind === 'media');
    if (sel.length) return sel[0];
    const tm = player.currentTime;
    for (const tr of store.project.tracks) { const c = store.project.clips.find((x) => x.trackId === tr.id && x.kind === 'media' && tm >= x.start && tm < x.start + x.duration); if (c) return c; }
    return null;
  }, [store, player]);

  /** Holds the frame under the playhead for three seconds. */
  const freezeFrame = useCallback(async () => {
    const c = targetClip();
    if (!c || store.clipKind(c) !== 'video') { toast.error(t('freeze.none')); return null; }
    player.pause();
    const time = Math.min(Math.max(player.currentTime, c.start), c.start + c.duration - 0.001);
    player.seek(time);
    const el = player.nodes.get(c.id)?.el as HTMLVideoElement | null | undefined;
    // the element follows the playhead on the next frame; wait until it really shows that moment
    const want = sourceAt(c, time - c.start);
    for (let i = 0; i < 100 && (!el || el.seeking || el.readyState < 2 || Math.abs(el.currentTime - want) > 0.1); i++) await new Promise((r) => setTimeout(r, 30));
    if (!el || el.readyState < 2) { toast.error(t('freeze.none')); return null; }
    const cv = document.createElement('canvas'); cv.width = el.videoWidth; cv.height = el.videoHeight;
    cv.getContext('2d')!.drawImage(el, 0, 0);
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, 'image/png'));
    if (!blob) { toast.error(t('freeze.none')); return null; }
    const base = (c.name || 'video').replace(/\.[^.]+$/, '');
    const [img] = await importFiles([new File([blob], `${base}-${formatTime(want).replace(/[:.]/g, '-')}.png`, { type: 'image/png' })]);
    if (!img || !store.getClip(c.id)) return null;
    const still = store.insertFreeze(c.id, img.id, time, 3);
    if (still) store.selectClips([still.id]);
    return still;
  }, [store, player, t, importFiles, targetClip]);

  /** Plays the clip backwards, or forwards again. */
  const reversing = useRef(false);
  const reverseSelected = useCallback(async () => {
    const c = targetClip(), m = c?.mediaId ? store.media.get(c.mediaId) : null;
    if (!c || !m || m.kind === 'image') { toast.error(t('reverse.none')); return; }
    const from = c.reversedFrom;
    if (from && store.media.has(from.mediaId)) {
      // the clip may have been trimmed since: the same stretch, seen from the other end
      const length = sourceLength(c);
      store.updateClip(c.id, { mediaId: from.mediaId, offset: Math.max(0, from.offset + from.length - c.offset - length), reversedFrom: null });
      return;
    }
    if (reversing.current) return;
    const offset = c.offset, length = Math.min(sourceLength(c), m.duration - c.offset);
    if (m.kind === 'video' && !reverseWidth(length, m.width, m.height)) { toast.error(t('reverse.tooLong')); return; }
    const mediaId = m.id;
    const abort = new AbortController();
    const id = toast.loading(t('reverse.working', { pct: 0 }), { duration: Infinity, cancel: { label: t('library.cancel'), onClick: () => abort.abort() } });
    reversing.current = true;
    try {
      const file = await reverseMedia(m, offset, length, { signal: abort.signal, onProgress: (p) => { if (p.stage === 'converting') toast.loading(t('reverse.working', { pct: Math.round(p.ratio * 100) }), { id }); } });
      const [rev] = await importFiles([file]);
      const now = store.getClip(c.id);
      if (!rev || !now || now.mediaId !== mediaId || now.offset !== offset) return;
      store.updateClip(c.id, { mediaId: rev.id, offset: 0, duration: Math.min(now.duration, localAt({ ...now, offset: 0 }, rev.duration)), reversedFrom: { mediaId, offset, length } });
      toast.success(t('reverse.done'));
    } catch (e) {
      if (!abort.signal.aborted) { console.error(e); toast.error(t('reverse.failed')); }
    } finally { reversing.current = false; toast.dismiss(id); }
  }, [store, t, importFiles, targetClip]);

  /** Marks the beats of the clip's sound on the timeline. */
  const markBeats = useCallback(() => {
    const c = targetClip(), m = c?.mediaId ? store.media.get(c.mediaId) : null;
    if (!c || !m?.peaks) { toast.error(t('beats.none')); return 0; }
    const times = detectBeats(m.peaks, PEAKS_PER_SECOND).map((s) => localAt(c, s)).filter((l) => l >= 0 && l <= c.duration).map((l) => c.start + l);
    if (!times.length) { toast.error(t('beats.none')); return 0; }
    store.addBeatMarkers(times, t('beats.marker'));
    toast.success(t('beats.done', { n: times.length }));
    return times.length;
  }, [store, t, targetClip]);

  const splitSelected = useCallback(() => {
    const clips = store.selectedClips(); const tm = player.currentTime; let did = false;
    for (const c of clips) if (store.splitClipAt(c.id, tm)) did = true;
    if (!did && !clips.length) {
      const under = store.project.clips.filter((c) => tm > c.start + 0.01 && tm < c.start + c.duration - 0.01 && !store.getTrack(c.trackId)?.locked);
      for (const c of under) if (store.splitClipAt(c.id, tm)) did = true;
    }
    if (!did) toast(t('edit.splitNone'));
  }, [store, player, t]);
  const deleteSelected = useCallback(() => {
    const ids = [...store.selection.clipIds].filter((id) => !store.getTrack(store.getClip(id)?.trackId)?.locked);
    if (ids.length) store.removeClips(ids);
  }, [store]);
  /** Delete that closes the hole: what follows on each track moves left (Shift+Delete). */
  const rippleDeleteSelected = useCallback(() => {
    if (!store.rippleDelete([...store.selection.clipIds])) toast.info(t('edit.nothingSelected'));
  }, [store, t]);
  /** Closes the empty stretch under the playhead on the selected clip's track, or on every track. */
  const closeGap = useCallback(() => {
    const tm = player.currentTime;
    const sel = store.selectedClips()[0];
    const tracks = sel ? [sel.trackId!] : store.project.tracks.map((tr) => tr.id);
    // a selected clip closes the gap in front of it
    if (!store.closeGap(tracks, sel ? Math.max(0, sel.start - 1e-3) : tm)) toast.info(t('edit.noGap'));
  }, [store, player, t]);
  /** Ripple trim to the playhead: Q cuts what is before it, W what is after it. */
  const rippleTrim = useCallback((side: 'start' | 'end') => {
    const tm = player.currentTime;
    const sel = store.selectedClips().filter((c) => tm > c.start && tm < c.start + c.duration);
    const ids = (sel.length ? sel : store.project.clips.filter((c) => tm > c.start && tm < c.start + c.duration)).map((c) => c.id);
    if (!store.rippleTrim(ids, tm, side)) return;
    if (side === 'start') { const c = store.getClip(ids[0]); if (c) player.seek(c.start); }
  }, [store, player]);
  /** Add edit (Ctrl+K): a cut at the playhead through every unlocked track. */
  const addEditAll = useCallback(() => {
    const tm = player.currentTime;
    const under = store.project.clips.filter((c) => tm > c.start + 0.01 && tm < c.start + c.duration - 0.01 && !store.getTrack(c.trackId)?.locked);
    for (const c of under) store.splitClipAt(c.id, tm);
  }, [store, player]);
  /** Subtitles from an SRT / WebVTT file: a caption track on top, one subtitle-styled text clip per cue. */
  const importCaptions = useCallback(async (file: File) => {
    if (/\.(lrc|txt)$/i.test(file.name)) { setLyrics({ file }); return null; } // lyrics: they belong to a song
    let cues;
    try { cues = parseCaptions(await file.text()); } catch { cues = []; }
    if (!cues.length) { toast.error(t('cc.importEmpty', { name: file.name })); return null; }
    store.pushHistory();
    const track = store.addTrack('video', `${t('cc.track')} – ${file.name.replace(/\.(srt|vtt)$/i, '')}`, { silent: true });
    for (const q of cues) {
      store.addClip({
        kind: 'text', trackId: track.id, name: q.text.split('\n')[0], text: q.text, start: q.start, duration: Math.max(0.1, q.end - q.start),
        fontSize: 5, y: 38, bold: false, shadow: false, bgEnabled: true, bgColor: '#000000', bgOpacity: 0.6, fontFamily: 'Arial',
        transIn: { type: 'none', duration: 0.2 }, transOut: { type: 'none', duration: 0.2 },
      }, { silent: true });
    }
    store.changed('captions');
    store.selectTrack(track.id);
    toast.success(t('cc.imported', { n: cues.length }));
    return track;
  }, [store, t]);

  /**
   * Three-point editing: the source range (its In / Out, or all of it) goes onto the target track at
   * the timeline's In (or the playhead). With both timeline marks set, their length decides the
   * duration. Insert (,) pushes what follows along; overwrite (.) replaces it.
   */
  const threePoint = useCallback((mode: 'insert' | 'overwrite', mediaId: string | null = libSelected) => {
    const m = mediaId ? store.media.get(mediaId) : null;
    if (!m) { toast.error(t('tp.noSource')); return null; }
    const marks = store.sourceMarks.get(m.id);
    const pm = store.programMarks;
    const srcIn = Math.max(0, marks?.in ?? 0);
    const srcOut = marks?.out ?? (m.kind === 'image' ? srcIn + IMAGE_DEFAULT_DURATION : m.duration);
    let dur = pm.in != null && pm.out != null ? pm.out - pm.in : srcOut - srcIn;
    if (m.kind !== 'image') dur = Math.min(dur, m.duration - srcIn);
    if (!(dur > 0.04)) { toast.error(t('tp.emptyRange')); return null; }
    const at = pm.in ?? player.currentTime;
    const sel = store.selection.trackId ? store.getTrack(store.selection.trackId) : store.getTrack(store.selectedClips()[0]?.trackId);
    let track = sel && !sel.locked && store.canPlaceKind(m.kind, sel.kind) ? sel : store.project.tracks.find((tr) => !tr.locked && store.canPlaceKind(m.kind, tr.kind)) ?? null;
    if (!track) track = store.addTrack(m.kind === 'audio' ? 'audio' : 'video');
    const clip = store.placeEdit({ trackId: track.id, mediaId: m.id, name: m.name, offset: m.kind === 'image' ? 0 : srcIn, duration: dur }, at, mode);
    store.clearMarks('program');
    store.selectClips([clip.id]);
    player.seek(at + dur);
    return clip;
  }, [store, player, t, libSelected]);
  /** Lift (;) or extract (') the timeline's In–Out range. */
  const liftExtract = useCallback((ripple: boolean) => {
    const pm = store.programMarks;
    if (pm.in == null || pm.out == null) { toast.error(t('tp.needProgramRange')); return; }
    if (store.removeRange(pm.in, pm.out, ripple)) { player.seek(pm.in); store.clearMarks('program'); }
  }, [store, player, t]);
  /** I / O: on the source monitor's media at its own time, or on the timeline at the playhead. */
  const markInOut = useCallback((which: 'in' | 'out') => {
    const v = document.getElementById('sourceVideo') as HTMLVideoElement | null;
    if (store.activeMonitor === 'source' && libSelected && store.media.has(libSelected)) store.setSourceMark(libSelected, which, v ? v.currentTime : 0);
    else store.setProgramMark(which, player.currentTime);
  }, [store, player, libSelected]);

  const addMarker = useCallback(() => {
    const m = store.addMarker(player.currentTime);
    toast.success(t('marker.added', { name: m.name }));
  }, [store, player, t]);
  const gotoMarker = useCallback((dir: 1 | -1) => { const m = store.adjacentMarker(player.currentTime, dir); if (m) { player.seek(m.time); store.selectMarker(m.id); } }, [store, player]);

  const duplicateSelected = useCallback(() => { for (const c of store.selectedClips()) { const d = store.duplicateClip(c.id); if (d) store.selectClips([d.id]); } }, [store]);
  const detachAudioSelected = useCallback(() => {
    const c = store.selectedClips()[0];
    const m = c?.mediaId ? store.media.get(c.mediaId) : null; const tr = c ? store.getTrack(c.trackId) : null;
    if (!c || !m || m.kind !== 'video' || !tr || tr.kind !== 'video') { toast.error(t('edit.detachNoAudio')); return; }
    let target = store.project.tracks.find((x) => x.kind === 'audio' && !x.locked && store.isFree(x.id, c.start, c.duration));
    if (!target) target = store.addTrack('audio');
    store.pushHistory();
    const a = store.addClip({ trackId: target.id, mediaId: m.id, name: m.name, start: c.start, duration: c.duration, offset: c.offset, speed: c.speed, speedCurve: c.speedCurve, curveFrom: c.curveFrom, curveSpan: c.curveSpan, keepPitch: c.keepPitch, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut }, { silent: true });
    store.updateClip(c.id, { muted: true }, { silent: true });
    store.changed('detach'); store.selectClips([a.id]);
    toast.success(t('edit.detachDone'));
  }, [store, t]);
  const crossfadeSelected = useCallback(() => {
    const clips = store.selectedClips().filter((c) => store.getTrack(c.trackId)?.kind === 'video');
    if (!clips.length) return;
    store.pushHistory();
    for (const c of clips) store.updateClip(c.id, { transIn: { type: 'fade', duration: Math.min(0.5, c.duration / 2) } }, { silent: true });
    store.changed('transition'); toast.success(t('trans.applied'));
  }, [store, t]);

  /** The whole project in one file, media included – or, as .json, the edit alone. */
  const saveProject = useCallback((kind: 'full' | 'light' = 'full') => {
    const session = sessionOf(store, viewOf(ctx)), full = kind === 'full';
    downloadBlob(full ? packProject(session) : new Blob([JSON.stringify(session.file, null, 2)], { type: 'application/json' }), projectFileName(store.project.name, full ? 'veditor' : 'veditor.json'));
    store.dirty = false;
    toast.success(full ? t('project.savedFull', { n: session.media.length }) : t('project.saved'));
  }, [store, ctx, t]);
  const loadSaved = useCallback(async (saved: SavedSession) => {
    const busy = toast.loading(t('project.opening'));
    try {
      const missing = await openSaved(ctx, { ...saved, media: await holdFiles(saved.media), fonts: await holdFiles(saved.fonts ?? []) }, { force: () => window.confirm(t('project.noRoom')) });
      setProjectData(null);
      toast.success(t('project.loaded', { n: store.project.clips.length }));
      if (missing) toast.error(t('project.missingDropped', { n: missing }));
    } catch (e) { console.error('[veditor] project not opened', e); toast.error(t('project.loadError')); } finally { toast.dismiss(busy); }
  }, [ctx, store, t]);
  const openProjectFile = useCallback(async (f: File) => {
    try {
      const { session, packed } = await readProjectFile(f);
      if (packed || !session.file.media?.length) await loadSaved(session); else setProjectData(session);
    } catch (e) { toast.error(t(e instanceof ProjectFileError && e.reason === 'incomplete' ? 'project.incomplete' : 'project.loadError')); }
  }, [loadSaved, t]);

  const onRecorded = useCallback(async (file: File, { startPos, addToTimeline }: { startPos: number; addToTimeline: boolean }) => {
    const added = await importFiles([file]); if (!added.length) return;
    added[0].recorded = true;
    if (addToTimeline) {
      let track = store.project.tracks.find((tr) => tr.kind === 'audio' && !tr.locked && store.isFree(tr.id, startPos, added[0].duration));
      if (!track) track = store.addTrack('audio');
      addMediaToTimeline(added[0].id, { trackId: track.id, time: startPos });
    }
    toast.success(t('record.saved', { d: formatTime(added[0].duration, { ms: false }) }));
  }, [importFiles, store, addMediaToTimeline, t]);

  const removeMedia = useCallback((m: MediaItem) => { if (window.confirm(t('library.removeConfirm'))) store.removeMedia(m.id); }, [store, t]);

  // ---------- source monitor follows the newest file ----------
  // Whether a clip arrives by drag and drop or through the file picker, it becomes the one the source
  // player shows, so "opened" and "dropped" files are both visible without a second click.
  useEffect(() => {
    const seen = new Set(store.media.keys());
    return store.on('media', () => {
      for (const id of store.media.keys()) if (!seen.has(id)) { seen.add(id); setLibSelected(id); }
      for (const id of [...seen]) if (!store.media.has(id)) seen.delete(id);
    });
  }, [store]);

  // ---------- playback problems ----------
  // When play does nothing visible (an empty timeline, a browser holding back sound or autoplay, a
  // clip still loading), say why instead of leaving the user to press the button again.
  useEffect(() => player.on('warn', (w: { code: string; name?: string }) => {
    const msg = t('play.warn.' + w.code, { name: w.name ?? '' });
    if (w.code === 'empty' || w.code === 'loading') toast.info(msg, { id: 'play-' + w.code });
    else toast.warning(msg, { id: 'play-' + w.code, duration: 8000 });
  }), [player, t]);

  // ---------- environment report ----------
  // Imports happen entirely in the browser, so the console is where a failure can be understood:
  // print what this browser can decode and whether the page allows local files at all.
  useEffect(() => { void logDiagnostics(CODEC_CORE_URL); }, []);

  // ---------- security policy ----------
  // A page served with a restrictive Content-Security-Policy silently breaks local playback; tell the
  // user once, with the directive to fix, instead of letting every file look broken.
  useEffect(() => {
    let warned = false;
    const warn = () => {
      if (warned) return;
      warned = true;
      toast.error(t('app.cspBlocked'), { duration: Infinity, id: 'csp' });
    };
    if (cspViolations().some(isLocalMediaBlock)) warn();
    return onCspViolation((b) => { if (isLocalMediaBlock(b)) warn(); });
  }, [t]);

  // ---------- keyboard shortcuts (scoped to the editor root) ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
      if (document.querySelector('[data-slot="dialog-content"]')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const tl = timelineRef.current;
      if (e.code === 'Space') { e.preventDefault(); void player.toggle(); }
      else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); }
      else if ((ctrl && e.key.toLowerCase() === 'y') || (ctrl && e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); store.redo(); }
      else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
      else if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); }
      else if (ctrl && e.key.toLowerCase() === 'e') { e.preventDefault(); void startExport.current(); }
      else if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); store.selectClips(store.project.clips.map((c) => c.id)); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); splitSelected(); }
      else if (e.key === 't' || e.key === 'T') { e.preventDefault(); addTextClip(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && e.shiftKey) { e.preventDefault(); rippleDeleteSelected(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && store.selection.markerId && !store.selection.clipIds.size) { e.preventDefault(); store.removeMarker(store.selection.markerId); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
      else if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); addEditAll(); }
      else if (!ctrl && (e.key === 'q' || e.key === 'Q')) { e.preventDefault(); rippleTrim('start'); }
      else if (!ctrl && (e.key === 'w' || e.key === 'W')) { e.preventDefault(); rippleTrim('end'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); if (e.shiftKey) player.seek(player.currentTime - 1); else player.stepFrame(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); if (e.shiftKey) player.seek(player.currentTime + 1); else player.stepFrame(1); }
      else if (e.key === 'Home') { e.preventDefault(); player.seek(0); }
      else if (e.key === 'End') { e.preventDefault(); player.seek(player.duration); }
      else if ((e.key === 'i' || e.key === 'I') && !ctrl) { e.preventDefault(); markInOut('in'); }
      else if ((e.key === 'o' || e.key === 'O') && !ctrl) { e.preventDefault(); markInOut('out'); }
      else if (e.key === ',' && !ctrl) { e.preventDefault(); threePoint('insert'); }
      else if (e.key === '.' && !ctrl) { e.preventDefault(); threePoint('overwrite'); }
      else if (e.key === ';' && !ctrl) { e.preventDefault(); liftExtract(false); }
      else if (e.key === "'" && !ctrl) { e.preventDefault(); liftExtract(true); }
      else if ((e.key === 'x' || e.key === 'X') && e.altKey) { e.preventDefault(); store.clearMarks(store.activeMonitor, libSelected); }
      else if (e.key === 'j' || e.key === 'J') player.seek(player.currentTime - 5);
      else if (e.key === 'l' || e.key === 'L') player.seek(player.currentTime + 5);
      else if (e.key === 'k' || e.key === 'K') player.pause();
      else if (e.key === '+' || e.key === '=') tl?.zoomBy(1.3, player.currentTime);
      else if (e.key === '-' || e.key === '_') tl?.zoomBy(1 / 1.3, player.currentTime);
      else if (e.key === 'Escape') store.clearSelection();
      else if ((e.key === 'm' || e.key === 'M') && ctrl && e.shiftKey) { e.preventDefault(); gotoMarker(-1); }
      else if ((e.key === 'm' || e.key === 'M') && e.shiftKey) { e.preventDefault(); gotoMarker(1); }
      else if ((e.key === 'm' || e.key === 'M') && e.altKey) for (const c of store.selectedClips()) store.updateClip(c.id, { muted: !c.muted });
      else if ((e.key === 'm' || e.key === 'M') && !ctrl) { e.preventDefault(); addMarker(); }
    };
    document.addEventListener('keydown', onKey);
    // with auto-save on, the work is already (or about to be) in this browser: save now and let the page go
    const onUnload = (e: BeforeUnloadEvent) => {
      if (ctx.autosave.isArmed && autosaveEnabled()) { void ctx.autosave.flush(); return; }
      if (store.dirty && store.project.clips.length) { e.preventDefault(); }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onUnload); };
  }, [store, player, ctx, splitSelected, deleteSelected, duplicateSelected, saveProject, addTextClip, rippleDeleteSelected, rippleTrim, addEditAll, addMarker, gotoMarker, markInOut, threePoint, liftExtract, libSelected]);

  // a tab that goes to the background may be closed without warning: save it now
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void ctx.autosave.flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [ctx]);

  // I / O and the edit keys follow the monitor that was used last
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest?.('#sourcePanel')) store.setActiveMonitor('source');
      else if (el?.closest?.('#previewPanel, #timelinePanel')) store.setActiveMonitor('program');
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [store]);

  // the file in the import player is part of where the user was
  useEffect(() => { ctx.ui.source = libSelected; }, [ctx, libSelected]);
  useEffect(() => store.on('source', (id: string) => setLibSelected(id)), [store]);

  // ---------- project load: reset view ----------
  useEffect(() => store.on('change', (ev?: { reason?: string }) => { if (ev?.reason === 'load') { player.render(player.currentTime); timelineRef.current?.zoomFit(); } }), [store, player]);

  // ---------- debug / test handle ----------
  useEffect(() => {
    (window as any).veditor = { audioFx: { build: buildAudioFx }, speed: { sourceAt, localAt }, templates: { TEMPLATES, buildTemplate }, captioning: { recogniser, splitAtPauses, wordsToLines, parseLyrics, alignLyrics }, detectBeats, freezeFrame, reverseSelected, markBeats, addSticker, store, player, exporter, timeline: timelineRef, get tl() { return timelineRef.current; }, dock, addMediaToTimeline, addTextClip, addMagnifierClip, importCaptions, threePoint, crossfadeSelected, splitSelected, deleteSelected, detachAudioSelected, uid, importFiles, supportedFormats, ffmpeg: { loadFFmpeg, runFFmpeg, transcodeToPlayable }, server: { probeServer, transcodeOnServer, setServerToken, resetServerProbe, chooseFormat, playableFormats }, diagnostics: () => logDiagnostics(CODEC_CORE_URL), rawDiagnostics: () => diagnostics(CODEC_CORE_URL) };
    log('debug handle ready – window.veditor (diagnostics(), store, player, importFiles …)');
    return () => { delete (window as any).veditor; };
  }, [freezeFrame, reverseSelected, markBeats, addSticker, store, player, exporter, dock, addMediaToTimeline, addTextClip, addMagnifierClip, importCaptions, threePoint, crossfadeSelected, splitSelected, deleteSelected, detachAudioSelected, importFiles]);

  // On a phone the steps follow the work: the first files go straight onto the timeline, one after the
  // other, and as soon as there is something on it – imported, restored, from a template – it is shown.
  const watch = useCallback((cb: () => void) => { const off = [store.on('media', cb), store.on('change', cb)]; return () => off.forEach((f) => f()); }, [store]);
  const hasMedia = useSyncExternalStore(watch, () => store.media.size > 0), hasClips = useSyncExternalStore(watch, () => store.project.clips.length > 0);
  const firstImport = (added: MediaItem[]) => {
    if (store.project.clips.length) return;
    let end = 0;
    for (const m of added) { const c = addMediaToTimeline(m.id, { time: m.kind === 'audio' ? 0 : end, quiet: true }); if (c && m.kind !== 'audio') end = c.start + c.duration; }
    player.seek(0);
  };
  const had = useRef(hasClips);
  useEffect(() => {
    if (hasClips && !had.current && !touring) setMobileTab((tab) => (tab === 'library' ? 'timeline' : tab));
    had.current = hasClips;
  }, [hasClips, touring]);

  /** Brings the properties panel into view – reopening it if it was closed, switching tabs on a phone. */
  const openInspector = () => {
    if (phone) { setMobileTab('inspector'); return; }
    if (!dock) return;
    if (!dock.isOpen('inspector')) dock.toggle('inspector');
    dock.api.getPanel('inspector')?.api.setActive();
  };
  // Selecting a picture or text layer on the timeline brings its properties into view: the panel is
  // reopened if it was closed, or brought to the front if it sits behind another tab. On a phone the
  // panels are tabs and the timeline must stay usable, so nothing switches there. While a pointer is
  // down (a clip being dragged) the layout is left alone until it is released.
  useEffect(() => {
    if (phone || !dock) return;
    let pointerDown = false, pending = false;
    const reveal = () => {
      pending = false;
      const sel = store.selectedClips();
      if (sel.length !== 1) return;
      const c = sel[0];
      const track = store.getTrack(c.trackId);
      const visual = c.kind !== 'media' || (track?.kind === 'video' && !!c.mediaId && store.media.get(c.mediaId)?.kind !== 'audio');
      if (!visual) return;
      if (!dock.isOpen('inspector')) { dock.toggle('inspector'); return; }
      const panel = dock.api.getPanel('inspector');
      if (panel && !panel.api.isVisible) panel.api.setActive();
    };
    const off = store.on('selection', () => { if (pointerDown) pending = true; else reveal(); });
    const down = () => { pointerDown = true; };
    const up = () => { pointerDown = false; if (pending) setTimeout(reveal, 0); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => { off(); window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
  }, [phone, dock, store]);

  const actions = { split: splitSelected, duplicate: duplicateSelected, detachAudio: detachAudioSelected, deleteSelected, crossfade: crossfadeSelected, addText: () => addTextClip(), addMagnifier: () => addMagnifierClip(), rippleDelete: rippleDeleteSelected, closeGap, addMarker, importCaptions, autoCaptions: () => setCaptionsFor({}), lyrics: () => setLyrics({}), lift: () => liftExtract(false), extract: () => liftExtract(true), addSticker, freeze: () => void freezeFrame(), reverse: () => void reverseSelected(), beats: () => void markBeats() };

  // Every panel is a dockable panel: it can be dragged to another edge, stacked into tabs, resized,
  // closed and reopened. The arrangement is remembered, and the top bar can put it back.
  const panels: DockPanelProps = {
    library: {
      selectedId: libSelected, onSelect: setLibSelected,
      onAdd: (id) => { if (addMediaToTimeline(id, { time: player.currentTime }) && phone) toast.success(t('mobile.added')); },
      onImported: phone ? firstImport : undefined, next: phone ? () => setMobileTab('timeline') : undefined,
      onRecord: () => setRecordOpen(true), onCaptions: (id) => setCaptionsFor({ mediaId: id }),
      onDragStart: (m) => timelineRef.current?.setDraggingMediaKind(m.kind),
      onRemove: removeMedia,
    },
    preview: { recording: recordOpen, onOpenInspector: openInspector },
    inspector: { actions },
    source: { mediaId: libSelected, onSelect: setLibSelected, onAdd: (id) => { addMediaToTimeline(id, { time: player.currentTime }); }, onInsert: (id) => threePoint('insert', id), onOverwrite: (id) => threePoint('overwrite', id) },
    timeline: {
      timelineRef,
      actions: {
        ...actions,
        addTrack: (kind) => { const tr = store.addTrack(kind); store.selectTrack(tr.id); },
        onDropMedia: (mediaId, trackId, time) => addMediaToTimeline(mediaId, { trackId, time }),
        onDropFiles: async (files, trackId, time) => { const added = await importFiles(files); let tm = time; for (const m of added) { const c = addMediaToTimeline(m.id, { trackId, time: tm, quiet: true }); if (c) tm = c.start + c.duration; } },
        revealMedia: (id) => setLibSelected(id),
        junction: (id) => {
          const c = store.getClip(id);
          if (c && c.transIn.type === 'none') store.updateClip(id, { transIn: { type: 'fade', duration: Math.min(0.5, c.duration / 2) } });
          openInspector();
          setTimeout(() => document.getElementById('transitionSection')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
        },
      },
    },
  };

  return (
    <div ref={rootRef} className={cn('veditor bg-background text-foreground dark flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden', className)}>
      <TopBar embedded={embedded} onExport={askExport} onSave={saveProject} onOpen={(f) => void openProjectFile(f)} layout={phone ? null : <LayoutMenu dock={dock} />} status={<AutosaveIndicator />} onTemplates={() => setTemplatesOpen(true)} onHelp={() => setHelpOpen(true)} kept={kept.length} onKept={() => setKeptOpen(true)} />
      <RestoreBanner />
      {phone
        ? <MobileWorkspace className="min-h-0 min-w-0 flex-1" panels={panels} tab={mobileTab} onTab={setMobileTab} done={[...(hasMedia ? ['library' as const] : []), ...(hasClips ? ['timeline' as const] : [])]} />
        : <EditorDock className="min-h-0 min-w-0 flex-1" panels={panels} onHandle={setDock} />}
      <ExportDialog job={exporting} />
      {choosing && <ExportChooser job={exporting} onClose={() => setChoosing(false)} />}
      {templatesOpen && <TemplatesDialog onClose={() => setTemplatesOpen(false)} />}
      {keptOpen && <KeptProjectsDialog projects={kept} onClose={() => setKeptOpen(false)} />}
      {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} onTour={() => { setHelpOpen(false); setTouring(true); }} />}
      {touring && <Tour onClose={() => setTouring(false)} onTab={setMobileTab} />}
      {captionsFor && <AutoCaptionDialog mediaId={captionsFor.mediaId} onOpenChange={(o) => { if (!o) setCaptionsFor(null); }} addToTimeline={(id) => addMediaToTimeline(id, { time: 0, quiet: true })} />}
      {lyrics && <LyricsDialog file={lyrics.file} onOpenChange={(o) => { if (!o) setLyrics(null); }} addToTimeline={(id) => addMediaToTimeline(id, { time: 0, quiet: true })} />}
      <RecordDialog open={recordOpen} onOpenChange={setRecordOpen} onRecorded={onRecorded} />
      {projectData && <OpenProjectDialog data={projectData} onLoad={loadSaved} onOpenChange={(o) => { if (!o) setProjectData(null); }} />}
    </div>
  );
}
