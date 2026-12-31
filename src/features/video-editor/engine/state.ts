// ===================== Project state, selection and undo/redo =====================
import { t } from './i18n';
import { afterCut, localAt, sourceLength } from './speed';
import { valuesAt } from './keyframes';
import type { AudioFx, ChromaKey, Clip, Mask, SpeedCurveKey, Vfx, CurvePoint, Curves, Grade, Marker, Project, Track, TrackKind, MediaItem, PlacementKind, Transition, ProjectFile } from './types';
export type { Clip, Project, Track, TrackKind, MediaItem, PlacementKind, Transition, ProjectFile } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const EPS = 1e-6;
/** The shortest piece a trim may leave of a clip, in seconds. */
const MIN_EDIT = 0.05;

export const RESOLUTIONS = [
  { label: '1080p (1920×1080)', w: 1920, h: 1080 },
  { label: '720p (1280×720)', w: 1280, h: 720 },
  { label: '4K (3840×2160)', w: 3840, h: 2160 },
  { label: 'Dikey / Vertical (1080×1920)', w: 1080, h: 1920 },
  { label: 'Kare / Square (1080×1080)', w: 1080, h: 1080 },
  { label: '480p (854×480)', w: 854, h: 480 },
];
/** Shapes offered next to the preview: landscape, stories / reels, posts, classic, cinema. */
export const ASPECT_RATIOS: [number, number][] = [[16, 9], [9, 16], [1, 1], [4, 5], [4, 3], [21, 9]];
export const IMAGE_DEFAULT_DURATION = 5;

export type Listener = (data?: any) => void;
export class Emitter {
  private _l = new Map<string, Set<Listener>>();
  on(ev: string, fn: Listener) { if (!this._l.has(ev)) this._l.set(ev, new Set()); this._l.get(ev)!.add(fn); return () => this.off(ev, fn); }
  off(ev: string, fn: Listener) { this._l.get(ev)?.delete(fn); }
  emit(ev: string, data?: any) { this._l.get(ev)?.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); }
}

export function defaultProject(): Project {
  return {
    name: t('project.default'),
    width: 1920, height: 1080, fps: 30, background: '#000000',
    tracks: [],
    clips: [],
    markers: [],
  };
}

/** A neutral grade: every section on, every value at the point where it changes nothing. */
export function defaultGrade(patch: Partial<Grade> = {}): Grade {
  return {
    basicOn: true, temperature: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, saturation: 100,
    creativeOn: true, vibrance: 0, fadedFilm: 0, creativeSat: 100, shadowTint: '#808080', highlightTint: '#808080',
    vignetteOn: true, vignetteAmount: 0, vignetteMidpoint: 50, vignetteRoundness: 0, vignetteFeather: 50,
    curvesOn: true,
    ...patch,
    curves: defaultCurves(patch.curves),
  };
}

const IDENTITY: CurvePoint[] = [[0, 0], [1, 1]];
export function defaultCurves(patch: Partial<Curves> = {}): Curves {
  const copy = (p?: CurvePoint[]) => (p && p.length >= 2 ? p.map(([x, y]) => [x, y] as CurvePoint) : IDENTITY.map(([x, y]) => [x, y] as CurvePoint));
  return { luma: copy(patch.luma), red: copy(patch.red), green: copy(patch.green), blue: copy(patch.blue) };
}
/** A curve that maps every value to itself. */
export function curveIsIdentity(p: CurvePoint[]): boolean {
  return p.every(([x, y]) => Math.abs(x - y) < 1e-4);
}

export function defaultAudioFx(patch: Partial<AudioFx> = {}): AudioFx {
  return {
    highPass: 0, lowPass: 0, eqLow: 0, eqMid: 0, eqMidFreq: 1000, eqHigh: 0,
    compOn: false, compThreshold: -24, compRatio: 4, compAttack: 10, compRelease: 250, compMakeup: 0,
    delayTime: 0.3, delayFeedback: 0.35, delayMix: 0, reverbDecay: 2, reverbMix: 0, pan: 0,
    ...patch,
  };
}
/** Whether a clip's audio effects change its sound at all (otherwise no effect chain is built). */
export function audioFxActive(f: AudioFx | undefined): boolean {
  if (!f) return false;
  return f.highPass > 0 || f.lowPass > 0 || f.eqLow !== 0 || f.eqMid !== 0 || f.eqHigh !== 0 || f.compOn || f.delayMix > 0 || f.reverbMix > 0 || f.pan !== 0;
}

