// ===================== Fast export =====================
// Draws the film frame by frame and encodes it as fast as the device can, instead of recording it while
// it plays: a strong device needs a fraction of the running time, a weak one takes longer but drops no
// frame. Pictures are drawn by the player itself, so they are the ones of the preview; the sound is
// mixed ahead in pieces with the same levels and effects. Whatever this browser cannot do this way is
// reported as Unavailable, and the exporter records in real time instead.
import { AudioBufferSink, AudioBufferSource, CanvasSink, CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, WebMOutputFormat, canEncodeAudio, canEncodeVideo, type AudioCodec, type Input, type StreamTargetChunk, type VideoCodec } from 'mediabunny';
import { buildAudioFx } from './audiofx';
import { breathe, openFile, type Picture } from './mediafile';
import { pixelFxActive } from './pixelfx';
import type { Player } from './player';
import { sourceAt } from './speed';
import { audioFxActive, type Store } from './state';
import { resample, stretch } from './stretch';
import type { Clip, ExportOptions, ExportProgress, MediaItem, Track } from './types';

export class Unavailable extends Error {}

const RATE = 48000;
/** Seconds of sound mixed at a time; pieces overlap by SEAM and are faded into each other. */
const PIECE = 20, SEAM = 0.02;
/** How far ahead of a piece the mix starts when a clip echoes, so the tail is there when the piece begins. */
const RUN_UP = 6;
/** Without the browser's own decoder the whole sound track has to fit in memory. */
const WHOLE_MAX = 300 * 1024 * 1024;

type Sound = { rate: number; data: Float32Array[] };
type Reader = (from: number, to: number) => Promise<Sound | null>;

/** Opens the media of a project once, for as long as the export lasts. */
class Sources {
  private inputs = new Map<string, Input>();
  private readers = new Map<string, Promise<Reader | null>>();
  private input(m: MediaItem) { let i = this.inputs.get(m.id); if (!i) this.inputs.set(m.id, i = openFile(m.file)); return i; }
  close() { for (const i of this.inputs.values()) i.dispose(); }

  async picture(m: MediaItem) {
    const track = await this.input(m).getPrimaryVideoTrack().catch(() => null);
    if (!track || !(await track.canDecode())) throw new Unavailable(`pictures of ${m.name}`);
    return { track, first: await track.getFirstTimestamp() };
  }

  sound(m: MediaItem) { let r = this.readers.get(m.id); if (!r) this.readers.set(m.id, r = this.reader(m)); return r; }
  private async reader(m: MediaItem): Promise<Reader | null> {
    const input = this.input(m);
    const readable = await input.canRead().catch(() => false);
    const track = readable ? await input.getPrimaryAudioTrack() : null;
    if (readable && !track) return null; // a silent film
    if (track && await track.canDecode()) {
      const sink = new AudioBufferSink(track);
      return async (from, to) => {
        let out: Sound | null = null;
        for await (const { buffer: b, timestamp } of sink.buffers(Math.max(0, from), to)) {
          out ??= { rate: b.sampleRate, data: Array.from({ length: b.numberOfChannels }, () => new Float32Array(Math.ceil((to - from) * b.sampleRate) + 1)) };
          const at = Math.round((timestamp - from) * b.sampleRate);
          out.data.forEach((d, c) => { const s = b.getChannelData(Math.min(c, b.numberOfChannels - 1)).subarray(Math.max(0, -at)); if (at < d.length) d.set(s.subarray(0, d.length - Math.max(0, at)), Math.max(0, at)); });
        }
        return out;
      };
    }
    if (m.size > WHOLE_MAX) throw new Unavailable(`sound of ${m.name}`);
    const whole = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await m.file.arrayBuffer()).catch(() => { throw new Unavailable(`sound of ${m.name}`); });
    return async (from, to) => {
      const a = Math.round(from * RATE), n = Math.ceil((to - from) * RATE) + 1;
      return { rate: RATE, data: Array.from({ length: whole.numberOfChannels }, (_, c) => { const d = new Float32Array(n), s = whole.getChannelData(c).subarray(Math.max(0, a), Math.max(0, a + n)); d.set(s, Math.max(0, -a)); return d; }) };
    };
  }
}

interface Voice { clip: Clip; track: Track; media: MediaItem; ext?: { until: number }; prev?: Clip; until: number }

/** Everything that can be heard, with the transitions it takes part in. */
function voicesOf(player: Player, store: Store): Voice[] {
  const { ext, fadeIn } = player._transitionInfo(), solo = player._soloActive();
  return store.project.clips.flatMap((clip) => {
    const media = clip.mediaId ? store.media.get(clip.mediaId) : undefined, track = store.getTrack(clip.trackId);
    if (!media || !track || media.kind === 'image' || clip.muted || track.muted || (solo && !track.solo) || !(track.volume > 0) || !(clip.volume > 0)) return [];
    const e = ext.get(clip.id);
    return [{ clip, track, media, ext: e, prev: fadeIn.get(clip.id), until: e?.until ?? clip.start + clip.duration }];
  });
}

