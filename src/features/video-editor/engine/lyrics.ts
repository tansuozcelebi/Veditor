// ===================== Song lyrics =====================
// Lyrics come as plain text, or with times: LRC (a time per line, in the enhanced form per word), SRT
// or WebVTT. Text without times gets them from the recogniser – the words it hears are lined up with
// the words that are written, so what it mishears costs a time but never changes the lyrics – or from
// the user, who taps along with the song.
import { localAt, sourceAt } from './speed';
import { parseCaptions } from './captions';
import type { CaptionLine, Word } from './autocaptions';
import type { Clip } from './types';

export interface Lyrics { lines: string[]; /** Set when the text carries times, in song seconds. */ timed: CaptionLine[] | null }

const round = (n: number) => Math.round(n * 1000) / 1000;
const split = (s: string) => s.split(/\s+/).filter(Boolean);
/** Seconds a sung word takes when nothing better is known. */
const WORD = 0.45;

const LRC = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, LRC_WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const seconds = (m: RegExpMatchArray) => Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0);

function parseLrc(text: string): CaptionLine[] | null {
  const shift = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text)?.[1] ?? 0) / 1000; // positive = earlier
  const rows: { start: number; text: string; wordTimes: number[] }[] = [];
  for (const raw of text.split('\n')) {
    const times = [...raw.matchAll(LRC)].map(seconds);
    if (!times.length) continue;
    const body = raw.replace(LRC, '');
    const marks = [...body.matchAll(LRC_WORD)];
    const plain = split(body.replace(LRC_WORD, ' ')).join(' ');
    // <00:12.30>word: each mark times the first word after it
    let wordTimes: number[] = [];
    if (marks.length) {
      const known = split(body.slice(0, marks[0].index)).map((): number => times[0]);
      marks.forEach((m, i) => split(body.slice(m.index + m[0].length, marks[i + 1]?.index)).forEach((_w, k) => known.push(seconds(m) + k * 0.2)));
      wordTimes = known.map((s) => round(Math.max(0, s - times[0])));
    }
    for (const start of times) rows.push({ start: Math.max(0, start - shift), text: plain, wordTimes });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a.start - b.start);
  // a row without text says where the line before it ends
  return rows.flatMap((r, i) => (r.text ? [{ ...r, end: lineEnd(r, rows[i + 1]?.start) }] : []));
}

/** A line stays until the next one, but not through a long instrumental. */
function lineEnd(l: { start: number; text: string; wordTimes?: number[] }, next = Infinity): number {
  const sung = (l.wordTimes?.at(-1) ?? 0) + Math.max(4, split(l.text).length * WORD * 1.5);
  return Math.max(l.start + 0.2, Math.min(next, l.start + sung));
}

export function parseLyrics(src: string): Lyrics {
  const text = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = text.includes('-->') ? parseCaptions(text).map((c) => ({ ...c, wordTimes: [] })) : null;
  const timed = cues?.length ? cues : parseLrc(text);
  if (timed?.length) return { lines: timed.map((l) => l.text), timed };
  // “[Nakarat]”, “[ar: …]” and the like are about the song, not sung
  return { lines: text.split('\n').map((l) => split(l).join(' ')).filter((l) => l && !/^\[.*\]$/.test(l)), timed: null };
}

/** Lines whose starts were tapped; there may be fewer taps than lines. */
export function tappedLines(lines: string[], taps: number[]): CaptionLine[] {
  return taps.slice(0, lines.length).map((start, i) => ({ start, end: lineEnd({ start, text: lines[i] }, taps[i + 1]), text: lines[i], wordTimes: [] }));
}

/** Song seconds → timeline seconds, for the parts of the song that are on the timeline. */
export function placeLines(lines: CaptionLine[], clips: Clip[]): CaptionLine[] {
  return clips.flatMap((c) => {
    const to = sourceAt(c, c.duration);
    return lines.filter((l) => l.start >= c.offset - 0.05 && l.start < to - 0.05).map((l) => {
      const at = (s: number) => Math.min(c.duration, Math.max(0, localAt(c, s))), start = at(l.start);
      return { ...l, start: c.start + start, end: c.start + Math.max(start + 0.1, at(l.end)), wordTimes: l.wordTimes.map((w) => round(at(l.start + w) - start)) };
    });
  }).sort((a, b) => a.start - b.start);
}

