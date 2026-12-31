import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Channel } from '../engine/catalog';
import { countryName } from '../engine/geo';
import { Globe } from '../engine/globe';
import { useI18n } from '../engine/i18n';
import { dropIn } from '../engine/motion';

interface Hover { channel?: Channel; country?: string; x: number; y: number }
export interface CountryCount { name: string; flag: string; tv: number; radio: number }

/** The globe with its captions: what is under the pointer, the chosen country, zoom buttons. */
export default function GlobeView({ channels, countries, country, selected, active, busy, onPick, onCountry }: {
  channels: Channel[];
  countries: Map<string, CountryCount>;
  country: string;
  selected: Channel | null;
  active: boolean;
  /** The chosen country's radio stations are on their way. */
  busy: boolean;
  onPick: (c: Channel) => void;
  onCountry: (code: string) => void;
}) {
  const { t, lang } = useI18n();
  const box = useRef<HTMLDivElement>(null), chip = useRef<HTMLDivElement>(null);
  const [globe, setGlobe] = useState<Globe | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [ready, setReady] = useState(false);
  const calls = useRef({ onPick, onCountry });
  useEffect(() => { calls.current = { onPick, onCountry }; });

  useEffect(() => {
    let g: Globe;
    try { g = new Globe(box.current!, { onPick: (c) => calls.current.onPick(c), onCountry: (c) => calls.current.onCountry(c), onHover: setHover, onReady: () => setReady(true) }); }
    catch (e) { console.warn('[veditor] the globe could not start', e); return; }
    setGlobe(g);
    (window as unknown as { veditorTv?: object }).veditorTv = { globe: g };
    return () => { g.destroy(); setGlobe(null); };
  }, []);
  useEffect(() => { globe?.setActive(active); if (!active) setHover(null); }, [globe, active]);
  useEffect(() => { globe?.setChannels(channels); }, [globe, channels]);
  useEffect(() => { globe?.setCountry(country); }, [globe, country]);
  // keyed on identity: the channel object is rebuilt with the catalogue
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { globe?.select(selected); }, [globe, selected?.key]);
  useEffect(() => { if (country) dropIn(chip.current); }, [country]);

  // a country without a single channel still has a name
  const of = (code: string): CountryCount => countries.get(code) ?? { name: countryName(code, lang), flag: '', tv: 0, radio: 0 };
  const c = country ? of(country) : null, over = hover?.country ? of(hover.country) : null;
  const counts = (n: CountryCount) => t('globe.counts', { tv: n.tv, radio: n.radio });
  return (
    <div id="globe" className="absolute inset-0 overflow-hidden bg-[#02040a] select-none" data-ready={ready}>
      <div ref={box} className="absolute inset-0 touch-none" role="img" aria-label={t('globe.label')} />
      {c && (
        <div ref={chip} id="globeCountry" className="absolute top-3 left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-300/40 bg-black/70 py-1 pr-1 pl-3 text-sm whitespace-nowrap text-white backdrop-blur">
          <span>{c.flag}</span><span className="truncate font-medium">{c.name}</span>
          <span className="text-xs text-white/70 tabular-nums">{counts(c)}{busy ? ' …' : ''}</span>
          <Button size="icon-sm" variant="ghost" className="size-6 rounded-full" aria-label={t('globe.allCountries')} title={t('globe.allCountries')} onClick={() => onCountry('')}><X /></Button>
        </div>
      )}
      {hover && (hover.channel || over) && (
        <div id="globeTip" className="pointer-events-none absolute z-10 max-w-56 rounded-md border border-white/15 bg-black/85 px-2.5 py-1.5 text-xs text-white shadow-lg" style={{ left: Math.max(4, Math.min(hover.x + 14, (box.current?.clientWidth ?? 400) - 230)), top: Math.max(4, hover.y - 44) }}>
          {hover.channel
            ? <><div className="truncate font-semibold">{hover.channel.flag} {hover.channel.sortName}</div><div className="text-white/70">{t('kind.' + hover.channel.kind)} · {hover.channel.countryName ?? hover.channel.country}</div></>
            : <><div className="font-semibold">{over!.flag} {over!.name}</div><div className="text-white/70">{counts(over!)}</div></>}
        </div>
      )}
      <div className="absolute right-3 bottom-3 flex flex-col gap-1">
        <Button id="btnGlobeIn" size="icon-sm" variant="secondary" aria-label={t('globe.in')} title={t('globe.in')} onClick={() => globe?.zoom(0.55)}><Plus /></Button>
        <Button id="btnGlobeOut" size="icon-sm" variant="secondary" aria-label={t('globe.out')} title={t('globe.out')} onClick={() => globe?.zoom(1.8)}><Minus /></Button>
        <Button id="btnGlobeHome" size="icon-sm" variant="secondary" aria-label={t('globe.home')} title={t('globe.home')} onClick={() => (country ? onCountry('') : globe?.zoom(50))}><RotateCcw /></Button>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-1 text-[11px] text-white/75">
        <span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#ff5a4d]" /> {t('kind.tv')} <i className="ml-2 size-2 rounded-full bg-[#34e0a1]" /> {t('kind.radio')}</span>
        <span className="max-[900px]:hidden">{t('globe.hintMouse')}</span><span className="min-[901px]:hidden">{t('globe.hintTouch')}</span>
      </div>
    </div>
  );
}
