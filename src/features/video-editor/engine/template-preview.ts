// Draws templates before the user has put anything in them: the real renderer on a small canvas, with
// a handful of painted scenes in place of pictures. One instance serves the posters and the live preview.
import { Player } from './player';
import { ensureFonts } from './fonts';
import { Store } from './state';
import { buildTemplate, type Template } from './templates';
import type { MediaItem } from './types';

const SCENES: [sky: string, low: string, ground: string, sun: string][] = [
  ['#1e3a8a', '#f97316', '#1f2937', '#fde68a'], ['#0e7490', '#a7f3d0', '#14532d', '#fef9c3'], ['#7c2d12', '#fbbf24', '#451a03', '#fff7ed'],
  ['#4c1d95', '#f472b6', '#1e1b4b', '#fce7f3'], ['#0f172a', '#38bdf8', '#020617', '#e0f2fe'], ['#365314', '#bef264', '#1a2e05', '#f7fee7'],
];
const item = (id: string, url: string, image: HTMLImageElement, w: number, h: number): MediaItem => ({ id, name: id, kind: 'image', file: new File([], id), url, size: 0, type: 'image/jpeg', duration: 5, width: w, height: h, thumbnails: [], peaks: null, poster: null, analyzing: false, image });
const picture = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });

function scene(n: number): string {
  const [sky, low, ground, sun] = SCENES[n], c = document.createElement('canvas');
  c.width = 480; c.height = 480;
  const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 340);
  grad.addColorStop(0, sky); grad.addColorStop(1, low);
  g.fillStyle = grad; g.fillRect(0, 0, 480, 480);
  g.fillStyle = sun; g.globalAlpha = 0.9; g.beginPath(); g.arc(110 + n * 52, 190 - (n % 3) * 36, 38, 0, 7); g.fill();
  for (const [k, y, h] of [[1, 330, 90], [2, 390, 60]]) {
    g.globalAlpha = 0.55 * k; g.fillStyle = ground; g.beginPath(); g.moveTo(0, 480);
    for (let x = 0; x <= 480; x += 24) g.lineTo(x, y - Math.abs(Math.sin(x * 0.011 * k + n * 1.7)) * h);
    g.lineTo(480, 480); g.fill();
  }
  return c.toDataURL('image/jpeg', 0.8);
}

export class TemplatePreview {
  readonly canvas = document.createElement('canvas');
  private store = new Store();
  private player = new Player(this.store, this.canvas, document.createElement('div'));
  private scenes: Promise<MediaItem[]>;
  private posters = new Map<string, string>();
  constructor() {
    this.scenes = Promise.all(SCENES.map(async (_, i) => { const url = scene(i); return item(`scene${i}`, url, await picture(url), 480, 480); }));
  }
  /** Loads a template with scenes, or the user's own pictures where there are any; `side` = its longer side in pixels. */
  async show(tpl: Template, texts: string[], own: (MediaItem | null)[] = [], side = 480): Promise<number> {
    const scenes = await this.scenes;
    const fills = await Promise.all(tpl.shots.map(async (_, i) => {
      const m = own[i];
      if (m) { // a video is shown by its still: a preview needs no second decoder
        const url = m.kind === 'image' ? m.url : m.poster ?? m.thumbnails[0]?.url;
        if (url) try { const img = await picture(url); return item(`own-${m.id}`, url, img, img.naturalWidth, img.naturalHeight); } catch { /* fall back to a scene */ }
      }
      return scenes[(i + tpl.id.length) % scenes.length];
    }));
    this.store.media = new Map(fills.map((f) => [f.id, f]));
    const p = buildTemplate(tpl, fills.map((f) => ({ mediaId: f.id, from: 0 })), this.store.media, texts, tpl.id);
    const k = side / Math.max(p.width, p.height);
    p.width = Math.round((p.width * k) / 2) * 2; p.height = Math.round((p.height * k) / 2) * 2;
    // a slow or missing font must not hold the picture back for long
    await Promise.race([ensureFonts(p.clips.filter((c) => c.kind === 'text').map((c) => c.fontFamily)), new Promise((r) => setTimeout(r, 1500))]);
    this.store.project = p;
    this.player._syncNodes();
    return this.store.projectDuration();
  }
  render(t: number) { this.player.render(t); }
  /** A still for the gallery, taken once the first text has settled. */
  async poster(tpl: Template, lang: 0 | 1): Promise<string> {
    const key = `${tpl.id}${lang}`, hit = this.posters.get(key);
    if (hit) return hit;
    await this.show(tpl, tpl.texts.map((x) => x.text[lang]), [], 320);
    const first = tpl.texts[0], end = tpl.shots.slice(0, (first?.to ?? 0) + 1).reduce((s, x) => s + x.seconds, 0);
    this.render(end * 0.6);
    const url = this.canvas.toDataURL('image/jpeg', 0.75);
    this.posters.set(key, url);
    return url;
  }
}
let shared: TemplatePreview | null = null;
export const templatePreview = () => (shared ??= new TemplatePreview());