/** Whether a grade changes the picture at all (an untouched clip skips the grading pass entirely). */
export function gradeActive(g: Grade | undefined): boolean {
  if (!g) return false;
  const n = defaultGrade();
  const basic = g.basicOn && (['temperature', 'tint', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'saturation'] as const).some((k) => g[k] !== n[k]);
  const creative = g.creativeOn && (g.vibrance !== 0 || g.fadedFilm !== 0 || g.creativeSat !== 100 || g.shadowTint.toLowerCase() !== '#808080' || g.highlightTint.toLowerCase() !== '#808080');
  const curves = g.curvesOn && !!g.curves && !(['luma', 'red', 'green', 'blue'] as const).every((k) => curveIsIdentity(g.curves[k]));
  return basic || creative || curves || (g.vignetteOn && g.vignetteAmount !== 0);
}

/** Marker colours, as on a professional timeline. */
export const MARKER_COLORS = ['#22c55e', '#ef4444', '#a855f7', '#f97316', '#eab308', '#ffffff', '#3b82f6', '#06b6d4'];

export function defaultMarker(patch: Partial<Marker> = {}): Marker {
  return { id: uid(), time: 0, duration: 0, name: '', color: MARKER_COLORS[0], comment: '', ...patch };
}

/** Transitions in the order the picker shows them, grouped by family. */
export const TRANSITION_GROUPS: { key: string; types: import('./types').TransitionType[] }[] = [
  { key: 'basic', types: ['none', 'fade', 'fade-black', 'fade-white'] },
  { key: 'slide', types: ['slide-left', 'slide-right', 'slide-up', 'slide-down'] },
  { key: 'push', types: ['push-left', 'push-right', 'push-up', 'push-down', 'reveal-left', 'reveal-right'] },
  { key: 'wipe', types: ['wipe-left', 'wipe-right', 'wipe-up', 'wipe-down', 'barn-h', 'barn-v'] },
  { key: 'shape', types: ['iris', 'diamond', 'clock', 'blinds-h', 'blinds-v'] },
  { key: 'motion', types: ['zoom', 'zoom-out', 'cross-zoom', 'spin', 'flip'] },
  { key: 'effect', types: ['blur', 'pixelate'] },
];
export const TRANSITION_TYPES: import('./types').TransitionType[] = TRANSITION_GROUPS.flatMap((g) => g.types);
export const TEXT_DEFAULT_DURATION = 5;
export { FONT_FAMILIES, FONT_GROUPS } from './fonts';

export const defaultChroma = (patch: Partial<ChromaKey> = {}): ChromaKey => ({ on: false, color: '#00d000', similarity: 40, smooth: 10, spill: 50, ...patch });
export const defaultMask = (patch: Partial<Mask> = {}): Mask => ({ type: 'none', x: 0, y: 0, width: 50, height: 50, rotation: 0, feather: 5, invert: false, ...patch });
export const defaultVfx = (patch: Partial<Vfx> = {}): Vfx => ({ type: 'none', intensity: 50, speed: 1, ...patch });

export function defaultTransition(patch: Partial<Transition> = {}): Transition { return { type: 'none', duration: 0.5, ...patch }; }

export function defaultClip(patch: Partial<Clip> = {}): Clip {
  const c: Clip = {
    id: uid(), trackId: null, mediaId: null, kind: 'media', name: '',
    start: 0, duration: 0, offset: 0,
    volume: 1, muted: false, fadeIn: 0, fadeOut: 0,
    opacity: 1, fit: 'contain', scale: 1, x: 0, y: 0,
    transIn: defaultTransition(), transOut: defaultTransition(),
    // text layer properties (used when kind === 'text')
    text: '', fontFamily: 'Arial', fontSize: 8, color: '#ffffff', bold: true, italic: false, align: 'center',
    bgEnabled: false, bgColor: '#000000', bgOpacity: 0.6, outlineColor: '#000000', outlineWidth: 0, shadow: true, lineHeight: 1.2,
    shadowColor: '#000000', shadowOpacity: 0.6, shadowBlur: 15, shadowX: 4, shadowY: 4,
    reflection: false, reflectionOpacity: 0.4, reflectionGap: 0, reflectionLength: 60, letterSpacing: 0,
    rotation: 0, cropL: 0, cropT: 0, cropR: 0, cropB: 0, flipH: false, flipV: false, blendMode: 'normal',
    brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0, sepia: 0, grayscale: 0,
    keyframes: [], grade: defaultGrade(), audioFx: defaultAudioFx(),
    speed: 1, speedCurve: 'none', curveFrom: 0, curveSpan: 0, keepPitch: true, reversedFrom: null,
    canvasFill: 'none', canvasColor: '#111111', chroma: defaultChroma(), mask: defaultMask(), vfx: defaultVfx(),
    animIn: 'none', animInDur: 0.8, animOut: 'none', animOutDur: 0.6, animLoop: 'none', highlightColor: '#facc15', wordTimes: [],
    magZoom: 2, magSize: 18, magShape: 'circle', magBorderColor: '#ffffff', magBorderWidth: 0.5, magShadow: true,
    ...patch,
  };
  // keyframes are edited by replacing the array; a copy keeps duplicates and splits independent
  c.keyframes = (patch.keyframes ?? []).map((k) => ({ ...k }));
  c.grade = defaultGrade(patch.grade);
  c.audioFx = defaultAudioFx(patch.audioFx);
  c.wordTimes = [...(patch.wordTimes ?? [])];
  c.chroma = defaultChroma(patch.chroma); c.mask = defaultMask(patch.mask); c.vfx = defaultVfx(patch.vfx);
  c.transIn = defaultTransition(patch.transIn);
  c.transOut = defaultTransition(patch.transOut);
  return c;
}

