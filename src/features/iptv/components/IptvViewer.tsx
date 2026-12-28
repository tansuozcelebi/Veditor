import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Menu, RefreshCw, Radar, Square, Tv, X } from 'lucide-react';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ChannelBar } from './ChannelBar';
import { ChannelList } from './ChannelList';
import { FilterBar } from './FilterBar';
import { LayoutBar } from './LayoutBar';
import { StreamPlayer, type ErrorKind } from './StreamPlayer';
import type { CountryCount } from './GlobeView';
import { DEFAULT_SOURCES, facets as buildFacets, loadCatalog, type Catalog, type CatalogSources, type Channel, type LoadProgress } from '../engine/catalog';
import { DEFAULT_SETTINGS, PANEL_WIDTH, prefs, type ViewSettings } from '../engine/prefs';
import { canScan, DEFAULT_THREADS, startScan, type ScanHandle, type ScanProgress } from '../engine/prober';
import { useI18n } from '../engine/i18n';
import { introPage, unfold } from '../engine/motion';
import { loadRadio, withRadio } from '../engine/radio';
import { hasWebGL } from '../engine/webgl';

// three.js comes with the globe only, and only where it can be drawn
const GlobeView = lazy(() => import('./GlobeView'));
/** A secure page may not load a stream from an insecure address, so such a channel can never open here. */
const insecureHere = (c: Channel) => location.protocol === 'https:' && /^http:/i.test(c.url);
/** How many of a country's channels are tried by themselves when it is chosen on the globe. */
const AUTO_CHECK_MAX = 300;

export interface IptvViewerProps {
  /** Where the playlist and the metadata come from; defaults to iptv-org. */
  sources?: CatalogSources;
  /** Offered on a finished recording – the host decides what "open in the editor" means. */
  /** Resolve to false when the user decided against it. */
  onRecorded?: (file: File) => void | boolean | Promise<void | boolean>;
  className?: string;
}

/** A phone, upright or on its side. */
const PHONE = '(max-width: 900px), (pointer: coarse) and (max-height: 500px)';
const clampWidth = (w: number) => Math.round(Math.max(PANEL_WIDTH.min, Math.min(PANEL_WIDTH.max, window.innerWidth * 0.6, w)));
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function sortChannels(list: Channel[], sort: ViewSettings['sort'], recents: string[]): Channel[] {
  if (sort === 'playlist') return list;
  const out = list.slice();
  const byName = (a: Channel, b: Channel) => collator.compare(a.sortName, b.sortName);
  if (sort === 'name') return out.sort(byName);
  if (sort === 'name-desc') return out.sort((a, b) => byName(b, a));
  if (sort === 'group') return out.sort((a, b) => collator.compare(a.group, b.group) || byName(a, b));
  if (sort === 'country') return out.sort((a, b) => collator.compare(a.countryName || a.country || '￿', b.countryName || b.country || '￿') || byName(a, b));
  // recently watched first, in the order they were watched, then everything else by name
  const rank = new Map(recents.map((key, i) => [key, i]));
  return out.sort((a, b) => (rank.get(a.key) ?? Infinity) - (rank.get(b.key) ?? Infinity) || byName(a, b));
}

/**
 * A viewer for the iptv-org playlist: browse and filter several thousand public streams, keep
 * favourites, watch one, share the screen, and record either.
 */