/** Letters only, without case or accents: what is heard and what is written differ in both. */
const bare = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/[^\p{L}\p{N}]/gu, '');

/** 1 = the same word, 0 = nothing in common (edit distance over the longer length). */
function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const long = Math.max(a.length, b.length);
  if (!a.length || !b.length || Math.abs(a.length - b.length) > long / 2) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return 1 - prev[b.length] / long;
}

/**
 * Gives written lines the times at which their words were heard. The two are lined up in order as a
 * whole, and words that were not recognised are placed between their neighbours. `matched` is the share
 * of written words that were heard.
 */
export function alignLyrics(lines: string[], heard: Word[]): { lines: CaptionLine[]; matched: number } {
  const written = lines.flatMap((l, line) => split(l).map((text) => ({ text, line, key: bare(text) })));
  const said = heard.flatMap((h) => { const key = bare(h.text); return key ? [{ ...h, key }] : []; });
  const n = written.length, m = said.length;
  if (!n || !m) return { lines: [], matched: 0 };
  // the best way to line both up: a pair scores by likeness, a word left alone costs a little
  const GAP = -0.15, W = m + 1, score = new Float32Array((n + 1) * W), from = new Uint8Array((n + 1) * W);
  for (let i = 1; i <= n; i++) { score[i * W] = i * GAP; from[i * W] = 1; }
  for (let j = 1; j <= m; j++) { score[j] = j * GAP; from[j] = 2; }
  const seen = new Map<string, number>();
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const a = written[i - 1].key, b = said[j - 1].key, id = `${a} ${b}`;
    let like = seen.get(id);
    if (like === undefined) { like = likeness(a, b); seen.set(id, like); }
    const pair = like >= 0.55 ? score[(i - 1) * W + j - 1] + like * Math.min(1, 0.4 + a.length * 0.15) : -Infinity; // a short word proves little
    const up = score[(i - 1) * W + j] + GAP, left = score[i * W + j - 1] + GAP, best = Math.max(pair, up, left);
    score[i * W + j] = best; from[i * W + j] = best === pair ? 0 : best === up ? 1 : 2;
  }
  const at: ({ start: number; end: number } | null)[] = written.map(() => null);
  let hits = 0;
  for (let i = n, j = m; i > 0 && j > 0;) {
    const f = from[i * W + j];
    if (f === 0) { at[i - 1] = said[j - 1]; hits++; i--; j--; } else if (f === 1) i--; else j--;
  }
  if (!hits) return { lines: [], matched: 0 };

  // words that were not heard: those of a line that was partly heard stay close to it, whole lines spread over what is left
  for (let i = 0; i < n; i++) {
    if (at[i]) continue;
    let q = i; while (q < n && !at[q]) q++;
    const before = i > 0 ? at[i - 1] : null, after = q < n ? at[q] : null, count = q - i;
    let lo = before ? before.end : Math.max(0, after!.start - count * WORD), hi = after ? after.start : lo + count * WORD;
    let a = i, b = q;
    if (hi - lo > count * WORD * 1.5) {
      if (before) while (a < b && written[a].line === written[i - 1].line) { at[a] = { start: lo, end: lo + WORD }; lo += WORD; a++; }
      if (after) while (b > a && written[b - 1].line === written[q].line) { b--; hi -= WORD; at[b] = { start: hi, end: hi + WORD }; }
    }
    const step = Math.max(0, hi - lo) / Math.max(1, b - a);
    for (let k = a; k < b; k++) at[k] = { start: lo + (k - a) * step, end: lo + (k - a + 1) * step };
    i = q - 1;
  }
  const out: CaptionLine[] = [];
  let k = 0, last = 0;
  for (const text of lines) {
    const words = at.slice(k, k + split(text).length) as { start: number; end: number }[];
    k += words.length;
    if (!words.length) continue;
    const start = Math.max(last, words[0].start);
    out.push({ text, start, end: Math.max(words.at(-1)!.end, words.at(-1)!.start + 0.3, start + 0.3), wordTimes: words.map((w) => round(Math.max(0, w.start - start))) });
    last = start + 0.05;
  }
  out.forEach((l, i) => { l.end = Math.max(l.start + 0.05, Math.min(l.end + 0.4, out[i + 1]?.start ?? Infinity)); });
  return { lines: out, matched: hits / n };
}