export interface Selection { clipIds: Set<string>; trackId: string | null; markerId: string | null }

export class Store extends Emitter {
  project: Project = defaultProject();
  media = new Map<string, MediaItem>();
  selection: Selection = { clipIds: new Set(), trackId: null, markerId: null };
  history: string[] = [];
  future: string[] = [];
  maxHistory = 100;
  dirty = false;
  /** The clip whose crop is being edited on the canvas, if any (UI state, not part of the project). */
  cropClipId: string | null = null;
  constructor() {
    super();
    // default tracks
    this.addTrack('video', null, { silent: true });
    this.addTrack('audio', null, { silent: true });
  }

  // ---------- history ----------
  snapshot() { return JSON.stringify(this.project); }
  pushHistory(snapshot?: string) {
    this.history.push(snapshot ?? this.snapshot());
    if (this.history.length > this.maxHistory) this.history.shift();
    this.future = [];
    this.dirty = true;
    this.emit('history');
  }
  undo() {
    if (!this.history.length) return false;
    this.future.push(this.snapshot());
    this.project = JSON.parse(this.history.pop()!);
    this._pruneSelection();
    this.emit('change', { reason: 'undo' });
    this.emit('history');
    return true;
  }
  redo() {
    if (!this.future.length) return false;
    this.history.push(this.snapshot());
    this.project = JSON.parse(this.future.pop()!);
    this._pruneSelection();
    this.emit('change', { reason: 'redo' });
    this.emit('history');
    return true;
  }
  canUndo() { return this.history.length > 0; }
  canRedo() { return this.future.length > 0; }
  changed(reason: string = 'edit') { this.dirty = true; this.emit('change', { reason }); }

  _pruneSelection() {
    for (const id of [...this.selection.clipIds]) if (!this.getClip(id)) this.selection.clipIds.delete(id);
    if (this.selection.trackId && !this.getTrack(this.selection.trackId)) this.selection.trackId = null;
    if (this.selection.markerId && !this.getMarker(this.selection.markerId)) this.selection.markerId = null;
    this.emit('selection');
  }

  // ---------- tracks ----------
  getTrack(id: string | null | undefined): Track | null { return this.project.tracks.find((tr) => tr.id === id) || null; }
  addTrack(kind: TrackKind, name?: string | null, { silent = false, index }: { silent?: boolean; index?: number } = {}): Track {
    if (!silent) this.pushHistory();
    const n = this.project.tracks.filter((tr) => tr.kind === kind).length + 1;
    const track: Track = { id: uid(), kind, name: name || `${t(kind === 'video' ? 'track.video' : 'track.audio')} ${n}`, muted: false, solo: false, locked: false, hidden: false, volume: 1, opacity: 1 };
    if (index == null) {
      // video tracks are grouped at the top (index 0 = top layer), audio tracks below
      if (kind === 'video') this.project.tracks.unshift(track);
      else this.project.tracks.push(track);
    } else this.project.tracks.splice(index, 0, track);
    if (!silent) this.changed('addTrack');
    return track;
  }
  removeTrack(id: string) {
    const tr = this.getTrack(id); if (!tr) return;
    this.pushHistory();
    this.project.clips = this.project.clips.filter((c) => c.trackId !== id);
    this.project.tracks = this.project.tracks.filter((x) => x.id !== id);
    this._pruneSelection();
    this.changed('removeTrack');
  }
  updateTrack(id: string, patch: Partial<Track>, { silent = false, history = true }: { silent?: boolean; history?: boolean } = {}) {
    const tr = this.getTrack(id); if (!tr) return;
    if (history && !silent) this.pushHistory();
    Object.assign(tr, patch);
    if (!silent) this.changed('updateTrack');
  }
  firstTrackOfKind(kind: TrackKind): Track | null { return this.project.tracks.find((tr) => tr.kind === kind) || null; }

