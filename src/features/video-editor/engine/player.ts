// ===================== Playback engine: canvas compositor + Web Audio mixer =====================
import { audioFxActive, clamp, gradeActive, type Store } from './state';
import { buildAudioFx, type AudioFxChain } from './audiofx';
import { Grader } from './grade';
import { LoudnessMeter } from './loudness';
import { ensureFont } from './fonts';
import { animatedAt } from './keyframes';
import { rateAt, sourceAt } from './speed';
import { PixelFx, pixelFxActive } from './pixelfx';
import { graphemes, textFrame, type GlyphFx, type TextFrame } from './textanim';
import type { Clip, Track, TransitionType } from './types';

export interface MediaNode {
  el: HTMLVideoElement | HTMLAudioElement | HTMLImageElement | null; gain: GainNode | null; src?: MediaElementAudioSourceNode; kind: string; mediaId: string; trackId: string | null; ready: boolean; lastSeek: number;
  /** The clip's audio effect chain, between the source and its gain, while it has any effect. */
  fx?: AudioFxChain; fxKey?: string;
}
/** `next` is set on a predecessor that is drawn only because `next` is transitioning in over it. */
export interface VisualEntry { clip: Clip; track: Track; extended: boolean; next?: Clip }
export type ShapeKind = 'iris' | 'diamond' | 'clock' | 'barn-h' | 'barn-v' | 'blinds-h' | 'blinds-v';
export interface TransitionFx {
  alpha: number; dx: number; dy: number; scale: number; scaleX: number; rotate: number;
  wipe: { from: 'left' | 'right' | 'top' | 'bottom'; p: number } | null;
  shape: { kind: ShapeKind; p: number } | null;
  blur: number; pixel: number;
  /** A colour laid over the picture (dip to black / white). */
  overlay: { color: string; alpha: number } | null;
}
export interface Rect { x: number; y: number; w: number; h: number }
/** Where a layer sits: its rectangle before rotation, the rotation (degrees) around its centre, and – for cropped media – the uncropped picture. */
export interface LayerFrame extends Rect { rotation: number; full: Rect | null }
/** A cropped media layer: the part of the source drawn, and where (`crop`), inside the uncropped picture (`full`). */
interface MediaGeom { full: Rect; crop: Rect; sx: number; sy: number; sw: number; sh: number; el: CanvasImageSource; nw: number; nh: number }
interface TextLayout { lines: string[]; fontPx: number; lh: number; blockW: number; blockH: number; cx: number; cy: number; left: number; pad: number; bx: number; by: number; bw: number; bh: number }

const blankFx = (): TransitionFx => ({ alpha: 1, dx: 0, dy: 0, scale: 1, scaleX: 1, rotate: 0, wipe: null, shape: null, blur: 0, pixel: 0, overlay: null });

/**
 * One transition's contribution to a clip's look. p: 0 = fully transitioned-out, 1 = fully shown;
 * dir: +1 for in, -1 for out; hasPrev: the clip blends out of an adjacent predecessor on its track.
 */
export function applyTransition(fx: TransitionFx, type: TransitionType, p: number, dir: number, hasPrev: boolean) {
  const blend = hasPrev && dir > 0;
  switch (type) {
    case 'fade': fx.alpha *= p; break;
    case 'fade-black': case 'fade-white': {
      // dip: the outgoing picture goes to the colour, the incoming one comes back out of it
      const color = type === 'fade-black' ? '#000000' : '#ffffff';
      if (blend) fx.alpha *= p >= 0.5 ? 1 : 0; else fx.alpha *= clamp(p * 2, 0, 1);
      fx.overlay = { color, alpha: clamp((1 - p) * 2, 0, 1) };
      break;
    }
    case 'slide-left': case 'push-left': fx.dx += (1 - p) * dir; break;   // in: from the right; out: to the left
    case 'slide-right': case 'push-right': fx.dx -= (1 - p) * dir; break;
    case 'slide-up': case 'push-up': fx.dy += (1 - p) * dir; break;
    case 'slide-down': case 'push-down': fx.dy -= (1 - p) * dir; break;
    // reveal: the incoming clip stays put and is uncovered as the predecessor slides off it
    case 'reveal-left': if (dir > 0) fx.wipe = { from: 'right', p }; else fx.dx -= 1 - p; break;
    case 'reveal-right': if (dir > 0) fx.wipe = { from: 'left', p }; else fx.dx += 1 - p; break;
    case 'wipe-left': fx.wipe = { from: dir > 0 ? 'right' : 'left', p }; break;
    case 'wipe-right': fx.wipe = { from: dir > 0 ? 'left' : 'right', p }; break;
    case 'wipe-up': fx.wipe = { from: dir > 0 ? 'bottom' : 'top', p }; break;
    case 'wipe-down': fx.wipe = { from: dir > 0 ? 'top' : 'bottom', p }; break;
    case 'barn-h': case 'barn-v': case 'iris': case 'diamond': case 'clock': case 'blinds-h': case 'blinds-v':
      fx.shape = { kind: type, p }; break;
    case 'zoom': fx.scale *= 0.6 + 0.4 * p; fx.alpha *= p; break;
    case 'zoom-out': fx.scale *= 1 + 0.6 * (1 - p); fx.alpha *= p; break;
    case 'cross-zoom': fx.scale *= 1 + 0.5 * (1 - p); fx.blur += (1 - p) * 16; fx.alpha *= p; break;
    case 'spin': fx.rotate += (1 - p) * Math.PI * dir; fx.scale *= 0.2 + 0.8 * p; fx.alpha *= clamp(p * 1.5, 0, 1); break;
    case 'flip': fx.scaleX *= blend ? (p < 0.5 ? 0 : (p - 0.5) * 2) : p; break;
    case 'blur': fx.blur += (1 - p) * 24; fx.alpha *= 0.3 + 0.7 * p; break;
    case 'pixelate': fx.pixel = Math.max(fx.pixel, (1 - p) * 48); fx.alpha *= blend ? p : clamp(p * 2, 0, 1); break;
    default: break;
  }
}

/** The visible region of a shape transition at progress p (0 = nothing, 1 = everything). */
function shapePath(g: CanvasRenderingContext2D, kind: ShapeKind, p: number, d: Rect) {
  const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
  switch (kind) {
    case 'iris': g.arc(cx, cy, p * Math.hypot(d.w, d.h) / 2, 0, Math.PI * 2); break;
    case 'diamond': {
      const r = p * (d.w + d.h) / 2;
      g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath();
      break;
    }
    case 'clock': {
      const r = Math.hypot(d.w, d.h);
      g.moveTo(cx, cy); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.closePath();
      break;
    }
    case 'barn-h': g.rect(cx - (d.w * p) / 2, d.y, d.w * p, d.h); break;
    case 'barn-v': g.rect(d.x, cy - (d.h * p) / 2, d.w, d.h * p); break;
    case 'blinds-h': { const n = 10, s = d.h / n; for (let i = 0; i < n; i++) g.rect(d.x, d.y + i * s, d.w, s * p); break; }
    case 'blinds-v': { const n = 12, s = d.w / n; for (let i = 0; i < n; i++) g.rect(d.x + i * s, d.y, s * p, d.h); break; }
  }
}

const DRIFT_TOLERANCE = 0.2;   // seconds before a playing element is re-synced
const SCRUB_TOLERANCE = 0.02;  // seconds when paused/scrubbing
const PREROLL = 1.5;           // seconds ahead to pre-seek upcoming clips