export function IptvViewer({ sources = DEFAULT_SOURCES, onRecorded, className }: IptvViewerProps) {
  const { t } = useI18n();
  const version = useSyncExternalStore(prefs.subscribe, prefs.getVersion, prefs.getVersion);
  const settings = prefs.settings();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Channel | null>(null);
  const [search, setSearch] = useState(settings.search);
  // where the playing channel sat the last time it was in the list, so stepping on from a channel
  // the filters have since dropped carries on from there instead of jumping back to the top
  const anchorRef = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // On a phone the filter block is taller than the list it filters, so it starts folded away there
  // and the header's menu button opens it. On a wide screen there is room for both.
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const scanRef = useRef<ScanHandle | null>(null);
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' ? matchMedia('(min-width: 901px)').matches : true);
  // on a phone the menu is an accordion: one section is open at a time, or none
  const [section, setSection] = useState<'list' | 'filters' | null>('list');
  const filtersOpen = wide ? settings.filtersOpen : section === 'filters';
  const menuOpen = wide || settings.menuOpen, listOpen = wide || section === 'list';
  const folded = !menuOpen || (!wide && !section);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(min-width: 901px)');
    const apply = () => { setWide(mq.matches); };
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const load = useCallback((refresh: boolean) => {
    const controller = new AbortController();
    setError(null);
    setProgress({ stage: 'playlist' });
    loadCatalog({ sources, refresh, signal: controller.signal, onProgress: setProgress })
      .then((c) => { setCatalog(c); setProgress(null); })
      .catch((e: Error) => { if (e.name !== 'AbortError') { setError(e.message || String(e)); setProgress(null); } });
    return () => controller.abort();
  }, [sources]);

  useEffect(() => load(false), [load]);

  // typing filters a list of thousands – let it settle before re-running the pass
  const onSearch = useCallback((value: string) => {
    setSearch(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => prefs.update({ search: value }), 150);
  }, []);

  // ---------- radio: the most popular with the page, a country's whole list once it is chosen ----------
  const [radio, setRadio] = useState<Map<string, Channel>>(() => new Map());
  const [radioBusy, setRadioBusy] = useState(false);
  const radioBase = sources.radio, haveTv = !!catalog;
  useEffect(() => {
    if (!radioBase || !haveTv) return;
    const controller = new AbortController();
    if (settings.country) setRadioBusy(true);
    loadRadio(radioBase, settings.country || undefined, controller.signal)
      .then((list) => setRadio((old) => { const next = new Map(old); for (const c of list) next.set(c.key, c); return next.size === old.size ? old : next; }))
      .catch((e: Error) => { if (e.name !== 'AbortError') { console.warn('[veditor] radio stations unavailable', e); toast.warning(t('radio.failed'), { id: 'radio-failed' }); } })
      .finally(() => { if (!controller.signal.aborted) setRadioBusy(false); });
    return () => controller.abort();
  }, [radioBase, haveTv, settings.country, t]);
  const all = useMemo(() => withRadio(catalog?.channels ?? [], radio.values()), [catalog, radio]);
  const insecure = useMemo(() => all.reduce((n, c) => n + (insecureHere(c) ? 1 : 0), 0), [all]);
  const facets = useMemo(() => buildFacets(all), [all]);

  // everything the filters leave except the country: the globe shows the whole world and marks the country
  const world = useMemo(() => {
    const terms = settings.search.toLowerCase().split(/\s+/).filter(Boolean);
    const favorites = prefs.favoriteKeys();
    return all.filter((c) => {
      if (settings.hideNsfw && c.nsfw) return false;
      // The channel on screen is exempt from the automatic hiding, and from that alone: a stream that
      // fails while it plays must not vanish underfoot and take the navigation's place with it, while
      // a filter the viewer set themselves still applies to everything.
      if (settings.hideUnplayable && c.key !== selected?.key && (prefs.unplayable(c.key) || insecureHere(c))) return false;
      if (settings.kind !== 'all' && c.kind !== settings.kind) return false;
      if (settings.onlyFavorites && !favorites.has(c.key)) return false;
      if (settings.group && c.group !== settings.group) return false;
      if (settings.category && !c.categories.includes(settings.category)) return false;
      if (settings.language && !c.languages.includes(settings.language)) return false;
      return terms.every((term) => c.search.includes(term));
    });
    // favourites, the recently-watched order and the hidden channels live in the preference store, so
    // `version` – which changes on every write there – is the dependency the linter cannot see
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, settings, version, selected?.key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` again, for the recently watched
  const shown = useMemo(() => sortChannels(settings.country ? world.filter((c) => c.country === settings.country) : world, settings.sort, prefs.recentKeys()), [world, settings.country, settings.sort, version]);
  // a channel that failed leaves the globe at once, even while its message is still up. Rebuilding
  // the points is work, so it only happens when the set of channels is another one.
  const pointsRef = useRef<{ id: string; list: Channel[] }>({ id: '', list: [] });
  const points = useMemo(() => {
    const list = settings.hideUnplayable ? world.filter((c) => !prefs.unplayable(c.key)) : world;
    let h = list.length;
    for (const c of list) h = (Math.imul(h, 31) + c.key.length * 7 + c.key.charCodeAt(c.key.length >> 1) + c.key.charCodeAt(c.key.length - 1)) | 0;
    const id = `${list.length}:${h}`;
    if (id !== pointsRef.current.id) pointsRef.current = { id, list };
    return pointsRef.current.list;
  }, [world, settings.hideUnplayable]);
  const countries = useMemo(() => {
    const m = new Map<string, CountryCount>();
    for (const c of points) { if (!c.country) continue; let x = m.get(c.country); if (!x) m.set(c.country, x = { name: c.countryName ?? c.country, flag: c.flag ?? '', tv: 0, radio: 0 }); x[c.kind]++; }
    return m;
  }, [points]);

  // ---------- the globe ----------
  const [canGlobe] = useState(hasWebGL);
  const [globeOpen, setGlobeOpen] = useState(canGlobe);
  /** The channel whose first picture closes the globe; one that merely rebuffers must not. */
  const awaited = useRef<string | null>(null);
  const play = useCallback((c: Channel) => { awaited.current = c.key; setSelected(c); prefs.markPlayed(c.key); }, []);
  // which way the last switch went, so the picture slides in from that side (0: picked from the list)
  const [direction, setDirection] = useState(0);
  const fullRef = useRef<((landscape: boolean) => void) | null>(null);
  const pick = useCallback((c: Channel) => {
    setDirection(0); play(c);
    if (prefs.settings().openFull && window.matchMedia(PHONE).matches) fullRef.current?.(c.kind === 'tv');
  }, [play]);
  const rootRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null), listRef = useRef<HTMLDivElement>(null);
  const toggleMenu = () => { if (!prefs.settings().menuOpen && !section) setSection('list'); prefs.update({ menuOpen: !prefs.settings().menuOpen }); };
  const started = useRef(false);
  useEffect(() => { if (started.current && !wide && menuOpen) unfold(menuRef.current); }, [menuOpen, wide]);
  useEffect(() => { if (started.current && !wide && section === 'list') unfold(listRef.current); started.current = true; }, [section, wide]);
  useEffect(() => (rootRef.current ? introPage(rootRef.current) : undefined), []);

  // ---------- stepping through the list ----------
  const index = useMemo(() => (selected ? shown.findIndex((c) => c.key === selected.key) : -1), [shown, selected]);
  useEffect(() => { if (index >= 0) anchorRef.current = index; }, [index]);

  const step = useCallback((delta: number) => {
    if (!shown.length) return;
    const from = index >= 0 ? index : Math.min(anchorRef.current, shown.length - 1) - delta;
    const next = (from + delta + shown.length) % shown.length;   // wraps, so the ends are never dead
    setDirection(delta);
    play(shown[next]);
  }, [shown, index, play]);

  // the arrow keys do the same, unless something that takes typing has the focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const el = document.activeElement as HTMLElement | null;
      // a text field, a select, or the volume slider – all of them mean something else by an arrow
      if (el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable || el.closest('[role="slider"]'))) return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  // Asks every channel in the list whether it opens, ten at a time on their own threads, and records
  // each answer where a playback failure would have been recorded – so the list hides the dead ones
  // by the switch that is already there.
  const stopScan = useCallback(() => { scanRef.current?.stop(); scanRef.current = null; setScan(null); }, []);

  // Choosing a country on the globe tries its TV channels in the background, so what does not open goes.
  // Radio is left out: the directory has checked it, and a page may not probe what it may play.
  const tried = useRef(new Set<string>());
  const chooseCountry = useCallback((code: string) => {
    prefs.update({ country: code });
    scanRef.current?.stop(); scanRef.current = null; setScan(null);
    if (!code || !prefs.settings().autoCheck || !prefs.settings().hideUnplayable || !canScan()) return;
    const list = world.filter((c) => c.country === code && c.kind === 'tv' && !tried.current.has(c.key) && !prefs.unplayable(c.key)).slice(0, AUTO_CHECK_MAX);
    if (!list.length) return;
    let live = true; // the first report arrives before startScan has returned
    const handle = startScan(list, {
      threads: 8, onProgress: (p) => { if (live) setScan(p); },
      online: () => fetch(sources.playlist, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok),
    });
    const stop = handle.stop;
    handle.stop = () => { live = false; stop(); };
    scanRef.current = handle;
    void handle.finished.then((end) => { if (!end.stopped) for (const c of list) tried.current.add(c.key); if (scanRef.current === handle) { scanRef.current = null; setScan(null); } });
  }, [world, sources.playlist]);

  const runScan = useCallback(() => {
    if (scanRef.current) { stopScan(); return; }
    if (!canScan()) { toast.error(t('scan.unsupported')); return; }
    const list = shown.filter((c) => c.kind === 'tv');
    if (!list.length) return;
    const handle = startScan(list, { threads: DEFAULT_THREADS, onProgress: setScan });
    scanRef.current = handle;
    prefs.update({ hideUnplayable: true });      // the point of the scan is to act on what it finds
    void handle.finished.then((end) => {
      scanRef.current = null;
      setScan(null);
      if (end.stopped) toast.info(t('scan.stopped', { n: end.done, bad: end.failed }));
      else toast.success(t('scan.done', { n: end.total, bad: end.failed }), { duration: 8000 });
    });
  }, [shown, stopScan, t]);

  // a scan left running while the page goes away would keep hammering hosts for nothing
  useEffect(() => () => { scanRef.current?.stop(); scanRef.current = null; }, []);

  // what the player learns about a stream is remembered, so the list can leave the dead ones out
  const onFailed = useCallback((c: Channel, reason: Exclude<ErrorKind, 'errPolicy'>) => prefs.markFailed(c.key, reason), []);
  const onPlaying = useCallback((c: Channel) => {
    prefs.markPlayable(c.key);
    if (awaited.current === c.key) { awaited.current = null; setGlobeOpen(false); }
  }, []);

  const sendToEditor = useMemo(() => (onRecorded ? async (file: File) => {
    if (await onRecorded(file) !== false) toast.success(t('rec.added'));
  } : undefined), [onRecorded, t]);

  // the list is rebuilt on every preference write, so the scroller is told apart what actually
  // reorders it (filters, sort, catalogue) from what merely re-runs the pass
  const listKey = [
    settings.sort, settings.group, settings.category, settings.country, settings.language, settings.search,
    settings.onlyFavorites, settings.hideNsfw, settings.hideUnplayable, settings.kind, all.length,
  ].join('|');

  // shown as a dot on the menu button, so a filter left on is never invisible
  const narrowed = !!settings.group || !!settings.category || !!settings.country || !!settings.language
    || settings.kind !== 'all' || settings.onlyFavorites || !settings.hideNsfw || settings.sort !== DEFAULT_SETTINGS.sort;
  const loading = progress !== null;
  const pct = progress?.total ? `%${Math.round((progress.loaded! / progress.total) * 100)}` : '';

  return (
    <div ref={rootRef} className={cn('veditor-iptv bg-background text-foreground dark flex h-full min-h-0 w-full min-w-0 overflow-hidden max-[900px]:flex-col', className)}>
      <aside ref={asideRef} style={wide ? { width: settings.panelWidth } : undefined} className={cn('bg-card relative flex min-w-0 shrink-0 flex-col border-r max-[900px]:order-2 max-[900px]:h-auto max-[900px]:min-h-0 max-[900px]:w-full max-[900px]:border-r-0', folded ? 'max-[900px]:flex-none' : 'max-[900px]:flex-1')} data-folded={folded} id="channelPanel">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Tv className="size-4 shrink-0 text-red-500" />
          <div className="relative min-w-0 flex-1">
            {/* the whole heading is the handle on a phone */}
            {!wide && <button id="btnMenu" type="button" className="absolute -inset-2 z-10" aria-expanded={menuOpen} aria-controls="channelMenu" aria-label={t(menuOpen ? 'menu.close' : 'menu.open')} onClick={toggleMenu} />}
            <h1 className="truncate text-sm font-semibold">{t('title')}</h1>
            <p className="text-muted-foreground truncate text-[11px]" id="catalogReport">
              {catalog
                ? t('load.report', {
                  n: catalog.report.entries,
                  meta: catalog.report.withMetadata,
                  when: catalog.report.fromCache ? t('load.cached') : new Date(catalog.report.fetchedAt).toLocaleTimeString(),
                })
                : t('subtitle')}
            </p>
          </div>
          {!wide && <Button id="btnMenuChevron" variant="ghost" size="icon-sm" tabIndex={-1} aria-hidden onClick={toggleMenu}><ChevronDown className={cn('transition-transform duration-300', menuOpen && 'rotate-180')} /></Button>}
          {wide && <Button
            id="btnFilters" variant="ghost" size="icon-sm" title={t('filter.toggle')}
            aria-expanded={filtersOpen} aria-controls="filterBar"
            onClick={() => prefs.update({ filtersOpen: !filtersOpen })}
          >
            {filtersOpen ? <X /> : <Menu />}
            {!filtersOpen && narrowed && <span className="absolute mt-4 ml-4 size-1.5 rounded-full bg-red-500" />}
          </Button>}
          <Button
            id="btnScan" variant="ghost" size="icon-sm" disabled={loading || !shown.length}
            title={scan ? t('scan.stop') : t('scan.start', { n: shown.length, threads: DEFAULT_THREADS })}
            onClick={runScan}
          >
            {scan ? <Square className="text-red-400" /> : <Radar />}
          </Button>
          <Button id="btnRefresh" variant="ghost" size="icon-sm" title={t('load.refresh')} disabled={loading || !!scan} onClick={() => load(true)}>
            <RefreshCw className={cn(loading && 'animate-spin')} />
          </Button>
        </div>

        {menuOpen && <div ref={menuRef} id="channelMenu" className={cn('flex flex-col', !folded && 'min-h-0 flex-1')}>
        <FilterBar
          settings={settings} facets={facets} search={search} open={filtersOpen} insecure={insecure} narrow={!wide} narrowed={narrowed}
          onToggle={() => setSection(section === 'filters' ? 'list' : 'filters')} onSearch={(v) => { onSearch(v); if (!wide) setSection('list'); }}
          onChange={(patch) => prefs.update(patch)}
          onReset={() => { setSearch(''); prefs.reset(); }}
        />

        {loading && (
          <p className="text-muted-foreground p-6 text-center text-sm" id="catalogLoading">
            {progress.stage === 'playlist' ? t('load.playlist', { pct }) : progress.stage === 'metadata' ? t('load.metadata') : t('load.building')}
          </p>
        )}
        {error && (
          <div className="p-6 text-center text-sm" id="catalogError">
            <p className="mb-3 text-red-400">{t('load.error', { e: error })}</p>
            <Button size="sm" variant="secondary" onClick={() => load(true)}>{t('load.retry')}</Button>
          </div>
        )}
        {catalog && Object.values(catalog.report.api).every((v) => v === 'failed') && (
          <p className="border-b bg-amber-950/40 px-3 py-1.5 text-[11px] text-amber-300" id="catalogNoMeta">{t('load.noMetadata')}</p>
        )}

        {!loading && !error && (
          <>
            {scan
              ? (
                <div className="flex items-center gap-2 border-b bg-sky-950/40 px-3 py-1 text-[11px] text-sky-200" id="scanProgress" data-done={scan.done} data-total={scan.total} data-failed={scan.failed}>
                  <span className="min-w-0 flex-1 truncate">{t('scan.running', { done: scan.done, total: scan.total, bad: scan.failed })}</span>
                  <span className="bg-sky-900/60 h-1 w-16 shrink-0 overflow-hidden rounded-full" aria-hidden>
                    <span className="block h-full bg-sky-400 transition-[width]" style={{ width: `${scan.total ? Math.round((scan.done / scan.total) * 100) : 0}%` }} />
                  </span>
                  <Button id="btnScanStop" size="xs" variant="ghost" className="shrink-0" onClick={stopScan}>{t('scan.stop')}</Button>
                </div>
              )
              : null}
            <LayoutBar settings={settings} count={shown.length} onChange={(patch) => { prefs.update(patch); if (!wide) setSection('list'); }}
              open={listOpen} onToggle={wide ? undefined : () => setSection(section === 'list' ? null : 'list')} />
            {listOpen && <div ref={listRef} id="channelSection" className="flex min-h-0 flex-1 flex-col"><ChannelList channels={shown} selectedKey={selected?.key ?? null} onSelect={pick} favoriteVersion={version} resetKey={listKey} view={settings} /></div>}
          </>
        )}
        </div>}
        {wide && (
          <div
            id="panelResize" role="separator" aria-orientation="vertical" aria-label={t('layout.width')} title={t('layout.width')} tabIndex={0}
            className="absolute top-0 -right-1 z-40 h-full w-2 cursor-col-resize touch-none transition-colors hover:bg-sky-500/60 focus-visible:bg-sky-500/60 focus-visible:outline-none"
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { const el = asideRef.current!; el.style.width = `${clampWidth(e.clientX - el.getBoundingClientRect().left)}px`; } }}
            onPointerUp={() => prefs.update({ panelWidth: clampWidth(asideRef.current!.offsetWidth) })}
            onDoubleClick={() => prefs.update({ panelWidth: PANEL_WIDTH.normal })}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); prefs.update({ panelWidth: clampWidth(settings.panelWidth + (e.key === 'ArrowLeft' ? -20 : 20)) }); } }}
          />
        )}
      </aside>

      <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col max-[900px]:order-1 max-[900px]:border-b', !folded && 'max-[900px]:flex-none')} id="playerColumn">
        <StreamPlayer channel={selected} direction={direction} onSendToEditor={sendToEditor} onFailed={onFailed} onPlaying={onPlaying}
          onDismiss={() => { awaited.current = null; setSelected(null); if (canGlobe) setGlobeOpen(true); }}
          onStep={step} canStep={shown.length > 1} fullRef={fullRef} fill={folded}
          globeOpen={globeOpen} onGlobe={setGlobeOpen}
          globe={canGlobe ? (
            <Suspense fallback={null}>
              <GlobeView channels={points} countries={countries} country={settings.country} selected={selected} active={globeOpen} busy={radioBusy} onPick={pick} onCountry={chooseCountry} />
            </Suspense>
          ) : undefined}
        />
        <ChannelBar
          channel={selected} index={index} total={shown.length} settings={settings} insecure={insecure} prefsVersion={version}
          onPrev={() => step(-1)} onNext={() => step(1)}
        />
      </div>
      <Toaster position="bottom-center" richColors />
    </div>
  );
}
