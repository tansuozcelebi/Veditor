// ===================== Text animation, text styles and stickers =====================
// Text layers can come in, go out and move while they are on screen. An animation either moves the
// whole block or each letter; both are plain functions of the clip's time, so a scrub, the preview
// and the export agree.
import type { Clip, TextAnimIn, TextAnimLoop, TextAnimOut } from './types';

export const TEXT_ANIM_IN: TextAnimIn[] = ['none', 'typewriter', 'words', 'fadeUp', 'pop', 'bounce', 'slide', 'blur', 'drop'];
export const TEXT_ANIM_OUT: TextAnimOut[] = ['none', 'typewriter', 'fadeDown', 'shrink', 'slide', 'blur', 'fall'];
export const TEXT_ANIM_LOOP: TextAnimLoop[] = ['none', 'pulse', 'wave', 'shake', 'swing', 'blink', 'rainbow', 'karaoke'];

/** Where a letter sits in the text: its index and its word's, with the totals. */
export interface GlyphPos { i: number; n: number; word: number; words: number }
export interface GlyphFx { alpha: number; dy: number; scale: number; color?: string }
/** dx / dy and blur are in font sizes. */
export interface TextFrame { alpha: number; dx: number; dy: number; scale: number; rotate: number; blur: number; glyph: ((g: GlyphPos) => GlyphFx) | null }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const out3 = (p: number) => 1 - (1 - p) ** 3;
const back = (p: number) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
const bounce = (p: number) => { const n = 7.5625, d = 2.75; if (p < 1 / d) return n * p * p; if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75; if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375; return n * (p -= 2.625 / d) * p + 0.984375; };

/** The text's animation `t` seconds into the clip, or null when it stands still. */
export function textFrame(c: Clip, t: number): TextFrame | null {
  if (c.animIn === 'none' && c.animOut === 'none' && c.animLoop === 'none') return null;
  const f: TextFrame = { alpha: 1, dx: 0, dy: 0, scale: 1, rotate: 0, blur: 0, glyph: null };
  const glyphs: ((g: GlyphPos, o: GlyphFx) => void)[] = [];
  const inDur = Math.min(c.animInDur, c.duration), outDur = Math.min(c.animOutDur, c.duration);

  const p = inDur > 0 ? clamp01(t / inDur) : 1;
  if (c.animIn !== 'none' && p < 1) {
    switch (c.animIn) {
      case 'typewriter': glyphs.push((g, o) => { if (g.i >= Math.ceil(p * g.n)) o.alpha = 0; }); break;
      case 'words': glyphs.push((g, o) => { const q = clamp01(p * g.words * 1.0 - g.word * (1 - 1 / (g.words + 1)) ); o.alpha *= q; o.dy += (1 - out3(q)) * 0.4; }); break;
      case 'fadeUp': f.alpha *= p; f.dy += (1 - out3(p)) * 1.2; break;
      case 'pop': f.alpha *= clamp01(p * 3); f.scale *= Math.max(0.01, back(p)); break;
      case 'bounce': f.alpha *= clamp01(p * 4); f.dy -= (1 - bounce(p)) * 3; break;
      case 'slide': f.alpha *= clamp01(p * 2); f.dx -= (1 - out3(p)) * 6; break;
      case 'blur': f.alpha *= p; f.blur += (1 - p) * 0.5; break;
      case 'drop': glyphs.push((g, o) => { const q = clamp01(p * 2 - g.i / Math.max(1, g.n)); o.alpha *= clamp01(q * 2); o.dy -= (1 - bounce(q)) * 1.5; }); break;
    }
  }
  const q = outDur > 0 ? clamp01((c.duration - t) / outDur) : 1; // 1 → 0 as it leaves
  if (c.animOut !== 'none' && q < 1) {
    switch (c.animOut) {
      case 'typewriter': glyphs.push((g, o) => { if (g.i >= Math.ceil(q * g.n)) o.alpha = 0; }); break;
      case 'fadeDown': f.alpha *= q; f.dy += (1 - q) ** 2 * 1.2; break;
      case 'shrink': f.alpha *= clamp01(q * 2); f.scale *= Math.max(0.01, q); break;
      case 'slide': f.alpha *= clamp01(q * 2); f.dx += (1 - q) ** 2 * 6; break;
      case 'blur': f.alpha *= q; f.blur += (1 - q) * 0.5; break;
      case 'fall': glyphs.push((g, o) => { const r = clamp01((1 - q) * 2 - g.i / Math.max(1, g.n)); o.alpha *= 1 - r; o.dy += r * r * 2; }); break;
    }
  }
  switch (c.animLoop) {
    case 'pulse': f.scale *= 1 + 0.06 * Math.sin(t * Math.PI * 2); break;
    case 'swing': f.rotate += 0.07 * Math.sin(t * 3); break;
    case 'shake': f.dx += 0.05 * Math.sin(t * 61); f.dy += 0.05 * Math.sin(t * 73 + 1); break;
    case 'blink': f.alpha *= Math.floor(t * 2.5) % 2 ? 0.15 : 1; break;
    case 'wave': glyphs.push((g, o) => { o.dy += 0.18 * Math.sin(t * 5 - g.i * 0.55); }); break;
    case 'rainbow': glyphs.push((g, o) => { o.color = `hsl(${Math.round((t * 120 + g.i * 22) % 360)} 95% 62%)`; }); break;
    // the word being said lights up: words share the clip's time evenly unless their times are known
    case 'karaoke': glyphs.push((g, o) => {
      const said = c.wordTimes.length === g.words ? c.wordTimes.reduce((n, w, i) => (w <= t ? i : n), 0) : Math.min(g.words - 1, Math.floor((t / c.duration) * g.words));
      if (g.word === said) { o.color = c.highlightColor; o.scale *= 1.08; } }); break;
    default: break;
  }
  if (glyphs.length) f.glyph = (g) => { const o: GlyphFx = { alpha: 1, dy: 0, scale: 1 }; for (const fn of glyphs) fn(g, o); return o; };
  return f;
}