/** The mix from `a` to `b` seconds. */
async function mix(player: Player, sources: Sources, voices: Voice[], a: number, b: number): Promise<AudioBuffer> {
  const heard = (from: number) => voices.filter((v) => v.clip.start < b && v.until > from);
  const from = heard(a - RUN_UP).some((v) => audioFxActive(v.clip.audioFx)) ? Math.max(0, a - RUN_UP) : a;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((b - from) * RATE)), RATE);
  const solo = player._soloActive();
  for (const { clip, track, media, ext, prev, until } of heard(from)) {
    const read = await sources.sound(media);
    if (!read) continue;
    const t0 = Math.max(from, clip.start), t1 = Math.min(b, until), length = t1 - t0;
    if (length < 0.001) continue;
    const plain = clip.speedCurve === 'none' && Math.abs(clip.speed - 1) < 0.005;
    const s0 = sourceAt(clip, t0 - clip.start), s1 = sourceAt(clip, t1 - clip.start), pad = plain ? 0 : 0.1;
    const got = await read(s0 - pad, s1 + pad);
    if (!got) continue;
    let data = got.data;
    if (!plain) {
      const n = Math.ceil(length * got.rate), at = (i: number) => (sourceAt(clip, t0 - clip.start + i / got.rate) - s0 + pad) * got.rate;
      data = clip.keepPitch ? stretch(data, n, at, got.rate) : data.map((d) => resample(d, n, at));
      await breathe();
    }
    const buffer = new AudioBuffer({ length: data[0].length, numberOfChannels: data.length, sampleRate: got.rate });
    data.forEach((d, c) => buffer.copyToChannel(d as Float32Array<ArrayBuffer>, c));
    const node = new AudioBufferSourceNode(ctx, { buffer }), gain = ctx.createGain();
    // the level follows the same rule as in the preview, looked up every hundredth of a second
    const curve = Float32Array.from({ length: Math.max(2, Math.ceil(length * 100) + 1) }, (_, i) => player._levelAt(clip, track, Math.min(t0 + (i / Math.max(1, Math.ceil(length * 100))) * length, t1 - 1e-6), solo, ext, prev) * track.volume);
    gain.gain.setValueCurveAtTime(curve, t0 - from, length);
    if (audioFxActive(clip.audioFx)) { const fx = buildAudioFx(ctx, clip.audioFx); node.connect(fx.input); fx.output.connect(gain); } else node.connect(gain);
    gain.connect(ctx.destination);
    node.start(t0 - from, 0, length);
    // an effect's tail stops with its clip, as in the preview
    if (t1 < b) gain.gain.setValueAtTime(0, t1 - from + 0.001);
  }
  const all = await ctx.startRendering(), skip = Math.round((a - from) * RATE);
  if (!skip) return all;
  const out = new AudioBuffer({ length: all.length - skip, numberOfChannels: 2, sampleRate: RATE });
  for (let c = 0; c < 2; c++) out.copyToChannel(all.getChannelData(c).subarray(skip), c);
  return out;
}

/** The pictures of one clip, for the frames [from, to) it is on screen. */
class Reel {
  private it?: AsyncGenerator<{ canvas: Picture } | null, void, unknown>;
  constructor(readonly clip: Clip, readonly from: number, readonly to: number, private sink: CanvasSink, private times: () => Generator<number>) {}
  async next() { this.it ??= this.sink.canvasesAtTimestamps(this.times()); return (await this.it.next()).value?.canvas ?? null; }
  close() { void this.it?.return(); }
}

/** A 4K picture shown whole in a 1080p film is decoded to the size it is seen at, which saves most of the work. */
function sizeFor(c: Clip, m: MediaItem, film: { width: number; height: number }): { width?: number } {
  if (!m.width || !m.height || c.keyframes.length || c.scale > 1 || c.cropL || c.cropR || c.cropT || c.cropB || pixelFxActive(c)) return {};
  const k = Math.max(film.width / m.width, film.height / m.height);
  return k < 0.9 ? { width: Math.round((m.width * k) / 2) * 2 } : {};
}

/** Keeps the file as pieces the browser may put on disk; what is written over an earlier place is patched in at the end. */
class Pieces {
  parts: Blob[] = []; size = 0; patches: { at: number; data: Blob; size: number }[] = [];
  readonly stream = new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => {
    const over = Math.max(0, Math.min(data.length, this.size - position));
    if (over) this.patches.push({ at: position, data: new Blob([data.slice(0, over)]), size: over });
    if (over < data.length) {
      const gap = position + over - this.size;
      if (gap > 0) this.parts.push(new Blob([new Uint8Array(gap)]));
      this.parts.push(new Blob([data.slice(over)])); this.size = position + data.length;
    }
  } });
  blob(type: string) {
    let b = new Blob(this.parts, { type });
    for (const p of this.patches) b = new Blob([b.slice(0, p.at), p.data, b.slice(p.at + p.size)], { type });
    return b;
  }
}

