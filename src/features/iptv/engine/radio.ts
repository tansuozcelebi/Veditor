// ===================== Radio stations =====================
// radio-browser.info, a community directory of some seventy thousand stations. The most listened-to
// are loaded with the page; choosing a country brings in the rest of that country's. Only https
// streams that answered the directory's last check are asked for: a secure page can play no others.
import type { Channel } from './catalog';
import { appCode } from './geo';
import { idbGet, idbSet } from './idb';

const TTL = 24 * 60 * 60 * 1000;
const TOP = 3000;
const MIRRORS = ['https://de1.api.radio-browser.info', 'https://fi1.api.radio-browser.info'];

interface Station { stationuuid: string; name: string; url: string; url_resolved: string; favicon: string; tags: string; countrycode: string; language: string; codec: string; bitrate: number; geo_lat: number | null; geo_long: number | null }

const flagOf = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : undefined);
const NSFW = /\b(xxx|porn\w*|erotic\w*|sex)\b/i;

function toChannel(s: Station): Channel | null {
  const url = s.url_resolved || s.url, name = s.name?.trim();
  if (!name || !/^https:/i.test(url)) return null;
  const cc = s.countrycode?.toUpperCase() ?? '', code = appCode(cc) || undefined;
  const tags = (s.tags || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 4);
  const languageNames = (s.language || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));
  const geo = Number.isFinite(s.geo_lat) && Number.isFinite(s.geo_long) && s.geo_lat !== null && Math.abs(s.geo_lat) <= 85 && Math.abs(s.geo_long!) <= 180 && (s.geo_lat || s.geo_long);
  return {
    kind: 'radio', key: `radio|${s.stationuuid}`, tvgId: '', name, sortName: name.replace(/^[^\p{L}\p{N}(]+/u, '').replace(/_+$/, '') || name, url, logo: /^https:/i.test(s.favicon) ? s.favicon : '',
    group: 'Radio', quality: s.bitrate ? `${s.bitrate} kbps` : undefined, country: code, flag: flagOf(cc),
    categories: ['radio'], categoryNames: ['Radio'], languages: languageNames.map((l) => l.toLowerCase()), languageNames,
    nsfw: NSFW.test(`${name} ${s.tags}`), ...(geo ? { lat: s.geo_lat!, lng: s.geo_long! } : {}),
    search: [name, 'radio radyo', cc, ...tags, ...languageNames].join(' ').toLowerCase(),
  };
}

/** The most popular stations, or with `country` every station of that country. */
export async function loadRadio(base: string, country?: string, signal?: AbortSignal): Promise<Channel[]> {
  const cc = country === 'UK' ? 'GB' : country, key = `radio.v3.${base}.${cc ?? 'top'}`;
  const hit = await idbGet<{ at: number; list: Channel[] }>(key);
  if (hit && Date.now() - hit.at < TTL) return hit.list;
  const query = `/json/stations/search?hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=${cc ? 10000 : TOP}${cc ? `&countrycode=${cc}` : ''}`;
  let error: unknown;
  for (const host of MIRRORS.includes(base) ? MIRRORS : [base]) {
    try {
      const res = await fetch(host + query, { signal });
      if (!res.ok) throw new Error(String(res.status));
      const list = ((await res.json()) as Station[]).map(toChannel).filter((c): c is Channel => !!c);
      void idbSet(key, { at: Date.now(), list });
      return list;
    } catch (e) { if (signal?.aborted) throw e; error = e; }
  }
  throw error;
}

/** TV and radio in one list, the stations wearing the country and language names the TV catalogue uses. */
export function withRadio(tv: Channel[], radio: Iterable<Channel>): Channel[] {
  const countries = new Map<string, Channel>(), languages = new Map<string, [string, string]>();
  for (const c of tv) { if (c.country && c.countryName && !countries.has(c.country)) countries.set(c.country, c); c.languages.forEach((l, i) => languages.set((c.languageNames[i] ?? l).toLowerCase(), [l, c.languageNames[i] ?? l])); }
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames(['en'], { type: 'region' }); } catch { /* the code will do */ }
  const nameOf = (code?: string) => { if (!code) return undefined; try { return countries.get(code)?.countryName ?? names?.of(code === 'UK' ? 'GB' : code); } catch { return undefined; } };
  const out = tv.slice(), urls = new Set<string>(); // the directory lists some stations several times
  for (const r of radio) {
    if (urls.has(r.url)) continue;
    urls.add(r.url);
    const langs = r.languageNames.map((l) => languages.get(l.toLowerCase()) ?? [l.toLowerCase(), l] as [string, string]);
    const countryName = nameOf(r.country);
    out.push({ ...r, countryName, flag: (r.country && countries.get(r.country)?.flag) || r.flag, languages: langs.map((l) => l[0]), languageNames: langs.map((l) => l[1]), search: `${r.search} ${countryName?.toLowerCase() ?? ''}` });
  }
  return out;
}
