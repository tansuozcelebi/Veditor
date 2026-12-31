import { useEffect, useRef, useState } from 'react';
import { Play, Radio, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { Channel } from '../engine/catalog';
import { prefs, type ViewSettings } from '../engine/prefs';
import { useI18n } from '../engine/i18n';
import { cascadeRows, markSelected, popStar } from '../engine/motion';

const ROW = 56;
const OVERSCAN = 8;
/** The narrowest a card gets before a column is dropped, and the height of its caption. */
const CARD = { s: { min: 92, text: 30 }, m: { min: 132, text: 32 }, l: { min: 190, text: 34 } };
const GAP = 8, INFO = 15;

/**
 * The playlist has well over ten thousand entries, so only the rows in view are in the DOM: the
 * scroller keeps its full height through a spacer and the visible window is positioned inside it.
 */
export function ChannelList({ channels, selectedKey, onSelect, favoriteVersion, resetKey, view }: {
  view: Pick<ViewSettings, 'layout' | 'cardSize' | 'columns' | 'cardInfo'>;
  channels: Channel[];
  selectedKey: string | null;
  onSelect: (c: Channel) => void;
  /** Changes when a favourite is toggled, so the stars redraw. */
  favoriteVersion: number;
  /**
   * Changes when the filters, the sort order or the catalogue do – and only then. The array itself is
   * rebuilt on every preference write (playing a channel is one), which must not throw the scroll
   * position away.
   */
  resetKey: string;
}) {
  const { t } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [width, setWidth] = useState(340);
  // rows of one in the list, rows of several cards otherwise; everything below works in rows
  const cards = view.layout === 'cards', size = CARD[view.cardSize];
  const inner = width - GAP;
  const cols = cards ? view.columns || Math.max(1, Math.floor(inner / (size.min + GAP))) : 1;
  const cell = inner / cols, face = Math.round((cell - GAP) * 0.6);
  const rowH = cards ? face + size.text + (view.cardInfo ? INFO : 0) + GAP : ROW;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setHeight(el.clientHeight); setWidth(el.clientWidth); });
    ro.observe(el);
    setHeight(el.clientHeight); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // a new filter or sort order starts at the top again
  const shape = `${resetKey}|${view.layout}|${view.cardSize}|${cols}|${view.cardInfo}`;
  useEffect(() => { if (boxRef.current) boxRef.current.scrollTop = 0; setScrollTop(0); }, [shape]);

  // Stepping through channels from the bar under the player moves the selection without touching the
  // list, so bring it into view – but only when the selection itself changed, or scrolling away from
  // the playing channel would keep snapping back.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !selectedKey) return;
    const i = channels.findIndex((c) => c.key === selectedKey);
    if (i < 0) return;
    const seen = el.clientHeight || rowH;
    const top = Math.floor(i / cols) * rowH;
    if (top >= el.scrollTop && top + rowH <= el.scrollTop + seen) return;   // already in view
    el.scrollTop = Math.max(0, Math.round(top - (seen - rowH) / 2));
    setScrollTop(el.scrollTop);
    // `channels` is deliberately not a dependency: see above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  // a new filter or sort order (or the first list to arrive) cascades in, so the change is visible
  const hasRows = channels.length > 0;
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !hasRows) return;
    const raf = requestAnimationFrame(() => cascadeRows(el, cards));
    return () => cancelAnimationFrame(raf);
  }, [shape, hasRows, cards]);
  useEffect(() => { markSelected(boxRef.current?.querySelector('.channel-sel') ?? null); }, [selectedKey]);

  const spare = cards ? 2 : OVERSCAN;
  const first = Math.max(0, Math.floor(scrollTop / rowH) - spare) * cols;
  const visible = channels.slice(first, first + (Math.ceil(height / rowH) + spare * 2) * cols);

  return (
    <div
      ref={boxRef}
      id="channelScroller"
      className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]"
      onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
    >
      {channels.length === 0 && <p className="text-muted-foreground p-6 text-center text-sm" id="channelEmpty">{t('list.empty')}</p>}
      <div style={{ height: Math.ceil(channels.length / cols) * rowH + (cards ? GAP : 0), position: 'relative' }} data-layout={view.layout} data-columns={cols} id="channelList">
        {visible.map((c, i) => {
          const index = first + i;
          const favorite = prefs.isFavorite(c.key);
          const unplayable = prefs.unplayable(c.key);
          const meta = [c.group, c.countryName || c.country, c.languageNames[0], c.quality].filter(Boolean).join(' · ');
          if (cards) return (
            <div
              key={c.key} data-key={c.key} data-index={index} data-unplayable={unplayable || undefined}
              className={cn('channel-row channel-card bg-card absolute flex flex-col overflow-hidden rounded-lg border transition-[border-color,box-shadow] select-none focus-visible:ring-2 focus-visible:outline-none',
                selectedKey === c.key ? 'border-red-500 shadow-[0_0_0_1px_#ef4444]' : 'hover:border-white/40', unplayable && selectedKey !== c.key && 'opacity-45')}
              style={{ left: GAP + (index % cols) * cell, top: GAP + Math.floor(index / cols) * rowH, width: cell - GAP, height: rowH - GAP }}
              onClick={() => onSelect(c)} role="button" tabIndex={0} title={c.name}
              onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(c); } }}
            >
              <div className="relative grid shrink-0 place-items-center bg-neutral-800" style={{ height: face }}>
                {c.kind === 'radio' ? <Radio className="size-1/4 text-emerald-400/50" /> : <Play className="size-1/4 text-white/20" />}
                {c.logo && <img src={c.logo} alt="" loading="lazy" className="absolute inset-0 size-full bg-neutral-800 object-contain p-2" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
                {c.nsfw && <Badge variant="destructive" className="absolute top-1 left-1 px-1 py-0 text-[9px]">{t('nsfw.badge')}</Badge>}
                <button type="button" className="channel-fav absolute top-0.5 right-0.5 rounded bg-black/50 p-1 text-white/70 hover:text-amber-400" title={t('list.favorite')} aria-pressed={favorite}
                  onClick={(e) => { e.stopPropagation(); prefs.toggleFavorite(c.key); popStar(e.currentTarget.querySelector('svg'), prefs.isFavorite(c.key)); }}>
                  <Star className={cn('size-3.5', favorite && 'fill-amber-400 text-amber-400')} />
                </button>
              </div>
              <div className="min-w-0 px-2 py-1.5 leading-tight">
                <span className="block truncate text-xs font-medium">{c.sortName}</span>
                {view.cardInfo && <span className="text-muted-foreground block truncate text-[10px]">{[c.flag, c.countryName || c.country, c.quality].filter(Boolean).join(' · ')}</span>}
              </div>
            </div>
          );
          return (
            <div
              key={c.key}
              data-key={c.key}
              data-index={index}
              data-unplayable={unplayable || undefined}
              className={cn('channel-row absolute right-0 left-0 flex items-center gap-2 border-b px-2 select-none',
                selectedKey === c.key ? 'bg-accent' : 'hover:bg-accent/50',
                // only visible while `hideUnplayable` is off – otherwise these rows are not here at all
                unplayable && selectedKey !== c.key && 'opacity-45')}
              style={{ top: index * ROW, height: ROW }}
              onClick={() => onSelect(c)}
              onDoubleClick={() => onSelect(c)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(c); } }}
              title={c.name}
            >
              {selectedKey === c.key && <div className="channel-sel absolute top-1.5 bottom-1.5 left-0 w-1 origin-center rounded-r bg-red-500" aria-hidden />}
              <div className="bg-muted flex size-9 shrink-0 items-center justify-center overflow-hidden rounded">
                {c.logo
                  ? <img src={c.logo} alt="" loading="lazy" className="size-full object-contain" onError={(e) => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />
                  : c.kind === 'radio' ? <Radio className="size-4 text-emerald-400" /> : <Play className="text-muted-foreground size-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm">{c.sortName}</span>
                  {c.flag && <span className="shrink-0 text-xs">{c.flag}</span>}
                  {c.nsfw && <Badge variant="destructive" className="shrink-0 px-1 py-0 text-[9px]">{t('nsfw.badge')}</Badge>}
                  {unplayable && <Badge variant="outline" className="channel-unplayable shrink-0 px-1 py-0 text-[9px]">{prefs.isHidden(c.key) ? t('hide.hidden') : t('hide.badge')}</Badge>}
                </div>
                {meta && <div className="text-muted-foreground truncate text-[11px]">{meta}</div>}
              </div>
              <button
                type="button"
                className="channel-fav text-muted-foreground hover:text-amber-400 shrink-0 p-1.5"
                title={t('list.favorite')}
                aria-pressed={favorite}
                onClick={(e) => { e.stopPropagation(); prefs.toggleFavorite(c.key); popStar(e.currentTarget.querySelector('svg'), prefs.isFavorite(c.key)); }}
              >
                <Star className={cn('size-4', favorite && 'fill-amber-400 text-amber-400')} />
              </button>
            </div>
          );
        })}
      </div>
      <span hidden data-favorite-version={favoriteVersion} />
    </div>
  );
}
