// ===================== Automatic captions =====================
// Sound → words with times → caption lines. The sound of each clip is brought to 16 kHz mono, cut at
// quiet moments into pieces the recogniser takes, and the words that come back are placed on the
// timeline through the clip's own speed, then gathered into short readable lines.
import { runFFmpeg } from './transcode';
import { localAt, sourceLength } from './speed';
import type { Clip, MediaItem } from './types';
import type { WhisperReply, WhisperRequest, WhisperSegment } from './whisper.worker';

export const RATE = 16000;
export type CaptionModel = 'tiny' | 'base' | 'small';
/** Download size in MB, largest is the most accurate. */
export const CAPTION_MODELS: Record<CaptionModel, number> = { tiny: 41, base: 77, small: 249 };
export const CAPTION_LANGUAGES: [code: string, name: string][] = [
  ['tr', 'Türkçe'], ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'], ['pt', 'Português'], ['nl', 'Nederlands'],
  ['ru', 'Русский'], ['uk', 'Українська'], ['ar', 'العربية'], ['fa', 'فارسی'], ['az', 'Azərbaycanca'], ['el', 'Ελληνικά'], ['bg', 'Български'], ['ro', 'Română'], ['pl', 'Polski'], ['hi', 'हिन्दी'], ['ja', '日本語'], ['ko', '한국어'], ['zh', '中文'],
];

export interface Word { text: string; start: number; end: number }
export interface CaptionLine { start: number; end: number; text: string; /** Each word's start, seconds from the line's. */ wordTimes: number[] }
export interface CaptionProgress { stage: 'audio' | 'download' | 'listening'; ratio: number }
interface Options { model: CaptionModel; language: string; onProgress?: (p: CaptionProgress) => void; signal?: AbortSignal }

/** Decoding needs the whole file in memory; above this ffmpeg reads just the stretch that is needed. */
const DECODE_MAX = 150 * 1024 * 1024;

/** The sound between two source times as 16 kHz mono, or null when there is none. */
export async function speechSamples(m: MediaItem, from: number, length: number, signal?: AbortSignal): Promise<Float32Array | null> {
  const cut = async (bytes: ArrayBuffer, at: number) => {
    const buf = await new OfflineAudioContext(1, RATE, RATE).decodeAudioData(bytes);
    const a = Math.round(at * RATE), n = Math.max(0, Math.min(buf.length - a, Math.round(length * RATE)));
    if (!n) return null;
    const out = new Float32Array(n);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < n; i++) out[i] += d[a + i] / buf.numberOfChannels; }
    return out;
  };
  if (m.size <= DECODE_MAX) { try { return await cut(await m.file.arrayBuffer(), from); } catch { /* ffmpeg may still read it */ } }
  try {
    const wav = await runFFmpeg(m.file, ['-vn', '-ss', from.toFixed(3), '-t', length.toFixed(3), '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le'], 'speech.wav', { type: 'audio/wav', signal });
    return await cut(await wav.arrayBuffer(), 0);
  } catch (e) { if (signal?.aborted) throw e; return null; }
}

/** Cuts a recording into stretches of at most `max` seconds, each at the quietest moment near its end. */
export function splitAtPauses(d: Float32Array, max = 28): [from: number, to: number][] {
  const out: [number, number][] = [], step = Math.round(RATE * 0.05), cap = max * RATE;
  let a = 0;
  while (d.length - a > cap) {
    let best = a + cap, low = Infinity;
    for (let i = a + Math.round(cap * 0.6); i + step <= a + cap; i += step) {
      let e = 0;
      for (let j = i; j < i + step; j++) e += d[j] * d[j];
      if (e <= low) { low = e; best = i + (step >> 1); }
    }
    out.push([a, best]); a = best;
  }
  if (d.length - a > RATE * 0.2) out.push([a, d.length]);
  return out;
}
const silent = (d: Float32Array) => { let peak = 0; for (let i = 0; i < d.length; i += 4) peak = Math.max(peak, Math.abs(d[i])); return peak < 0.008; };

/** What Whisper writes for music and noise rather than speech: “(Müzik)”, “[BLANK_AUDIO]”, “♪”. */
const NOISE = /^\s*(?:[([].*[)\]]|[♪♫*.\s-]*)\s*$/;

const UNSPACED = new Set(['ja', 'zh']);

/** One recogniser at a time; kept loaded, since loading takes longer than most clips. */
class Recogniser {
  private worker: Worker | null = null;
  private model = '';
  private wait: { resolve: (r: WhisperReply) => void; reject: (e: Error) => void; onDownload?: (p: number) => void } | null = null;