let segmenter: Intl.Segmenter | null | undefined;
/** Letters as people see them: an emoji or an accented letter stays in one piece. */
export function graphemes(s: string): string[] {
  if (segmenter === undefined) segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  return segmenter ? [...segmenter.segment(s)].map((x) => x.segment) : Array.from(s);
}

const plain: Partial<Clip> = { bold: true, italic: false, bgEnabled: false, bgOpacity: 0.6, outlineWidth: 0, outlineColor: '#000000', shadow: false, reflection: false, letterSpacing: 0, color: '#ffffff', animIn: 'none', animOut: 'none', animLoop: 'none', shadowOpacity: 0.6, shadowBlur: 15, shadowX: 4, shadowY: 4, shadowColor: '#000000' };
/** One-click looks: font, colours and animation together. */
export const TEXT_STYLES: { key: string; css: { color: string; background?: string; textShadow?: string }; style: Partial<Clip> }[] = [
  { key: 'social', css: { color: '#fff', textShadow: '0 0 3px #000, 0 0 3px #000' }, style: { ...plain, fontFamily: 'Montserrat', outlineWidth: 8, animIn: 'pop', animInDur: 0.4 } },
  { key: 'karaoke', css: { color: '#facc15', textShadow: '0 0 3px #000, 0 0 3px #000' }, style: { ...plain, fontFamily: 'Montserrat', outlineWidth: 8, animLoop: 'karaoke', highlightColor: '#facc15' } },
  { key: 'neon', css: { color: '#f0abfc', textShadow: '0 0 6px #d946ef' }, style: { ...plain, fontFamily: 'Pacifico', bold: false, color: '#f5d0fe', shadow: true, shadowColor: '#d946ef', shadowOpacity: 1, shadowBlur: 60, shadowX: 0, shadowY: 0, animLoop: 'pulse' } },
  { key: 'label', css: { color: '#111', background: '#facc15' }, style: { ...plain, fontFamily: 'Poppins', color: '#111111', bgEnabled: true, bgColor: '#facc15', bgOpacity: 1, animIn: 'slide', animInDur: 0.5 } },
  { key: 'typewriter', css: { color: '#86efac', background: '#111' }, style: { ...plain, fontFamily: 'Source Code Pro', color: '#86efac', bgEnabled: true, bgColor: '#111111', bgOpacity: 0.85, animIn: 'typewriter', animInDur: 1.8, align: 'left' } },
  { key: 'comic', css: { color: '#fde047', textShadow: '2px 2px 0 #dc2626' }, style: { ...plain, fontFamily: 'Bangers', bold: false, color: '#fde047', outlineWidth: 6, outlineColor: '#7f1d1d', shadow: true, shadowColor: '#dc2626', shadowOpacity: 1, shadowBlur: 0, shadowX: 7, shadowY: 7, animIn: 'bounce', animInDur: 0.9 } },
  { key: 'cinema', css: { color: '#e7e5e4' }, style: { ...plain, fontFamily: 'Cinzel', bold: false, color: '#f5f5f4', letterSpacing: 20, animIn: 'blur', animInDur: 1.5, animOut: 'blur', animOutDur: 1 } },
  { key: 'rainbow', css: { color: '#38bdf8', textShadow: '0 0 3px #000' }, style: { ...plain, fontFamily: 'Righteous', bold: false, outlineWidth: 5, animLoop: 'rainbow', animIn: 'drop', animInDur: 1 } },
];

export const STICKERS: { key: string; items: string[] }[] = [
  { key: 'faces', items: ['😂', '😍', '🥳', '😎', '😱', '🤔', '😭', '😡', '🤯', '😴', '🤩', '🙄'] },
  { key: 'hands', items: ['👍', '👎', '👏', '🙏', '👇', '👉', '👈', '👆', '💪', '✌️', '🤝', '👋'] },
  { key: 'marks', items: ['❤️', '🔥', '⭐', '✨', '💯', '✅', '❌', '❗', '❓', '💥', '🎉', '⚡'] },
  { key: 'things', items: ['🎬', '🎵', '📍', '🔔', '📢', '💰', '🛒', '🏆', '🚀', '⏰', '📸', '🎁'] },
];