export function hexToRgba(hex: string, alpha = 1) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return `rgba(0,0,0,${alpha})`;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
}

type Fn = (d?: any) => void;
class Emitter {
  private _l: Record<string, Set<Fn>> = {};
  on(ev: string, fn: Fn) { (this._l[ev] ||= new Set()).add(fn); return () => { this._l[ev].delete(fn); }; }
  emit(ev: string, d?: any) { this._l[ev]?.forEach((f) => f(d)); }
}

export class Player extends Emitter {
  store: Store;
  canvas: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  host: HTMLElement;
  audio: AudioContext | null = null; // created lazily on the first user gesture
  mixBus!: GainNode; monitorGain!: GainNode; recDest!: MediaStreamAudioDestinationNode;
  /** Loudness of the programme mix, created with the audio graph. */
  meter: LoudnessMeter | null = null;
  nodes = new Map<string, MediaNode>();
  trackGains = new Map<string, GainNode>();
  playing = false;
  viewMode: 'composite' | 'grid' = 'composite';
  monitorVolume = 1;
  monitorMuted = false;
  exporting = false;
  /** Decoded pictures by clip while an export draws the film frame by frame; they stand in for the media elements, which rest. */
  frames: Map<string, HTMLCanvasElement | OffscreenCanvas> | null = null;
  private _time = 0;
  private _startCtx = 0;
  private _startTime = 0;
  private _raf = 0;
  private _unsub: (() => void)[] = [];
  private _attached = false;
  private _pixCanvas: HTMLCanvasElement | null = null;
  private _reflCanvas: HTMLCanvasElement | null = null;
  private _magCanvas: HTMLCanvasElement | null = null;
  private _grader: Grader | null | undefined;
  private _pixelFx: PixelFx | null | undefined;
  private _fillCanvas: HTMLCanvasElement | null = null;
  constructor(store: Store, canvas: HTMLCanvasElement, host: HTMLElement) {
    super();
    this.store = store;
    this.canvas = canvas;
    this.ctx2d = canvas.getContext('2d', { alpha: false })!;
    this.host = host;
    this._loop = this._loop.bind(this);
    // attach() starts the render loop; the React provider (or play()) calls it, so an unused
    // instance never leaks an animation-frame loop
  }

  /**
   * Start the render loop and follow store changes. Idempotent, and the inverse of destroy():
   * React StrictMode (and route remounts) run effect cleanups and re-run the effects on the same
   * engine instance, so a destroyed player must be able to come back to life.
   */
  attach() {
    if (this._attached) return;
    this._attached = true;
    this._unsub.push(this.store.on('change', () => this._syncNodes()), this.store.on('media', () => this._syncNodes()));
    this._syncNodes();
    this._raf = requestAnimationFrame(this._loop);
  }