function codecs({ format }: ExportOptions): { video: VideoCodec | null; audio: AudioCodec; webm: boolean } {
  const webm = format.mime.includes('webm');
  if (webm && /h264/.test(format.mime)) throw new Unavailable('H.264 in WebM');
  return { webm, audio: webm ? 'opus' : 'aac', video: !format.video ? null : !webm ? 'avc' : /vp8/.test(format.mime) ? 'vp8' : 'vp9' };
}

export async function renderFast(player: Player, store: Store, opts: ExportOptions, onProgress: (p: ExportProgress) => void, cancelled: () => boolean): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined' || typeof OfflineAudioContext === 'undefined') throw new Unavailable('WebCodecs');
  const { webm, video, audio } = codecs(opts), p = store.project, duration = store.projectDuration(), { fps } = opts;
  const total = Math.max(1, Math.round(duration * fps));
  const picture = new Quality({ bitrate: opts.videoBitrate || 6e6 }), sound = new Quality({ bitrate: opts.audioBitrate || 192000 });
  if (video && !(await canEncodeVideo(video, { width: p.width, height: p.height, frameRate: fps, quality: picture }))) throw new Unavailable(video);
  if (!(await canEncodeAudio(audio, { numberOfChannels: 2, sampleRate: RATE, quality: sound }))) {
    if (audio !== 'aac') throw new Unavailable(audio);
    (await import('@mediabunny/aac-encoder')).registerAacEncoder(); // Safari before 26, desktop Linux
  }
  const sources = new Sources(), pieces = new Pieces();
  const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(pieces.stream, { chunked: true, chunkSize: 4 * 1024 * 1024 }) });
  const reels: Reel[] = [], frames = new Map<string, Picture>();
  try {
    const voices = voicesOf(player, store);
    for (const v of voices) await sources.sound(v.media);
    if (video) {
      const { ext } = player._transitionInfo();
      for (const clip of p.clips) {
        const m = clip.mediaId ? store.media.get(clip.mediaId) : undefined, track = store.getTrack(clip.trackId);
        if (m?.kind !== 'video' || track?.kind !== 'video' || track.hidden) continue;
        const { track: pictures, first } = await sources.picture(m);
        const from = Math.max(0, Math.ceil(clip.start * fps - 1e-6)), to = Math.min(total, Math.ceil((ext.get(clip.id)?.until ?? clip.start + clip.duration) * fps - 1e-6));
        // a hair's grace, or rounding would show some frames twice and skip others
        const times = function* () { for (let i = from; i < to; i++) yield Math.max(first, sourceAt(clip, i / fps - clip.start) + 0.001); };
        reels.push(new Reel(clip, from, to, new CanvasSink(pictures, { poolSize: 1, alpha: true, ...sizeFor(clip, m, p) }), times));
      }
      for (const n of player.nodes.values()) if (n.el instanceof HTMLImageElement && !n.el.complete) await n.el.decode().catch(() => {});
    }
    const screen = video ? new CanvasSource(player.canvas, { codec: video, quality: picture }) : null;
    const speaker = new AudioBufferSource({ codec: audio, quality: sound });
    if (screen) output.addVideoTrack(screen, { frameRate: fps });
    output.addAudioTrack(speaker);
    await output.start();
    player.frames = frames as Player['frames'];
    let tail: AudioBuffer | null = null, since = performance.now();
    for (let a = 0; a < duration; a += PIECE) {
      const b = Math.min(duration, a + PIECE), more = b < duration;
      const piece = await mix(player, sources, voices, a, more ? b + SEAM : b);
      const seam = Math.round(SEAM * RATE), n = Math.max(1, piece.length - (more ? seam : 0));
      const out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE });
      const next: AudioBuffer | null = more ? new AudioBuffer({ length: seam, numberOfChannels: 2, sampleRate: RATE }) : null;
      for (let c = 0; c < 2; c++) {
        const d = piece.getChannelData(c);
        if (tail) { const old = tail.getChannelData(c); for (let i = 0; i < Math.min(seam, n); i++) d[i] = old[i] + (d[i] - old[i]) * (i / seam); }
        out.copyToChannel(d.subarray(0, n), c);
        next?.copyToChannel(d.subarray(n), c);
      }
      tail = next;
      await speaker.add(out);
      if (cancelled()) throw new Error('cancelled');
      const last = more ? Math.round(b * fps) : total;
      if (screen) for (let i = Math.round(a * fps); i < last; i++) {
        for (const r of reels) {
          if (i < r.from) continue;
          if (i >= r.to) { if (frames.delete(r.clip.id)) r.close(); continue; }
          const c = await r.next();
          if (c) frames.set(r.clip.id, c);
        }
        player.render(Math.min(i / fps, duration - 1e-6));
        await screen.add(i / fps, 1 / fps);
        if (performance.now() - since > 40) { since = performance.now(); onProgress({ time: i / fps, duration, progress: i / total }); await breathe(); if (cancelled()) throw new Error('cancelled'); }
      } else { onProgress({ time: b, duration, progress: b / duration }); await breathe(); }
    }
    onProgress({ time: duration, duration, progress: 1 });
    await output.finalize();
    return pieces.blob(opts.format.mime.split(';')[0]);
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    player.frames = null;
    for (const r of reels) r.close();
    sources.close();
  }
}
