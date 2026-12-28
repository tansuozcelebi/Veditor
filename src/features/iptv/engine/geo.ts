// ===================== Countries on the globe =====================
// assets/countries.json holds, per ISO code, a centre `c` [lat, lng], a radius `r` in degrees and –
// for all but the smallest – outlines `p` as flat [lng, lat, …] rings (Natural Earth 1:110m).
import data from '../assets/countries.json';
import type { Channel } from './catalog';

interface Country { c: number[]; r: number; p?: number[][] }
const COUNTRIES = data as Record<string, Country>;

// iptv-org writes the United Kingdom as UK; the outlines, like ISO, as GB
const iso = (code: string) => (code === 'UK' ? 'GB' : code);
export const appCode = (code: string) => (code === 'GB' ? 'UK' : code);

export const countryInfo = (code: string): { lat: number; lng: number; radius: number } | null => {
  const c = COUNTRIES[iso(code)];
  return c ? { lat: c.c[0], lng: c.c[1], radius: c.r } : null;
};
export const countryName = (code: string, lang: string) => { try { return new Intl.DisplayNames([lang], { type: 'region' }).of(iso(code)) ?? code; } catch { return code; } };
export const outlines = (code?: string): number[][] => (code ? COUNTRIES[iso(code)]?.p ?? [] : Object.values(COUNTRIES).flatMap((c) => c.p ?? []));

function inRing(ring: number[], lng: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const yi = ring[i + 1], yj = ring[j + 1];
    if (yi > lat !== yj > lat && lng < ((ring[j] - ring[i]) * (lat - yi)) / (yj - yi) + ring[i]) inside = !inside;
  }
  return inside;
}

/** The country at a place on the globe; the small ones without an outline count within their radius. */
export function countryAt(lat: number, lng: number): string | null {
  for (const [code, c] of Object.entries(COUNTRIES)) if (c.p?.some((r) => inRing(r, lng, lat))) return appCode(code);
  let best: string | null = null, near = Infinity;
  for (const [code, c] of Object.entries(COUNTRIES)) {
    if (c.p) continue;
    const d = Math.hypot(lat - c.c[0], (lng - c.c[1]) * Math.cos((lat * Math.PI) / 180));
    if (d < Math.max(0.8, c.r * 1.4) && d < near) { near = d; best = code; }
  }
  return best && appCode(best);
}

const halton = (i: number, base: number) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };

interface Area { ring: number[]; x0: number; y0: number; w: number; h: number; share: number; n: number }
const areas = new Map<string, Area[]>();
/** The parts of a country worth spreading channels over: its mainland and any part of comparable size. */
function areasOf(code: string): Area[] {
  const hit = areas.get(code);
  if (hit) return hit;
  let list = (COUNTRIES[code]?.p ?? []).map((ring) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, a = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]); y0 = Math.min(y0, ring[i + 1]); y1 = Math.max(y1, ring[i + 1]);
      a += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
    }
    return { ring, x0, y0, w: x1 - x0, h: y1 - y0, share: Math.abs(a / 2) * Math.cos((((y0 + y1) / 2) * Math.PI) / 180), n: 0 };
  });
  const largest = Math.max(0, ...list.map((a) => a.share));
  list = list.filter((a) => a.share > largest * 0.12);
  const sum = list.reduce((s, a) => s + a.share, 0);
  for (const a of list) a.share /= sum;
  areas.set(code, list);
  return list;
}

const places = new Map<string, [number, number]>();
const placed = new Map<string, number>();
/**
 * Where a channel sits: a radio station that states its position is put there; everything else is
 * spread evenly over its country, since no list says where in it a channel is. Null without a country.
 */
export function placeOf(ch: Channel): [lat: number, lng: number] | null {
  const known = places.get(ch.key);
  if (known) return known;
  if (!ch.country) return null;
  const code = iso(ch.country), c = COUNTRIES[code];
  if (!c) return null;
  const k = (placed.get(code) ?? 0) + 1;
  placed.set(code, k);
  let at: [number, number] | null = null;
  if (ch.lat !== undefined && ch.lng !== undefined) at = [ch.lat + (halton(k, 2) - 0.5) * 0.3, ch.lng + (halton(k, 3) - 0.5) * 0.3]; // stations of one city share its coordinates
  else {
    const list = areasOf(code);
    if (list.length) {
      let u = halton(k, 5), area = list[0];
      for (const a of list) { area = a; if ((u -= a.share) <= 0) break; }
      for (let tries = 0; tries < 60 && !at; tries++) {
        area.n++;
        const lng = area.x0 + halton(area.n, 2) * area.w, lat = area.y0 + halton(area.n, 3) * area.h;
        if (inRing(area.ring, lng, lat)) at = [lat, lng];
      }
    }
    if (!at) { // a disc for the small ones, wide enough that its channels can be told apart
      const r = Math.max(0.35, c.r * 0.7) * Math.sqrt(halton(k, 2)), a = k * 2.39996;
      at = [c.c[0] + r * Math.sin(a), c.c[1] + (r * Math.cos(a)) / Math.max(0.2, Math.cos((c.c[0] * Math.PI) / 180))];
    }
  }
  places.set(ch.key, at);
  return at;
}