  // ---------- audio graph ----------
  ensureAudio() {
    if (this.audio) return this.audio;
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    this.audio = ctx;
    this.mixBus = ctx.createGain();
    this.monitorGain = ctx.createGain();
    this.recDest = ctx.createMediaStreamDestination();
    this.mixBus.connect(this.monitorGain);
    this.monitorGain.connect(ctx.destination);
    this.mixBus.connect(this.recDest);
    this.meter = new LoudnessMeter(ctx, this.mixBus);
    this._applyMonitor();
    // attach the audio graph to elements that were created before the context existed
    // (they were kept muted); re-using them avoids reloading and re-decoding the media
    this._syncNodes();
    return ctx;
  }
  async resumeAudio() {
    const ctx = this.ensureAudio();
    // some browsers leave resume() pending forever without a user gesture; never let that stall playback
    if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]); } catch { /* ignore */ } }
  }
  _applyMonitor() {
    if (!this.monitorGain || !this.audio) return;
    const v = this.monitorMuted ? 0 : this.monitorVolume;
    this.monitorGain.gain.setTargetAtTime(v, this.audio!.currentTime, 0.01);
  }
  setMonitorVolume(v: number) { this.monitorVolume = clamp(v, 0, 1); this._applyMonitor(); }
  setMonitorMuted(m: boolean) { this.monitorMuted = !!m; this._applyMonitor(); }

  _trackGain(trackId: string | null): GainNode | undefined {
    if (!trackId) return undefined;
    let g = this.trackGains.get(trackId);
    if (!g && this.audio) { g = this.audio.createGain(); g.connect(this.mixBus); this.trackGains.set(trackId, g); }
    return g;
  }

  /** Create/destroy media elements to match the clip list. */
  _syncNodes() {
    const clips = this.store.project.clips;
    const alive = new Set();
    for (const c of clips) {
      // a web font is fetched the first time a text layer asks for it; the next frame picks it up
      if (c.kind === 'text') void ensureFont(c.fontFamily);
      const m = c.mediaId ? this.store.media.get(c.mediaId) : null;
      if (!m) continue;
      alive.add(c.id);
      let n: MediaNode | undefined | null = this.nodes.get(c.id);
      if (n && n.mediaId !== c.mediaId) { this._disposeNode(c.id); n = null; }
      if (!n) n = this._createNode(c, m);
      if (this.audio && n.el && n.kind !== 'image' && !n.src) this._attachAudio(n);
      // (re)connect track gain if track changed
      if (n.gain && n.trackId !== c.trackId) {
        try { n.gain.disconnect(); } catch { /* ignore */ }
        const tg = this._trackGain(c.trackId);
        if (tg) n.gain.connect(tg);
        n.trackId = c.trackId;
      }
    }
    for (const id of [...this.nodes.keys()]) if (!alive.has(id)) this._disposeNode(id);
    // drop gains for removed tracks
    for (const id of [...this.trackGains.keys()]) if (!this.store.getTrack(id)) { try { this.trackGains.get(id)!.disconnect(); } catch { /* ignore */ } this.trackGains.delete(id); }
  }
  _createNode(clip: Clip, m: import('./types').MediaItem): MediaNode {
    const n: MediaNode = { el: null, gain: null, kind: m.kind, mediaId: m.id, trackId: null, ready: false, lastSeek: -1 };
    if (m.kind === 'image') {
      n.el = m.image || Object.assign(new Image(), { src: m.url });
      n.ready = true;
    } else {
      const el = document.createElement(m.kind === 'video' ? 'video' : 'audio') as HTMLVideoElement;
      el.preload = 'auto'; el.playsInline = true; el.crossOrigin = 'anonymous';
      el.src = m.url;
      el.addEventListener('loadeddata', () => { n.ready = true; });
      this.host.appendChild(el);
      n.el = el;
      el.muted = true; // silent until the element is routed through the audio graph
      if (this.audio) this._attachAudio(n);
      el.load();
    }
    this.nodes.set(clip.id, n);
    return n;
  }
  /** Route an element through its own GainNode into the mix bus. */
  _attachAudio(n: MediaNode) {
    try {
      n.src = this.audio!.createMediaElementSource(n.el as HTMLMediaElement);
      n.gain = this.audio!.createGain();
      n.gain.gain.value = 0;
      n.src.connect(n.gain);
      (n.el as HTMLMediaElement).muted = false;
      n.trackId = null; // force (re)connection to the track gain in _syncNodes
    } catch (e) { console.warn('audio source failed', e); }
  }
  _disposeNode(id: string) {
    const n = this.nodes.get(id); if (!n) return;
    try { n.gain?.disconnect(); n.src?.disconnect(); n.fx?.disconnect(); } catch { /* ignore */ }
    if (n.el && n.el.tagName !== 'IMG') { const el = n.el as HTMLMediaElement; try { el.pause(); el.removeAttribute('src'); el.load(); el.remove(); } catch { /* ignore */ } }
    this.nodes.delete(id);
  }

  // ---------- transport ----------
  /**
   * The transport follows the audio clock while it runs (so picture and sound stay locked). When the
   * browser keeps the audio context suspended – no user gesture yet, a blocked autoplay – that clock
   * stands still, and playback would silently freeze; the wall clock takes over instead.
   */
  private _wallClock = false;
  _clockNow() { return !this._wallClock && this.audio ? this.audio.currentTime : performance.now() / 1000; }
  get currentTime(): number {
    if (this.playing) return this._startTime + (this._clockNow() - this._startCtx);
    return this._time;
  }
  get duration() { return this.store.projectDuration(); }
  private _warned = new Map<string, number>();
  /** Tells the UI why playback is not doing what was asked; the same warning at most every few seconds. */
  warn(code: 'empty' | 'audio' | 'loading' | 'blocked' | 'media', data: Record<string, string | number> = {}) {
    const key = code + (data.name ?? '');
    const now = performance.now();
    if (now - (this._warned.get(key) ?? -1e9) < 6000) return;
    this._warned.set(key, now);
    this.emit('warn', { code, ...data });
  }
  async play() {
    if (this.playing) return;
    if (this.duration <= 0) { this.warn('empty'); return; }
    this.attach();
    await this.resumeAudio();
    this._wallClock = this.audio!.state !== 'running';
    if (this._wallClock && !this.exporting) this.warn('audio');
    if (this._time >= this.duration - 1e-3) this._time = 0;
    // clips under the playhead that are still loading show nothing yet – say so rather than look broken
    const loading = this.store.project.clips.filter((c) => {
      const n = this.nodes.get(c.id);
      return n && !n.ready && n.kind !== 'image' && this._time >= c.start && this._time < c.start + c.duration;
    });
    if (loading.length) this.warn('loading', { name: loading[0].name || '' });
    this._startCtx = this._clockNow();
    this._startTime = this._time;
    this.playing = true;
    this.emit('play');
  }
  pause() {
    if (!this.playing) return;
    this._time = this.currentTime;
    this.playing = false;
    for (const n of this.nodes.values()) { const el = n.el as HTMLMediaElement | null; if (el && el.pause && !el.paused) el.pause(); }
    this.emit('pause');
    this.emit('time', this._time);
  }
  toggle() { return this.playing ? this.pause() : this.play(); }
  seek(t: number) {
    t = clamp(t, 0, Math.max(0, this.duration));
    if (this.playing) { this._startTime = t; this._startCtx = this._clockNow(); }
    else this._time = t;
    this.emit('time', t);
  }
  stepFrame(dir: number) { this.pause(); this.seek(this.currentTime + dir / this.store.project.fps); }

  /** Wait until every media element used by clips has data (used before exporting). */
  async prepare(timeoutMs = 8000) {
    this.ensureAudio();
    this._syncNodes();
    const waits: Promise<void>[] = [];
    for (const [, n] of this.nodes) {
      if (n.ready || !n.el || n.el.tagName === 'IMG') continue;
      const el = n.el as HTMLMediaElement;
      waits.push(new Promise<void>((res) => {
        const to = setTimeout(res, timeoutMs);
        const h = () => { clearTimeout(to); el.removeEventListener('loadeddata', h); res(); };
        el.addEventListener('loadeddata', h);
        if (el.readyState >= 2) h();
      }));
    }
    await Promise.all(waits);
  }

  // ---------- per-frame ----------
  _loop() {
    this._raf = requestAnimationFrame(this._loop);
    if (this.frames) return; // the export draws
    const t = this.currentTime;
    this._syncElements(t);
    this.render(t);
    if (this.playing) {
      this.emit('time', t);
      if (t >= this.duration) {
        this.pause();
        this._time = this.duration;
        this.emit('time', this._time);
        this.emit('ended');
      }
    }
  }

  _soloActive() { return this.store.project.tracks.some((tr) => tr.solo); }

  _clipGain(clip: Clip, track: Track, t: number, solo: boolean) {
    if (clip.muted || track.muted) return 0;
    if (solo && !track.solo) return 0;
    let g = clip.volume;
    const local = t - clip.start;
    if (clip.fadeIn > 0 && local < clip.fadeIn) g *= clamp(local / clip.fadeIn, 0, 1);
    const rem = clip.duration - local;
    if (clip.fadeOut > 0 && rem < clip.fadeOut) g *= clamp(rem / clip.fadeOut, 0, 1);
    return g;
  }

  /** A clip's level at time t: its volume and fades, and the cross-fade of a transition. `e` is its extension, `prev` what it blends out of. */
  _levelAt(clip: Clip, track: Track, t: number, solo: boolean, e: { until: number } | undefined, prev: Clip | undefined) {
    const end = clip.start + clip.duration, extended = !!e && t >= end;
    let g = this._clipGain(clip, track, extended ? end - 1e-6 : t, solo);
    if (extended) g *= clamp(1 - (t - end) / (e.until - end), 0, 1);
    if (prev && t < clip.start + clip.transIn.duration) g *= clamp((t - clip.start) / clip.transIn.duration, 0, 1);
    return g;
  }

  /**
   * Transition bookkeeping for one frame: for every clip that is directly followed by a clip
   * with a transition-in, the predecessor keeps running ("extended") for the transition duration
   * so both can be blended. Returns { ext: Map<clipId, {until, next}>, fadeIn: Map<clipId, prev> }.
   */
  _transitionInfo() {
    const ext = new Map<string, { until: number; next: Clip }>(), fadeIn = new Map<string, Clip>();
    for (const c of this.store.project.clips) {
      if (!c.transIn || c.transIn.type === 'none' || !(c.transIn.duration > 0)) continue;
      const prev = this.store.adjacentPrev(c);
      if (!prev) continue;
      ext.set(prev.id, { until: c.start + c.transIn.duration, next: c });
      fadeIn.set(c.id, prev);
    }
    return { ext, fadeIn };
  }

  _syncElements(t: number) {
    const solo = this._soloActive();
    const now = this.audio ? this.audio.currentTime : 0;
    for (const track of this.store.project.tracks) {
      const tg = this._trackGain(track.id);
      if (tg) tg.gain.value = track.volume;
    }
    const { ext, fadeIn } = this._transitionInfo();
    for (const clip of this.store.project.clips) {
      const n = this.nodes.get(clip.id);
      if (!n || !n.el || n.kind === 'image') continue;
      const el = n.el as HTMLMediaElement;
      const track = this.store.getTrack(clip.trackId);
      if (!track) continue;
      const end = clip.start + clip.duration;
      const e = ext.get(clip.id);
      const extended = e && t >= end && t < e.until;
      const active = (t >= clip.start && t < end) || extended;
      const localT = sourceAt(clip, t - clip.start);
      this._routeFx(n, clip);
      if (active) {
        const g = this._levelAt(clip, track, t, solo, e, fadeIn.get(clip.id));
        if (n.gain) n.gain.gain.setTargetAtTime(g, now, 0.005);
        // a clip extended by a transition may run past the end of its media: hold the last frame instead of looping
        const pastEnd = isFinite(el.duration) && localT >= el.duration - 0.01;
        const rate = rateAt(clip, t - clip.start);
        if (Math.abs(el.playbackRate - rate) > 0.005) el.playbackRate = rate;
        if (el.preservesPitch !== clip.keepPitch) el.preservesPitch = clip.keepPitch;
        if (this.playing) {
          if (el.paused) {
            if (!pastEnd) {
              if (Math.abs(el.currentTime - localT) > SCRUB_TOLERANCE) el.currentTime = localT;
              el.play().catch((err: DOMException) => {
                // autoplay policy: retried next frame, but the user should know why nothing moves
                if (err?.name === 'NotAllowedError') this.warn('blocked');
                else if (err?.name === 'NotSupportedError') this.warn('media', { name: clip.name || '' });
              });
            }
          } else if (!pastEnd && Math.abs(el.currentTime - localT) > DRIFT_TOLERANCE * Math.max(1, rate)) {
            el.currentTime = localT;
          }
        } else {
          if (!el.paused) el.pause();
          const target = pastEnd ? el.duration : localT;
          if (Math.abs(el.currentTime - target) > SCRUB_TOLERANCE && n.lastSeek !== target) { n.lastSeek = target; el.currentTime = target; }
        }
      } else {
        if (!el.paused) el.pause();
        if (n.gain) n.gain.gain.value = 0;
        // preroll: park the element on its first frame shortly before it becomes active
        if (t < clip.start && clip.start - t < PREROLL && Math.abs(el.currentTime - clip.offset) > SCRUB_TOLERANCE && n.lastSeek !== clip.offset) {
          n.lastSeek = clip.offset; el.currentTime = clip.offset;
        }
      }
    }
  }

  /** Puts a clip's effect chain between its source and its gain while it has effects, and keeps it current. */
  _routeFx(n: MediaNode, clip: Clip) {
    if (!n.src || !n.gain || !this.audio) return;
    const want = audioFxActive(clip.audioFx);
    if (want && !n.fx) {
      n.fx = buildAudioFx(this.audio, clip.audioFx);
      n.fxKey = JSON.stringify(clip.audioFx);
      try { n.src.disconnect(); } catch { /* ignore */ }
      n.src.connect(n.fx.input); n.fx.output.connect(n.gain);
    } else if (!want && n.fx) {
      n.fx.disconnect(); n.fx = undefined; n.fxKey = undefined;
      try { n.src.disconnect(); } catch { /* ignore */ }
      n.src.connect(n.gain);
    } else if (n.fx) {
      const key = JSON.stringify(clip.audioFx);
      if (key !== n.fxKey) { n.fxKey = key; n.fx.update(clip.audioFx); }
    }
  }

  /** Active visual clips ordered bottom→top (track order reversed). A predecessor that is being
   *  blended into the next clip by a transition is included just below it, flagged `extended`. */
  _visualClips(t: number): VisualEntry[] {
    const out: VisualEntry[] = [];
    const tracks = this.store.project.tracks;
    for (let i = tracks.length - 1; i >= 0; i--) {
      const tr = tracks[i];
      if (tr.kind !== 'video' || tr.hidden) continue;
      for (const c of this.store.project.clips) {
        if (c.trackId !== tr.id) continue;
        if (t >= c.start && t < c.start + c.duration) {
          const prev = this.store.adjacentPrev(c);
          if (prev && c.transIn.type !== 'none' && c.transIn.duration > 0 && t < c.start + c.transIn.duration) out.push({ clip: prev, track: tr, extended: true, next: c });
          out.push({ clip: c, track: tr, extended: false });
          break;
        }
      }
    }
    return out;
  }

  /**
   * Visual effect of a clip's own transitions at time t. `p` runs 0 → 1 as the clip appears (in)
   * and 1 → 0 as it leaves (out); `dir` is +1 for in and -1 for out. When the clip blends out of an
   * adjacent predecessor, a few transitions behave differently (the predecessor does part of the work).
   */
  _transitionFx(clip: Clip, t: number): TransitionFx {
    const fx = blankFx();
    const tIn = clip.transIn, tOut = clip.transOut;
    if (tIn && tIn.type !== 'none' && tIn.duration > 0 && t < clip.start + tIn.duration) {
      applyTransition(fx, tIn.type, clamp((t - clip.start) / tIn.duration, 0, 1), 1, !!this.store.adjacentPrev(clip));
    }
    const end = clip.start + clip.duration;
    if (tOut && tOut.type !== 'none' && tOut.duration > 0 && t > end - tOut.duration) applyTransition(fx, tOut.type, clamp((end - t) / tOut.duration, 0, 1), -1, false);
    return fx;
  }

  /** What happens to the predecessor while `next` transitions in over it (it is pushed away, dips, zooms…). */
  _outgoingFx(next: Clip, t: number): TransitionFx {
    const fx = blankFx();
    const tr = next.transIn;
    if (!tr || tr.type === 'none' || !(tr.duration > 0)) return fx;
    const p = clamp((t - next.start) / tr.duration, 0, 1);
    switch (tr.type) {
      case 'fade-black': fx.overlay = { color: '#000000', alpha: clamp(p * 2, 0, 1) }; break;
      case 'fade-white': fx.overlay = { color: '#ffffff', alpha: clamp(p * 2, 0, 1) }; break;
      case 'push-left': case 'reveal-left': fx.dx -= p; break;
      case 'push-right': case 'reveal-right': fx.dx += p; break;
      case 'push-up': fx.dy -= p; break;
      case 'push-down': fx.dy += p; break;
      case 'cross-zoom': fx.scale *= 1 + 0.5 * p; fx.blur += p * 16; break;
      case 'flip': fx.scaleX *= Math.max(0, 1 - 2 * p); break;
      case 'pixelate': fx.pixel = Math.max(fx.pixel, p * 48); break;
      default: break;
    }
    return fx;
  }

  /** Apply transition geometry/clipping to the 2D context (must be inside save/restore). */
  _applyFx(g: CanvasRenderingContext2D, fx: TransitionFx, dest: Rect) {
    if (fx.wipe) {
      g.beginPath();
      const { from, p } = fx.wipe;
      const w = dest.w * p, h = dest.h * p;
      if (from === 'left') g.rect(dest.x, dest.y, w, dest.h);
      else if (from === 'right') g.rect(dest.x + dest.w - w, dest.y, w, dest.h);
      else if (from === 'top') g.rect(dest.x, dest.y, dest.w, h);
      else g.rect(dest.x, dest.y + dest.h - h, dest.w, h);
      g.clip();
    }
    if (fx.shape && fx.shape.p < 0.999) { g.beginPath(); shapePath(g, fx.shape.kind, fx.shape.p, dest); g.clip(); }
    if (fx.dx || fx.dy) g.translate(fx.dx * dest.w, fx.dy * dest.h);
    if (fx.scale !== 1 || fx.scaleX !== 1 || fx.rotate) {
      const cx = dest.x + dest.w / 2, cy = dest.y + dest.h / 2;
      g.translate(cx, cy);
      if (fx.rotate) g.rotate(fx.rotate);
      g.scale(fx.scale * fx.scaleX, fx.scale);
      g.translate(-cx, -cy);
    }
  }

  /** Colour adjustments and blur of a layer (and of its transition) as a canvas filter. */
  _setFilter(g: CanvasRenderingContext2D, c: Clip, fx: TransitionFx, dest: Rect) {
    if (!('filter' in g)) return;
    const f: string[] = [];
    if (c.brightness !== 100) f.push(`brightness(${c.brightness}%)`);
    if (c.contrast !== 100) f.push(`contrast(${c.contrast}%)`);
    if (c.saturation !== 100) f.push(`saturate(${c.saturation}%)`);
    if (c.hue) f.push(`hue-rotate(${c.hue}deg)`);
    if (c.sepia) f.push(`sepia(${c.sepia}%)`);
    if (c.grayscale) f.push(`grayscale(${c.grayscale}%)`);
    // the layer's blur is in tenths of a percent of the frame height, so it looks the same at any resolution
    const blur = (c.blur || 0) / 1000 * dest.h + (fx.blur > 0.5 ? fx.blur * (dest.w / 1920) : 0);
    if (blur > 0.3) f.push(`blur(${Math.round(blur * 10) / 10}px)`);
    g.filter = f.length ? f.join(' ') : 'none';
  }

  /** Blend mode of a layer. */
  _setBlend(g: CanvasRenderingContext2D, c: Clip) {
    g.globalCompositeOperation = !c.blendMode || c.blendMode === 'normal' ? 'source-over' : c.blendMode;
  }

  /** Rotate and mirror the context around a point (inside save/restore). */
  _orient(g: CanvasRenderingContext2D, cx: number, cy: number, rotation: number, flipH: boolean, flipV: boolean) {
    if (!rotation && !flipH && !flipV) return;
    g.translate(cx, cy);
    if (rotation) g.rotate((rotation * Math.PI) / 180);
    if (flipH || flipV) g.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    g.translate(-cx, -cy);
  }

  render(t: number) {
    const { width: W, height: H, background } = this.store.project;
    const canvas = this.canvas, g = this.ctx2d;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    g.fillStyle = background || '#000';
    g.fillRect(0, 0, W, H);
    const visual = this._visualClips(t);
    if (this.viewMode === 'grid' && visual.length > 1) {
      const n = visual.length;
      const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
      const cw = W / cols, ch = H / rows;
      // top track first in grid
      visual.slice().reverse().forEach(({ clip, track }, i) => {
        const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
        this._drawClip(clip, { x: x + 2, y: y + 2, w: cw - 4, h: ch - 4 }, true, t);
        g.fillStyle = 'rgba(0,0,0,.55)';
        g.fillRect(x + 8, y + 8, Math.min(cw - 16, 12 + track.name.length * 12), 26);
        g.fillStyle = '#fff'; g.font = `${Math.round(Math.min(cw, ch) * 0.05 + 8)}px sans-serif`; g.textBaseline = 'middle';
        g.fillText(track.name, x + 14, y + 21);
      });
    } else {
      for (const { clip, next } of visual) this._drawClip(clip, { x: 0, y: 0, w: W, h: H }, false, t, next);
    }
  }

  /** Where a media clip lands inside `dest` before any transition: fit, scale and position applied. */
  _mediaRect(clip: Clip, dest: Rect, forceContain: boolean): (Rect & { el: CanvasImageSource; nw: number; nh: number }) | null {
    const n = this.nodes.get(clip.id);
    const el = this.frames?.get(clip.id) ?? n?.el;
    if (!el) return null;
    let sw: number, sh: number;
    if (!(el instanceof HTMLElement) || el instanceof HTMLCanvasElement) { sw = el.width; sh = el.height; }
    else if (el instanceof HTMLVideoElement) { if (el.readyState < 2) return null; sw = el.videoWidth; sh = el.videoHeight; }
    else if (el instanceof HTMLImageElement) { if (!el.complete) return null; sw = el.naturalWidth; sh = el.naturalHeight; }
    else return null;
    if (!sw || !sh) return null;
    const fit = forceContain ? 'contain' : clip.fit;
    let dw: number, dh: number;
    if (fit === 'stretch') { dw = dest.w; dh = dest.h; }
    else {
      const r = fit === 'cover' ? Math.max(dest.w / sw, dest.h / sh) : Math.min(dest.w / sw, dest.h / sh);
      dw = sw * r; dh = sh * r;
    }
    // the channel grid is a monitoring view: show every channel full-size, ignoring its layout transform
    const scale = forceContain ? 1 : clip.scale, ox = forceContain ? 0 : clip.x, oy = forceContain ? 0 : clip.y;
    dw *= scale; dh *= scale;
    const cx = dest.x + dest.w / 2 + (ox / 100) * dest.w;
    const cy = dest.y + dest.h / 2 + (oy / 100) * dest.h;
    return { x: cx - dw / 2, y: cy - dh / 2, w: dw, h: dh, el: el as CanvasImageSource, nw: sw, nh: sh };
  }

  /**
   * The cropped part of a media layer: which part of the source is drawn and where. The crop does not
   * move or resize what is left – it cuts it out of the picture in place, as in After Effects – and
   * a mirrored layer is cut on the mirrored side.
   */
  _mediaGeom(clip: Clip, dest: Rect, forceContain: boolean): MediaGeom | null {
    const r = this._mediaRect(clip, dest, forceContain);
    if (!r) return null;
    const { nw, nh } = r;
    const k = cropOf(clip);
    const left = clip.flipH ? k.r : k.l, top = clip.flipV ? k.b : k.t;
    return {
      full: { x: r.x, y: r.y, w: r.w, h: r.h },
      crop: { x: r.x + r.w * left, y: r.y + r.h * top, w: r.w * k.w, h: r.h * k.h },
      sx: nw * k.l, sy: nh * k.t, sw: Math.max(1, nw * k.w), sh: Math.max(1, nh * k.h), el: r.el, nw, nh,
    };
  }

  /** Centre and radius of a magnifier's lens. */
  _lens(clip: Clip, dest: Rect, forceContain: boolean) {
    const scale = forceContain ? 1 : clip.scale, ox = forceContain ? 0 : clip.x, oy = forceContain ? 0 : clip.y;
    return { cx: dest.x + dest.w / 2 + (ox / 100) * dest.w, cy: dest.y + dest.h / 2 + (oy / 100) * dest.h, r: Math.max(2, dest.h * (clip.magSize / 100) * scale) };
  }

  /** The topmost visible layer under a point of the composition (project pixels), or null. */
  hitTest(px: number, py: number, t: number = this.currentTime): Clip | null {
    const visual = this._visualClips(t).filter((v) => !v.extended).reverse(); // top layer first
    for (const { clip } of visual) {
      const b = this.clipFrame(clip, t);
      if (!b) continue;
      // into the layer's own (unrotated) coordinates
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (-b.rotation * Math.PI) / 180;
      const lx = cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a), ly = cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a);
      if (lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h) return clip;
    }
    return null;
  }

  /** The rectangle a clip occupies in the composition (project pixels, before rotation), for on-canvas editing. */
  clipBounds(clip: Clip, t: number = this.currentTime): Rect | null {
    const f = this.clipFrame(clip, t);
    return f ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
  }

  /** Where a layer is at time t (animation applied): its rectangle, rotation and uncropped picture. */
  clipFrame(clip: Clip, t: number = this.currentTime): LayerFrame | null {
    const c = animatedAt(clip, t);
    const dest = { x: 0, y: 0, w: this.store.project.width, h: this.store.project.height };
    if (c.kind === 'text') {
      const L = this._textLayout(c, dest, false);
      return L ? { x: L.bx, y: L.by, w: L.bw, h: L.bh, rotation: c.rotation, full: null } : null;
    }
    if (c.kind === 'magnifier') {
      const L = this._lens(c, dest, false);
      return { x: L.cx - L.r, y: L.cy - L.r, w: L.r * 2, h: L.r * 2, rotation: c.rotation, full: null };
    }
    const geo = this._mediaGeom(c, dest, false);
    if (geo) return { ...geo.crop, rotation: c.rotation, full: geo.full };
    // not decoded yet: fall back to the media's own aspect ratio
    const m = c.mediaId ? this.store.media.get(c.mediaId) : null;
    if (!m || !m.width || !m.height) return null;
    const k = Math.min(dest.w / m.width, dest.h / m.height) * c.scale;
    const w = c.fit === 'stretch' ? dest.w * c.scale : m.width * k, h = c.fit === 'stretch' ? dest.h * c.scale : m.height * k;
    const full = { x: dest.w / 2 + (c.x / 100) * dest.w - w / 2, y: dest.h / 2 + (c.y / 100) * dest.h - h / 2, w, h };
    const q = cropOf(c);
    const left = c.flipH ? q.r : q.l, top = c.flipV ? q.b : q.t;
    return { x: full.x + w * left, y: full.y + h * top, w: w * q.w, h: h * q.h, rotation: c.rotation, full };
  }

  /**
   * Scale and position that make the cropped part fill the frame (as much as fits, centred) – the
   * "crop, then blow it up" step. Null when the layer's picture is not known yet.
   */
  fitCropPatch(clip: Clip): Pick<Clip, 'scale' | 'x' | 'y'> | null {
    const W = this.store.project.width, H = this.store.project.height;
    const at1 = this.clipFrame({ ...clip, keyframes: [], scale: 1, x: 0, y: 0, rotation: 0 }, clip.start);
    if (!at1 || !at1.full || at1.w < 1 || at1.h < 1) return null;
    const s = Math.min(W / at1.w, H / at1.h);
    // centre of the cropped part relative to the frame's centre, at scale 1
    const dx = at1.x + at1.w / 2 - W / 2, dy = at1.y + at1.h / 2 - H / 2;
    return { scale: Math.round(s * 1000) / 1000, x: Math.round((-dx * s / W) * 1000) / 10, y: Math.round((-dy * s / H) * 1000) / 10 };
  }

  _drawClip(source: Clip, dest: Rect, forceContain: boolean, t: number = this.currentTime, next?: Clip) {
    // a predecessor being blended away follows the incoming clip's transition, not its own
    const fx = next ? this._outgoingFx(next, t) : this._transitionFx(source, t);
    const trackOpacity = this.store.getTrack(source.trackId)?.opacity ?? 1;
    const clip = animatedAt(source, t);
    if (clip.kind === 'text') { this._drawText(clip, dest, forceContain, fx, trackOpacity, t - clip.start); return; }
    if (clip.kind === 'magnifier') { this._drawMagnifier(clip, dest, forceContain, fx, trackOpacity); return; }
    const geo = this._mediaGeom(clip, dest, forceContain);
    if (!geo) return;
    const r = geo.crop;
    if (r.w < 0.5 || r.h < 0.5) return;
    // a graded layer is drawn from its graded frame (which may be smaller than the source)
    let src = geo.el, sx = geo.sx, sy = geo.sy, sw = geo.sw, sh = geo.sh;
    if (gradeActive(clip.grade)) {
      if (this._grader === undefined) this._grader = Grader.create();
      const graded = this._grader?.apply(geo.el as TexImageSource, geo.nw, geo.nh, clip.grade) ?? null;
      if (graded) { const k = graded.width / geo.nw; src = graded; sx *= k; sy *= k; sw *= k; sh *= k; }
    }
    const g = this.ctx2d;
    if (clip.canvasFill !== 'none' && !forceContain) this._drawFill(clip, geo, src, sx, sy, sw, sh, dest, clamp(clip.opacity * trackOpacity * fx.alpha, 0, 1));
    if (pixelFxActive(clip)) {
      if (this._pixelFx === undefined) this._pixelFx = PixelFx.create();
      const W = src === geo.el ? geo.nw : (src as HTMLCanvasElement).width, H = src === geo.el ? geo.nh : (src as HTMLCanvasElement).height;
      const done = this._pixelFx?.apply(src as TexImageSource, W, H, { x: sx / W, y: sy / H, w: sw / W, h: sh / H }, clip, t - clip.start) ?? null;
      if (done) { const k = done.width / W; src = done; sx *= k; sy *= k; sw *= k; sh *= k; }
    }
    g.save();
    g.globalAlpha = clamp(clip.opacity * trackOpacity * fx.alpha, 0, 1);
    if (g.globalAlpha <= 0.001) { g.restore(); return; }
    this._setBlend(g, clip);
    // the channel grid is a monitoring view: no rotation there, like no layout transform
    const rotation = forceContain ? 0 : clip.rotation;
    const moves = fx.dx || fx.dy || fx.scale !== 1 || fx.scaleX !== 1 || fx.rotate || rotation;
    if (forceContain || clip.fit === 'cover' || clip.scale > 1 || moves) { g.beginPath(); g.rect(dest.x, dest.y, dest.w, dest.h); g.clip(); }
    this._applyFx(g, fx, dest);
    this._orient(g, r.x + r.w / 2, r.y + r.h / 2, rotation, clip.flipH, clip.flipV);
    this._setFilter(g, clip, fx, dest);
    try {
      if (fx.pixel > 1.5) {
        // pixelate: draw tiny, then blow up without smoothing
        const block = Math.max(2, fx.pixel * (dest.w / 1920));
        const pw = Math.max(1, Math.ceil(r.w / block)), ph = Math.max(1, Math.ceil(r.h / block));
        const pc = (this._pixCanvas ||= document.createElement('canvas'));
        if (pc.width !== pw || pc.height !== ph) { pc.width = pw; pc.height = ph; }
        const pg = pc.getContext('2d')!;
        pg.imageSmoothingEnabled = true;
        pg.drawImage(src, sx, sy, sw, sh, 0, 0, pw, ph);
        g.imageSmoothingEnabled = false;
        g.drawImage(pc, 0, 0, pw, ph, r.x, r.y, r.w, r.h);
        g.imageSmoothingEnabled = true;
      } else g.drawImage(src, sx, sy, sw, sh, r.x, r.y, r.w, r.h);
      if (fx.overlay && fx.overlay.alpha > 0) {
        g.filter = 'none';
        g.globalAlpha = clamp(clip.opacity * trackOpacity * fx.alpha * fx.overlay.alpha, 0, 1);
        g.fillStyle = fx.overlay.color;
        g.fillRect(r.x, r.y, r.w, r.h);
      }
    } catch { /* frame not ready */ }
    g.restore();
  }

  /** Fills the frame behind a picture that leaves it partly empty: a colour, or the picture itself, blown up and blurred. */
  _drawFill(clip: Clip, geo: MediaGeom, src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dest: Rect, alpha: number) {
    const g = this.ctx2d;
    g.save();
    g.globalAlpha = alpha;
    if (clip.canvasFill === 'color') { g.fillStyle = clip.canvasColor || '#000'; g.fillRect(dest.x, dest.y, dest.w, dest.h); g.restore(); return; }
    // drawn tiny and enlarged in two smooth steps: a strong blur that costs nothing and needs no filter support
    const c = (this._fillCanvas ||= document.createElement('canvas'));
    const w = 48, h = Math.max(8, Math.round((48 * dest.h) / dest.w));
    if (c.width !== w * 5 || c.height !== h) { c.width = w * 5; c.height = h; }
    const cg = c.getContext('2d')!;
    const k = Math.max(w / geo.crop.w, h / geo.crop.h), dw = geo.crop.w * k, dh = geo.crop.h * k;
    cg.imageSmoothingEnabled = true; cg.imageSmoothingQuality = 'high';
    try {
      cg.save(); cg.beginPath(); cg.rect(0, 0, w, h); cg.clip();
      cg.drawImage(src, sx, sy, sw, sh, (w - dw) / 2, (h - dh) / 2, dw, dh); cg.restore();
      cg.drawImage(c, 0, 0, w, h, w * 2, 0, w / 4, h / 4);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      if ('filter' in g) g.filter = `blur(${Math.round(dest.w / 60)}px) brightness(80%)`;
      const pad = dest.w / 24;
      g.beginPath(); g.rect(dest.x, dest.y, dest.w, dest.h); g.clip();
      g.drawImage(c, 0, 0, w, h, dest.x - pad, dest.y - pad, dest.w + pad * 2, dest.h + pad * 2);
    } catch { /* frame not ready */ }
    g.restore();
  }

  /**
   * A magnifying lens: what the layers below show under the lens, enlarged. It reads the composition
   * as drawn so far – layers are painted bottom to top – so it magnifies everything beneath it.
   */
  _drawMagnifier(clip: Clip, dest: Rect, forceContain: boolean, fx: TransitionFx, trackOpacity = 1) {
    const { cx, cy, r } = this._lens(clip, dest, forceContain);
    const dip = fx.overlay ? 1 - fx.overlay.alpha : 1;
    const alpha = clamp(clip.opacity * trackOpacity * fx.alpha * dip, 0, 1);
    if (alpha <= 0.001) return;
    const size = Math.min(4096, Math.ceil(r * 2));
    if (size < 2) return;
    const zoom = Math.max(1, clip.magZoom || 1), half = r / zoom;
    const mc = (this._magCanvas ||= document.createElement('canvas'));
    if (mc.width !== size || mc.height !== size) { mc.width = size; mc.height = size; }
    const mg = mc.getContext('2d')!;
    mg.fillStyle = this.store.project.background || '#000';
    mg.fillRect(0, 0, size, size);
    try { mg.drawImage(this.canvas, cx - half, cy - half, half * 2, half * 2, 0, 0, size, size); } catch { /* nothing drawn yet */ }
    const g = this.ctx2d;
    g.save();
    g.globalAlpha = alpha;
    this._setBlend(g, clip);
    g.beginPath(); g.rect(dest.x, dest.y, dest.w, dest.h); g.clip();
    this._applyFx(g, fx, dest);
    this._orient(g, cx, cy, forceContain ? 0 : clip.rotation, false, false);
    const lens = lensPath(clip.magShape, cx, cy, r);
    if (clip.magShadow) {
      g.save();
      g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = r * 0.18; g.shadowOffsetY = r * 0.06;
      g.fillStyle = '#000'; g.fill(lens);
      g.restore();
    }
    g.save();
    g.clip(lens);
    this._setFilter(g, clip, fx, dest);
    g.drawImage(mc, cx - r, cy - r, r * 2, r * 2);
    g.restore();
    if (clip.magBorderWidth > 0) {
      g.lineWidth = Math.max(1, dest.h * clip.magBorderWidth / 100);
      g.strokeStyle = clip.magBorderColor || '#fff';
      g.stroke(lens);
    }
    g.restore();
  }

  /** Word-wrap text to a maximum pixel width using the current context font. */
  _wrapText(g: CanvasRenderingContext2D, text: string, maxWidth: number) {
    const lines: string[] = [];
    for (const para of String(text).split(/\r?\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); continue; }
      let line = words[0];
      for (let i = 1; i < words.length; i++) {
        const test = line + ' ' + words[i];
        if (g.measureText(test).width <= maxWidth) line = test; else { lines.push(line); line = words[i]; }
      }
      lines.push(line);
    }
    return lines;
  }

  _textFont(clip: Clip, fontPx: number) {
    return `${clip.italic ? 'italic ' : ''}${clip.bold ? 'bold ' : ''}${fontPx}px "${clip.fontFamily || 'Arial'}", sans-serif`;
  }
  _setTextStyle(g: CanvasRenderingContext2D, clip: Clip, fontPx: number) {
    g.font = this._textFont(clip, fontPx);
    g.textBaseline = 'middle';
    const ls = (clip.letterSpacing || 0) / 100 * fontPx;
    if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${ls}px`;
  }

  /** Line breaks and geometry of a text layer; `bx/by/bw/bh` is the block including its padding. */
  _textLayout(clip: Clip, dest: Rect, forceContain: boolean): TextLayout | null {
    const text = clip.text || '';
    if (!text.trim()) return null;
    const g = this.ctx2d;
    const scale = forceContain ? 1 : clip.scale, ox = forceContain ? 0 : clip.x, oy = forceContain ? 0 : clip.y;
    const fontPx = Math.max(4, dest.h * (clip.fontSize / 100) * scale);
    g.save();
    this._setTextStyle(g, clip, fontPx);
    const lines = this._wrapText(g, text, dest.w * 0.9);
    const blockW = Math.max(...lines.map((l) => g.measureText(l).width), 1);
    g.restore();
    const lh = fontPx * (clip.lineHeight || 1.2);
    const blockH = lines.length * lh;
    const cx = dest.x + dest.w / 2 + (ox / 100) * dest.w;
    const cy = dest.y + dest.h / 2 + (oy / 100) * dest.h;
    const left = cx - blockW / 2;
    const pad = fontPx * 0.35, vpad = clip.bgEnabled ? pad * 0.6 : fontPx * 0.08;
    return { lines, fontPx, lh, blockW, blockH, cx, cy, left, pad, bx: left - pad, by: cy - blockH / 2 - vpad, bw: blockW + pad * 2, bh: blockH + vpad * 2 };
  }

  /** Background box, outline and fill of a text block, in absolute coordinates of `g`. */
  _paintText(g: CanvasRenderingContext2D, clip: Clip, L: TextLayout, withShadow: boolean, glyph: TextFrame['glyph'] = null) {
    if (clip.bgEnabled) {
      g.fillStyle = hexToRgba(clip.bgColor || '#000000', clip.bgOpacity ?? 0.6);
      g.fillRect(L.left - L.pad, L.cy - L.blockH / 2 - L.pad * 0.6, L.blockW + L.pad * 2, L.blockH + L.pad * 1.2);
    }
    if (withShadow && clip.shadow) {
      g.shadowColor = hexToRgba(clip.shadowColor || '#000000', clip.shadowOpacity ?? 0.6);
      g.shadowBlur = L.fontPx * (clip.shadowBlur ?? 15) / 100;
      g.shadowOffsetX = L.fontPx * (clip.shadowX ?? 4) / 100;
      g.shadowOffsetY = L.fontPx * (clip.shadowY ?? 4) / 100;
    }
    const align: CanvasTextAlign = clip.align || 'center';
    if (glyph) { this._paintGlyphs(g, clip, L, align, glyph); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0; return; }
    g.textAlign = align;
    const ax = align === 'left' ? L.left : align === 'right' ? L.left + L.blockW : L.cx;
    L.lines.forEach((line, i) => {
      const y = L.cy - L.blockH / 2 + L.lh * (i + 0.5);
      if (clip.outlineWidth > 0) {
        g.lineJoin = 'round'; g.lineWidth = L.fontPx * (clip.outlineWidth / 100) * 2; g.strokeStyle = clip.outlineColor || '#000';
        g.strokeText(line, ax, y);
      }
      g.fillStyle = clip.color || '#fff';
      g.fillText(line, ax, y);
    });
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0; g.shadowOffsetY = 0;
  }

  /** The text letter by letter, for animations that move or colour letters on their own. */
  _paintGlyphs(g: CanvasRenderingContext2D, clip: Clip, L: TextLayout, align: CanvasTextAlign, glyph: NonNullable<TextFrame['glyph']>) {
    const lines = L.lines.map(graphemes);
    const n = lines.reduce((s, l) => s + l.length, 0);
    const words = Math.max(1, L.lines.reduce((s, l) => s + (l.match(/\S+/g)?.length ?? 0), 0));
    const base = g.globalAlpha;
    let i = 0, word = -1;
    g.textAlign = 'left';
    lines.forEach((line, row) => {
      const width = g.measureText(L.lines[row]).width;
      const x0 = align === 'left' ? L.left : align === 'right' ? L.left + L.blockW - width : L.cx - width / 2;
      const y = L.cy - L.blockH / 2 + L.lh * (row + 0.5);
      let before = '', gap = true;
      for (const ch of line) {
        const blank = /^\s+$/.test(ch);
        if (!blank && gap) word++;
        gap = blank;
        const f: GlyphFx = glyph({ i, n, word: Math.max(0, word), words });
        i++;
        // measured as part of the line, so kerning puts it where plain text would
        const x = x0 + g.measureText(before).width;
        before += ch;
        if (blank || f.alpha <= 0.001) continue;
        const w = g.measureText(ch).width;
        g.save();
        g.globalAlpha = base * f.alpha;
        g.translate(x + w / 2, y + f.dy * L.fontPx);
        if (f.scale !== 1) g.scale(f.scale, f.scale);
        if (clip.outlineWidth > 0) { g.lineJoin = 'round'; g.lineWidth = L.fontPx * (clip.outlineWidth / 100) * 2; g.strokeStyle = clip.outlineColor || '#000'; g.strokeText(ch, -w / 2, 0); }
        g.fillStyle = f.color ?? (clip.color || '#fff');
        g.fillText(ch, -w / 2, 0);
        g.restore();
      }
    });
  }

  /** Render a text layer clip with optional background box, outline, shadow, reflection and transitions. */
  _drawText(clip: Clip, dest: Rect, forceContain: boolean, fx: TransitionFx, trackOpacity = 1, local = 0) {
    const L = this._textLayout(clip, dest, forceContain);
    if (!L) return;
    const g = this.ctx2d;
    const dip = fx.overlay ? 1 - fx.overlay.alpha : 1;
    const anim = textFrame(clip, local);
    const alpha = clamp(clip.opacity * trackOpacity * fx.alpha * dip * (anim?.alpha ?? 1), 0, 1);
    if (alpha <= 0.001) return;
    g.save();
    g.globalAlpha = alpha;
    this._setBlend(g, clip);
    g.beginPath(); g.rect(dest.x, dest.y, dest.w, dest.h); g.clip();
    this._applyFx(g, fx, dest);
    if (anim) {
      g.translate(L.cx + anim.dx * L.fontPx, L.cy + anim.dy * L.fontPx);
      if (anim.rotate) g.rotate(anim.rotate);
      if (anim.scale !== 1) g.scale(anim.scale, anim.scale);
      g.translate(-L.cx, -L.cy);
      if (anim.blur > 0.01) fx = { ...fx, blur: fx.blur + (anim.blur * L.fontPx) / (dest.w / 1920) };
    }
    this._orient(g, L.bx + L.bw / 2, L.by + L.bh / 2, forceContain ? 0 : clip.rotation, clip.flipH, clip.flipV);
    this._setFilter(g, clip, fx, dest);
    if (clip.reflection && (clip.reflectionOpacity ?? 0) > 0) this._paintReflection(g, clip, L);
    this._setTextStyle(g, clip, L.fontPx);
    this._paintText(g, clip, L, true, anim?.glyph ?? null);
    g.restore();
  }

  /** A mirrored copy of the block below it, fading out with distance – the classic "wet floor" look. */
  _paintReflection(g: CanvasRenderingContext2D, clip: Clip, L: TextLayout) {
    const bw = Math.ceil(L.bw), bh = Math.ceil(L.bh);
    if (bw < 1 || bh < 1 || bw > 16384 || bh > 16384) return;
    const off = (this._reflCanvas ||= document.createElement('canvas'));
    if (off.width !== bw || off.height !== bh) { off.width = bw; off.height = bh; }
    const o = off.getContext('2d')!;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'source-over';
    o.globalAlpha = 1;
    o.clearRect(0, 0, bw, bh);
    o.setTransform(1, 0, 0, 1, -L.bx, -L.by);
    this._setTextStyle(o, clip, L.fontPx);
    this._paintText(o, clip, L, false);
    // the fade: strongest at the text's own bottom edge (which becomes the top of the mirror image)
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'destination-in';
    const len = clamp((clip.reflectionLength ?? 60) / 100, 0.05, 1);
    const grad = o.createLinearGradient(0, bh, 0, bh * (1 - len));
    grad.addColorStop(0, `rgba(0,0,0,${clamp(clip.reflectionOpacity ?? 0.4, 0, 1)})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    o.fillStyle = grad;
    o.fillRect(0, 0, bw, bh);
    o.globalCompositeOperation = 'source-over';
    const gap = L.blockH * (clip.reflectionGap ?? 0) / 100;
    g.save();
    g.translate(L.bx, L.by + L.bh + gap);
    g.scale(1, -1);
    g.drawImage(off, 0, -L.bh, L.bw, L.bh);
    g.restore();
  }

  /** Stop everything and release media/audio resources. The player can be revived with attach(). */
  destroy() {
    if (this.playing) this.pause();
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._unsub.forEach((u) => u());
    this._unsub = [];
    this._attached = false;
    for (const id of [...this.nodes.keys()]) this._disposeNode(id);
    for (const g of this.trackGains.values()) { try { g.disconnect(); } catch { /* ignore */ } }
    this.trackGains.clear();
    if (this.audio) { try { void this.audio.close(); } catch { /* ignore */ } this.audio = null; }
  }
}

/** Crop of a layer as fractions: cut on each side and what is left (never less than 2%). */
function cropOf(c: Clip) {
  let l = clamp((c.cropL || 0) / 100, 0, 0.98), r = clamp((c.cropR || 0) / 100, 0, 0.98);
  let t = clamp((c.cropT || 0) / 100, 0, 0.98), b = clamp((c.cropB || 0) / 100, 0, 0.98);
  if (l + r > 0.98) { const k = 0.98 / (l + r); l *= k; r *= k; }
  if (t + b > 0.98) { const k = 0.98 / (t + b); t *= k; b *= k; }
  return { l, t, r, b, w: 1 - l - r, h: 1 - t - b };
}

/** Outline of a magnifier lens. */
function lensPath(shape: Clip['magShape'], cx: number, cy: number, r: number): Path2D {
  const p = new Path2D();
  if (shape === 'rect') p.rect(cx - r, cy - r, r * 2, r * 2);
  else if (shape === 'rounded') p.roundRect(cx - r, cy - r, r * 2, r * 2, r * 0.25);
  else p.arc(cx, cy, r, 0, Math.PI * 2);
  return p;
}