  private ask(msg: WhisperRequest | WhisperSegment, signal?: AbortSignal, onDownload?: (p: number) => void): Promise<WhisperReply> {
    return new Promise((resolve, reject) => {
      const stop = () => { this.dispose(); reject(new DOMException('cancelled', 'AbortError')); };
      if (signal?.aborted) { stop(); return; }
      signal?.addEventListener('abort', stop, { once: true });
      const done = () => { signal?.removeEventListener('abort', stop); this.wait = null; };
      this.wait = { onDownload, resolve: (r) => { done(); resolve(r); }, reject: (e) => { done(); reject(e); } };
      this.worker!.postMessage(msg, msg.type === 'segment' ? [msg.samples.buffer] : []);
    });
  }
  async load(model: CaptionModel, signal?: AbortSignal, onDownload?: (p: number) => void) {
    if (this.worker && this.model === model) return;
    this.dispose();
    this.worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<WhisperReply>) => {
      if (data.type === 'download') this.wait?.onDownload?.(data.total ? data.loaded / data.total : 0);
      else if (data.type === 'error') this.wait?.reject(new Error(data.message));
      else this.wait?.resolve(data);
    };
    this.worker.onerror = (e) => { const w = this.wait; this.dispose(); w?.reject(new Error(e.message || 'the speech worker stopped')); };
    try {
      await this.ask({ type: 'load', model: `onnx-community/whisper-${model}_timestamped`, ort: new URL(`${import.meta.env.BASE_URL}ort/`, location.href).href }, signal, onDownload);
      this.model = model;
    } catch (e) { this.dispose(); throw e; }
  }
  async words(samples: Float32Array, language: string, signal?: AbortSignal): Promise<Word[]> {
    const r = await this.ask({ type: 'segment', id: 0, samples, language }, signal);
    return r.type === 'words' ? r.words : [];
  }
  dispose() { this.worker?.terminate(); this.worker = null; this.model = ''; }
}
/** Replaceable, so tests can caption without the real model. */
export const recogniser: { current: Pick<Recogniser, 'load' | 'words'> } = { current: new Recogniser() };

/** Listens to clips and returns their words in timeline seconds, in order. */
export async function transcribeClips(clips: Clip[], media: Map<string, MediaItem>, o: Options): Promise<Word[]> {
  const jobs = clips.map((c) => ({ c, m: c.mediaId ? media.get(c.mediaId) : undefined })).filter((j): j is { c: Clip; m: MediaItem } => !!j.m && j.m.kind !== 'image');
  const parts: { c: Clip; at: number; d: Float32Array }[] = [];
  for (const [i, { c, m }] of jobs.entries()) {
    o.onProgress?.({ stage: 'audio', ratio: i / jobs.length });
    const d = await speechSamples(m, c.offset, sourceLength(c), o.signal);
    if (d) for (const [a, b] of splitAtPauses(d)) { const s = d.slice(a, b); if (!silent(s)) parts.push({ c, at: c.offset + a / RATE, d: s }); }
  }
  if (!parts.length) return [];
  o.onProgress?.({ stage: 'download', ratio: 0 });
  await recogniser.current.load(o.model, o.signal, (ratio) => o.onProgress?.({ stage: 'download', ratio }));
  const out: (Word & { part?: object })[] = [];
  for (const [i, p] of parts.entries()) {
    o.onProgress?.({ stage: 'listening', ratio: i / parts.length });
    const length = p.d.length / RATE;
    const place = (s: number) => p.c.start + Math.min(p.c.duration, Math.max(0, localAt(p.c, p.at + Math.min(s, length))));
    for (const w of await recogniser.current.words(p.d, o.language, o.signal)) {
      if (NOISE.test(w.text) || w.start >= length) continue;
      // a piece without a space before it carries on the word before (editor|ümüzü), where words have spaces at all
      const last = out[out.length - 1];
      if (last && last.part === p && !/^\s/.test(w.text) && !UNSPACED.has(o.language)) { last.text += w.text; last.end = place(Math.max(w.end, w.start)); continue; }
      // the first word after a silence is often said to start with the silence; nobody takes that long over a word
      if (w.end - w.start > 1.5) w.start = w.end - 0.7;
      const fair = 0.35 + 0.1 * w.text.trim().length;
      if (last?.part !== p && w.end - w.start > 2 * fair) w.start = w.end - fair;
      out.push({ text: w.text, start: place(w.start), end: place(Math.max(w.end, w.start)), part: p });
    }
  }
  o.onProgress?.({ stage: 'listening', ratio: 1 });
  return out.map(({ text, start, end }) => ({ text, start, end })).sort((a, b) => a.start - b.start);
}

/**
 * Words into lines: a new one after a pause, at the end of a sentence, or when the line is full.
 * Lines never overlap, and a line stays a moment after its last word when there is room.
 */
export function wordsToLines(words: Word[], maxChars = 32, maxSeconds = 4): CaptionLine[] {
  const lines: CaptionLine[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const start = cur[0].start;
    // languages written without spaces come as pieces that belong together
    const text = cur.map((w) => w.text).join('').replace(/\s+/g, ' ').trim();
    lines.push({ start, end: Math.max(cur[cur.length - 1].end, start + 0.3), text, wordTimes: cur.map((w) => Math.round((w.start - start) * 1000) / 1000) });
    cur = [];
  };
  for (const w of words) {
    const last = cur[cur.length - 1];
    if (last && (w.start - last.end > 0.7 || w.end - cur[0].start > maxSeconds || /[.!?…。！？]["»”']?$/.test(last.text.trim())
      || cur.reduce((n, x) => n + x.text.length, 0) + w.text.length > maxChars)) flush();
    cur.push(w);
  }
  flush();
  for (let i = lines.length - 1; i >= 0; i--) if (NOISE.test(lines[i].text)) lines.splice(i, 1); // “(Konuşma sesi)” spread over words
  lines.forEach((l, i) => { const next = lines[i + 1]?.start ?? Infinity; l.end = Math.min(l.end + 0.4, Math.max(next, l.start + 0.1)); });
  return lines;
}