  // ---------- clips ----------
  getClip(id: string | null | undefined): Clip | null { return this.project.clips.find((c) => c.id === id) || null; }
  clipsOnTrack(trackId: string): Clip[] { return this.project.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start); }
  clipEnd(c: Clip) { return c.start + c.duration; }
  addClip(data: Partial<Clip>, { silent = false }: { silent?: boolean } = {}): Clip {
    if (!silent) this.pushHistory();
    const clip = defaultClip(data);
    this.project.clips.push(clip);
    if (!silent) this.changed('addClip');
    return clip;
  }
  /** Moves every text on a track earlier or later together; the first stops at the start of the timeline. */
  shiftTexts(trackId: string, by: number) {
    const texts = this.clipsOnTrack(trackId).filter((c) => c.kind === 'text');
    const d = Math.max(by, -Math.min(...texts.map((c) => c.start)));
    if (!texts.length || !d) return;
    this.pushHistory();
    for (const c of texts) c.start += d;
    this.changed('shiftTexts');
  }
  removeClips(ids: string[], { silent = false }: { silent?: boolean } = {}) {
    const set = new Set(ids);
    if (!set.size) return;
    if (!silent) this.pushHistory();
    this.project.clips = this.project.clips.filter((c) => !set.has(c.id));
    this._pruneSelection();
    if (!silent) this.changed('removeClips');
  }
  updateClip(id: string, patch: Partial<Clip>, { silent = false, history = true }: { silent?: boolean; history?: boolean } = {}): Clip | null {
    const c = this.getClip(id); if (!c) return null;
    if (history && !silent) this.pushHistory();
    Object.assign(c, patch);
    if (!silent) this.changed('updateClip');
    return c;
  }

  /** Whether kind of media can be placed on given track kind. */
  canPlaceKind(mediaKind: PlacementKind | null, trackKind: TrackKind): boolean {
    if (trackKind === 'video') return mediaKind === 'video' || mediaKind === 'image' || mediaKind === 'text' || mediaKind === 'magnifier';
    return mediaKind === 'audio' || mediaKind === 'video';
  }
  /** Placement kind of a clip: media kind, or 'text' for text layers. */
  clipKind(clip: Clip): PlacementKind | null { if (clip.kind !== 'media') return clip.kind; const m = clip.mediaId ? this.media.get(clip.mediaId) : null; return m ? m.kind : null; }
  /** The clip that directly follows `clip` on its track (touching within tolerance), or null. */
  adjacentNext(clip: Clip, tol = 0.02): Clip | null {
    const end = clip.start + clip.duration;
    return this.project.clips.find((c) => c.trackId === clip.trackId && c.id !== clip.id && Math.abs(c.start - end) <= tol) || null;
  }
  adjacentPrev(clip: Clip, tol = 0.02): Clip | null {
    return this.project.clips.find((c) => c.trackId === clip.trackId && c.id !== clip.id && Math.abs(c.start + c.duration - clip.start) <= tol) || null;
  }
  /** Is [start, start+duration) free on track (ignoring excluded clip ids)? */
  isFree(trackId: string, start: number, duration: number, excludeIds: string[] = []): boolean {
    const ex = new Set(excludeIds);
    const end = start + duration;
    return !this.project.clips.some((c) => c.trackId === trackId && !ex.has(c.id) && c.start < end - EPS && this.clipEnd(c) > start + EPS);
  }
  /** Find the largest gap [lo, hi] on track containing `start` (or the gap after the last clip). */
  gapAt(trackId: string, start: number, excludeIds: string[] = []): { lo: number; hi: number } | null {
    const ex = new Set(excludeIds);
    const clips = this.clipsOnTrack(trackId).filter((c) => !ex.has(c.id));
    let lo = 0, hi = Infinity;
    for (const c of clips) {
      const e = this.clipEnd(c);
      if (e <= start + EPS) lo = Math.max(lo, e);
      else if (c.start >= start - EPS) { hi = Math.min(hi, c.start); }
      else return null; // start lies inside a clip
    }
    return { lo, hi };
  }
  /** Find placement near desired start: returns a start value or null if it cannot fit. */
  findPlacement(trackId: string, desiredStart: number, duration: number, excludeIds: string[] = []): number | null {
    desiredStart = Math.max(0, desiredStart);
    if (this.isFree(trackId, desiredStart, duration, excludeIds)) return desiredStart;
    const gap = this.gapAt(trackId, desiredStart, excludeIds);
    if (gap && gap.hi - gap.lo >= duration - EPS) return clamp(desiredStart, gap.lo, gap.hi - duration);
    // search gaps around
    const ex = new Set(excludeIds);
    const clips = this.clipsOnTrack(trackId).filter((c) => !ex.has(c.id));
    const candidates: { lo: number; hi: number }[] = [];
    let prevEnd = 0;
    for (const c of clips) {
      if (c.start - prevEnd >= duration - EPS) candidates.push({ lo: prevEnd, hi: c.start - duration });
      prevEnd = Math.max(prevEnd, this.clipEnd(c));
    }
    candidates.push({ lo: prevEnd, hi: Infinity });
    let best: number | null = null, bestDist = Infinity;
    for (const g of candidates) {
      const s = clamp(desiredStart, g.lo, g.hi);
      const d = Math.abs(s - desiredStart);
      if (d < bestDist) { best = s; bestDist = d; }
    }
    return best;
  }
  /** Max duration for a clip given media (Infinity for images). */
  maxClipDuration(clip: Clip): number {
    if (clip.kind !== 'media') return Infinity;
    const m = clip.mediaId ? this.media.get(clip.mediaId) : null;
    if (!m || m.kind === 'image') return Infinity;
    return Math.max(0, localAt(clip, m.duration));
  }
  splitClipAt(id: string, time: number): Clip | null {
    const c = this.getClip(id); if (!c) return null;
    if (time <= c.start + 0.01 || time >= this.clipEnd(c) - 0.01) return null;
    this.pushHistory();
    const right = this._splitAt(c, time);
    this.changed('split');
    return right;
  }
  /** Splits a clip in two at `time` without history or change events; returns the right half. */
  _splitAt(c: Clip, time: number): Clip {
    const first = c.duration;
    const d1 = time - c.start;
    c.duration = d1;
    // fades and transitions are kept on the outer edges only
    // keyframes are relative to the clip's start: the right half keeps the same motion, shifted
    const right = defaultClip({ ...c, id: uid(), start: time, duration: first - d1, ...(c.kind === 'media' ? afterCut(c, d1) : {}), fadeIn: 0, transIn: defaultTransition(), transOut: { ...c.transOut }, keyframes: c.keyframes.map((k) => ({ ...k, t: k.t - d1 })), wordTimes: c.wordTimes.map((w) => w - d1) });
    c.fadeOut = 0; c.transOut = defaultTransition();
    this.project.clips.push(right);
    return right;
  }

  // ---------- three-point editing ----------
  /** Removes [a, b) from a track: clips inside go, clips across an edge are trimmed, a clip across both is split. No history. */
  _cutRange(trackId: string, a: number, b: number) {
    for (const c of this.clipsOnTrack(trackId)) {
      const end = c.start + c.duration;
      if (end <= a + EPS || c.start >= b - EPS) continue;
      if (c.start < a - EPS && end > b + EPS) { const right = this._splitAt(c, b); this._trimEnd(c, a); void right; continue; }
      if (c.start >= a - EPS && end <= b + EPS) { this.project.clips = this.project.clips.filter((x) => x.id !== c.id); continue; }
      if (c.start < a) this._trimEnd(c, a);
      else this._trimStart(c, b);
    }
  }
  _trimEnd(c: Clip, time: number) { c.duration = Math.max(MIN_EDIT, time - c.start); c.fadeOut = Math.min(c.fadeOut, c.duration); }
  _trimStart(c: Clip, time: number) {
    const cut = time - c.start;
    if (c.kind === 'media') Object.assign(c, afterCut(c, cut));
    c.keyframes = c.keyframes.map((k) => ({ ...k, t: k.t - cut }));
    c.wordTimes = c.wordTimes.map((w) => w - cut);
    c.start = time; c.duration = Math.max(MIN_EDIT, c.duration - cut); c.fadeIn = Math.min(c.fadeIn, c.duration);
  }
  /** Moves every clip on the tracks that starts at or after `from` by `delta` seconds. No history. */
  _shift(trackIds: string[], from: number, delta: number) {
    const set = new Set(trackIds);
    for (const c of this.project.clips) if (c.trackId && set.has(c.trackId) && c.start >= from - EPS) c.start = Math.max(0, c.start + delta);
  }
  /** Tracks an edit may change: unlocked ones. */
  _editableTracks(): string[] { return this.project.tracks.filter((tr) => !tr.locked).map((tr) => tr.id); }

  /**
   * Insert (,) or overwrite (.) a source range onto a track at `time`. An insert opens a hole of the
   * range's length on every unlocked track (so what follows stays in sync, like sync locks on);
   * an overwrite replaces whatever the target track holds there. One undo step.
   */
  placeEdit(data: Partial<Clip> & { trackId: string; duration: number }, time: number, mode: 'insert' | 'overwrite'): Clip {
    this.pushHistory();
    const dur = data.duration;
    if (mode === 'insert') {
      const tracks = this._editableTracks();
      // a clip across the edit point is cut there, so its right half moves along
      for (const c of [...this.project.clips]) if (c.trackId && tracks.includes(c.trackId) && time > c.start + EPS && time < c.start + c.duration - EPS) this._splitAt(c, time);
      this._shift(tracks, time, dur);
    } else this._cutRange(data.trackId, time, time + dur);
    const clip = defaultClip({ ...data, start: time });
    this.project.clips.push(clip);
    this.changed(mode);
    return clip;
  }
  /** Lift (;) removes the marked range from every unlocked track and leaves the gap; extract (') also closes it. */
  removeRange(a: number, b: number, ripple: boolean): boolean {
    if (!(b - a > EPS)) return false;
    const tracks = this._editableTracks();
    const touched = this.project.clips.some((c) => c.trackId && tracks.includes(c.trackId) && c.start < b - EPS && c.start + c.duration > a + EPS);
    if (!touched && !ripple) return false;
    this.pushHistory();
    for (const id of tracks) this._cutRange(id, a, b);
    if (ripple) this._shift(tracks, b, -(b - a));
    this._pruneSelection();
    this.changed(ripple ? 'extract' : 'lift');
    return true;
  }

  // ---------- In / Out marks (not part of the project) ----------
  /** In / Out of each source media item, in its own seconds. */
  sourceMarks = new Map<string, { in: number | null; out: number | null }>();
  /** In / Out on the timeline. */
  programMarks: { in: number | null; out: number | null } = { in: null, out: null };
  /** Which monitor I / O and the edit keys work on: the one used last. */
  activeMonitor: 'source' | 'program' = 'program';
  setSourceMark(mediaId: string, which: 'in' | 'out', time: number | null) {
    const m = this.sourceMarks.get(mediaId) ?? { in: null, out: null };
    m[which] = time;
    // a mark on the wrong side of the other one starts a new range
    if (m.in != null && m.out != null && m.out <= m.in) { if (which === 'in') m.out = null; else m.in = null; }
    this.sourceMarks.set(mediaId, m);
    this.emit('marks');
  }
  setProgramMark(which: 'in' | 'out', time: number | null) {
    const m = this.programMarks;
    m[which] = time;
    if (m.in != null && m.out != null && m.out <= m.in) { if (which === 'in') m.out = null; else m.in = null; }
    this.emit('marks');
  }
  clearMarks(target: 'source' | 'program', mediaId?: string | null) {
    if (target === 'program') this.programMarks = { in: null, out: null };
    else if (mediaId) this.sourceMarks.delete(mediaId);
    this.emit('marks');
  }
  setActiveMonitor(m: 'source' | 'program') { if (this.activeMonitor !== m) { this.activeMonitor = m; this.emit('marks'); } }
  duplicateClip(id: string): Clip | null {
    const c = this.getClip(id); if (!c) return null;
    const start = this.findPlacement(c.trackId!, this.clipEnd(c), c.duration, []);
    if (start == null) return null;
    this.pushHistory();
    const copy = defaultClip({ ...c, id: uid(), start });
    this.project.clips.push(copy);
    this.changed('duplicate');
    return copy;
  }
  // ---------- speed ----------
  /**
   * Plays a clip faster or slower (and with a curve): the same stretch of source in more or less time.
   * What follows on the track moves along, so nothing overlaps and no gap opens.
   */
  setSpeed(id: string, speed: number, curve?: SpeedCurveKey) {
    const c = this.getClip(id); if (!c || c.kind !== 'media') return;
    const length = sourceLength(c), old = c.duration, end = c.start + old;
    this.pushHistory();
    c.speed = clamp(speed, 0.1, 10);
    c.speedCurve = curve ?? c.speedCurve;
    c.duration = Math.max(MIN_EDIT, length / c.speed);
    c.curveFrom = 0; c.curveSpan = c.speedCurve === 'none' ? 0 : c.duration;
    const k = c.duration / old;
    c.keyframes = c.keyframes.map((f) => ({ ...f, t: f.t * k }));
    c.fadeIn = Math.min(c.fadeIn, c.duration); c.fadeOut = Math.min(c.fadeOut, c.duration);
    for (const x of this.project.clips) if (x.id !== c.id && x.trackId === c.trackId && x.start >= end - EPS) x.start = Math.max(0, x.start + c.duration - old);
    this.changed('speed');
  }
  /**
   * Freeze frame: holds the picture at `time` for `hold` seconds. The clip is cut there and the still
   * (an image of that frame) goes in between with the clip's look; the rest of the track moves along.
   */
  insertFreeze(id: string, imageId: string, time: number, hold: number): Clip | null {
    const c = this.getClip(id); if (!c) return null;
    this.pushHistory();
    const end = c.start + c.duration;
    const inside = time > c.start + 0.01 && time < end - 0.01;
    const at = inside ? time : time <= c.start + 0.01 ? c.start : end;
    if (inside) this._splitAt(c, at);
    this._shift([c.trackId!], at, hold);
    const still = defaultClip({ ...c, ...valuesAt(c, at - c.start), id: uid(), mediaId: imageId, start: at, duration: hold, offset: 0, speed: 1, speedCurve: 'none', curveSpan: 0, curveFrom: 0, reversedFrom: null, transIn: defaultTransition(), transOut: defaultTransition(), fadeIn: 0, fadeOut: 0, keyframes: [], muted: true });
    this.project.clips.push(still);
    this.changed('freeze');
    return still;
  }

  // ---------- ripple edits ----------
  /** Removes clips and closes the hole each one leaves on its track: what follows moves left by its length. */
  rippleDelete(ids: string[]) {
    const gone = ids.map((id) => this.getClip(id)).filter((c): c is Clip => !!c && !this.getTrack(c.trackId)?.locked);
    if (!gone.length) return 0;
    this.pushHistory();
    // the latest first, so each shift is measured on the track as it then is
    gone.sort((a, b) => b.start - a.start);
    for (const c of gone) {
      this.project.clips = this.project.clips.filter((x) => x.id !== c.id);
      const end = c.start + c.duration;
      for (const x of this.project.clips) if (x.trackId === c.trackId && x.start >= end - EPS) x.start = Math.max(0, x.start - c.duration);
    }
    this._pruneSelection();
    this.changed('rippleDelete');
    return gone.length;
  }
  /** Closes the empty stretch at `time` on each of the tracks: what follows moves left to meet what is before. Returns how many gaps closed. */
  closeGap(trackIds: string[], time: number): number {
    const gaps = trackIds.map((id) => ({ id, gap: this.gapAt(id, time) })).filter((x) => x.gap && isFinite(x.gap.hi) && x.gap.hi - x.gap.lo > 1e-3 && !this.getTrack(x.id)?.locked);
    if (!gaps.length) return 0;
    this.pushHistory();
    for (const { id, gap } of gaps) for (const x of this.project.clips) if (x.trackId === id && x.start >= gap!.hi - EPS) x.start -= gap!.hi - gap!.lo;
    this.changed('closeGap');
    return gaps.length;
  }
  /**
   * Ripple trim to the playhead (Q / W): the part of each clip under `time` before (Q) or after (W) the
   * playhead is cut away and everything after it on the track moves left to close the hole.
   */
  rippleTrim(clipIds: string[], time: number, side: 'start' | 'end'): number {
    const hit = clipIds.map((id) => this.getClip(id)).filter((c): c is Clip => !!c && time > c.start + MIN_EDIT && time < c.start + c.duration - MIN_EDIT && !this.getTrack(c.trackId)?.locked);
    if (!hit.length) return 0;
    this.pushHistory();
    for (const c of hit) {
      const end = c.start + c.duration;
      const cut = side === 'start' ? time - c.start : end - time;
      if (side === 'start') {
        if (c.kind === 'media') Object.assign(c, afterCut(c, cut));
        c.keyframes = c.keyframes.map((k) => ({ ...k, t: k.t - cut }));
        c.fadeIn = Math.min(c.fadeIn, c.duration - cut);
      } else c.fadeOut = Math.min(c.fadeOut, c.duration - cut);
      c.duration -= cut;
      for (const x of this.project.clips) if (x.id !== c.id && x.trackId === c.trackId && x.start >= end - EPS) x.start -= cut;
    }
    this.changed('rippleTrim');
    return hit.length;
  }

  // ---------- markers ----------
  getMarker(id: string | null | undefined): Marker | null { return this.project.markers.find((m) => m.id === id) || null; }
  sortedMarkers(): Marker[] { return this.project.markers.slice().sort((a, b) => a.time - b.time); }
  addMarker(time: number, patch: Partial<Marker> = {}): Marker {
    this.pushHistory();
    const n = this.project.markers.length + 1;
    const m = defaultMarker({ time: Math.max(0, time), name: t('marker.default', { n }), ...patch });
    this.project.markers.push(m);
    this.selection.markerId = m.id;
    this.changed('marker');
    this.emit('selection');
    return m;
  }
  /** Beat markers (replacing earlier ones at the same moments), as one undo step. */
  addBeatMarkers(times: number[], name: string) {
    this.pushHistory();
    const near = (t: number) => times.some((x) => Math.abs(x - t) < 0.02);
    this.project.markers = this.project.markers.filter((m) => !(m.name === name && near(m.time)));
    for (const time of times) this.project.markers.push(defaultMarker({ time, name, color: MARKER_COLORS[4] }));
    this.changed('marker');
  }
  updateMarker(id: string, patch: Partial<Marker>, { silent = false }: { silent?: boolean } = {}) {
    const m = this.getMarker(id); if (!m) return;
    if (!silent) this.pushHistory();
    Object.assign(m, patch);
    if (!silent) this.changed('marker');
  }
  removeMarker(id: string) {
    if (!this.getMarker(id)) return;
    this.pushHistory();
    this.project.markers = this.project.markers.filter((m) => m.id !== id);
    this._pruneSelection();
    this.changed('marker');
  }
  selectMarker(id: string | null) { this.selection.markerId = id; if (id) { this.selection.clipIds = new Set(); this.selection.trackId = null; } this.emit('selection'); }
  /** The marker after (dir 1) or before (dir −1) a time. */
  adjacentMarker(time: number, dir: 1 | -1): Marker | null {
    const ms = this.sortedMarkers();
    return (dir > 0 ? ms.find((m) => m.time > time + 1e-3) : ms.reverse().find((m) => m.time < time - 1e-3)) || null;
  }
  /** Markers as CSV (name, in, out, duration, colour, comment), timecodes at the project frame rate. */
  markersCsv(): string {
    const fps = this.project.fps;
    const q = (v: string) => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const rows = [['Name', 'In', 'Out', 'Duration', 'Color', 'Comment']];
    for (const m of this.sortedMarkers()) rows.push([m.name, formatTime(m.time, { fps }), formatTime(m.time + m.duration, { fps }), formatTime(m.duration, { fps }), m.color, m.comment]);
    return rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
  }

  projectDuration() { return this.project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0); }

  // ---------- media ----------
  addMedia(m: MediaItem) { this.media.set(m.id, m); this.emit('media'); return m; }
  removeMedia(id: string) {
    const m = this.media.get(id); if (!m) return;
    const clipIds = this.project.clips.filter((c) => c.mediaId === id).map((c) => c.id);
    if (clipIds.length) this.removeClips(clipIds);
    this.media.delete(id);
    if (m.url) { try { URL.revokeObjectURL(m.url); } catch { /* ignore */ } }
    this.emit('media');
  }

  // ---------- selection ----------
  selectClips(ids: string[], { add = false }: { add?: boolean } = {}) {
    if (!add) this.selection.clipIds = new Set();
    if (ids.length) this.selection.markerId = null;
    for (const id of ids) if (this.getClip(id)) this.selection.clipIds.add(id);
    if (ids.length) this.selection.trackId = null;
    this.emit('selection');
  }
  toggleClip(id: string) {
    if (this.selection.clipIds.has(id)) this.selection.clipIds.delete(id); else this.selection.clipIds.add(id);
    this.selection.trackId = null;
    this.emit('selection');
  }
  selectTrack(id: string) { this.selection.clipIds = new Set(); this.selection.trackId = id; this.selection.markerId = null; this.emit('selection'); }
  clearSelection() { this.selection.clipIds = new Set(); this.selection.trackId = null; this.selection.markerId = null; this.emit('selection'); }
  setCropMode(id: string | null) { if (this.cropClipId !== id) { this.cropClipId = id; this.emit('crop'); } }
  selectedClips(): Clip[] { return [...this.selection.clipIds].map((id) => this.getClip(id)).filter((c): c is Clip => !!c); }

  // ---------- project (de)serialisation ----------
  toJSON(): ProjectFile {
    return {
      app: 'veditor', version: 1,
      project: this.project,
      media: [...this.media.values()].map((m) => ({ id: m.id, name: m.name, kind: m.kind, duration: m.duration, width: m.width, height: m.height, size: m.size, type: m.type })),
    };
  }
  /** Puts another project in place of this one as one undoable step (a template, say); media stay in the library. */
  replaceProject(project: Project) {
    this.pushHistory();
    this.project = { ...defaultProject(), ...project };
    this.selection = { clipIds: new Set(), trackId: null, markerId: null };
    this.dirty = true;
    this.emit('selection');
    this.emit('change', { reason: 'load' });
  }
  loadProject(project: Project) {
    this.project = { ...defaultProject(), ...project };
    this.project.clips = (this.project.clips || []).map((c) => defaultClip(c));
    this.project.tracks = (this.project.tracks || []).map((tr) => ({ ...tr, opacity: tr.opacity ?? 1 }));
    this.project.markers = (this.project.markers || []).map((m) => defaultMarker(m));
    this.history = []; this.future = [];
    this.selection = { clipIds: new Set(), trackId: null, markerId: null };
    this.dirty = false;
    this.emit('history');
    this.emit('selection');
    this.emit('change', { reason: 'load' });
  }
}

// ---------- helpers ----------
export function formatTime(sec: number, { ms = true, fps = null as number | null }: { ms?: boolean; fps?: number | null } = {}) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const pad = (n: number, l = 2) => String(n).padStart(l, '0');
  let out = (h ? pad(h) + ':' : '') + pad(m) + ':' + pad(s);
  if (fps) out += '.' + pad(Math.floor((sec - Math.floor(sec)) * fps));
  else if (ms) out += '.' + pad(Math.floor((sec - Math.floor(sec)) * 1000), 3);
  return out;
}
export function formatDurationShort(sec: number) {
  if (!isFinite(sec)) return '--:--';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  const h = Math.floor(m / 60);
  return (h ? h + ':' + String(m % 60).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0');
}
export function formatBytes(n: number) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}
