import { useEffect, useRef } from 'react';
import { Radio, Tv } from 'lucide-react';
import type { Channel } from '../engine/catalog';
import { useI18n } from '../engine/i18n';
import { connecting } from '../engine/motion';

/** Shown from the click until the first picture (or sound). */
export function Connecting({ channel }: { channel: Channel }) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => connecting(ref.current), [channel.key, lang]);
  const text = t('player.loading');
  return (
    <div ref={ref} id="playerLoading" role="status" className="pointer-events-none absolute z-30 flex max-w-[80%] flex-col items-center gap-3 rounded-2xl bg-black/65 px-8 py-6 text-white backdrop-blur-sm max-[900px]:gap-2 max-[900px]:px-6 max-[900px]:py-3">
      <div className="relative grid size-20 place-items-center max-[900px]:size-14">
        {[0, 1, 2].map((i) => <span key={i} data-ring className="absolute inset-0 rounded-full border-2 border-sky-400/70" />)}
        <span data-beam className="absolute inset-0 rounded-full border-2 border-transparent border-t-sky-300" />
        <span className="grid size-12 place-items-center overflow-hidden rounded-full bg-neutral-900 [&_svg]:size-6 max-[900px]:size-9">
          {channel.logo ? <img src={channel.logo} alt="" className="size-full object-contain p-1" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} /> : channel.kind === 'radio' ? <Radio /> : <Tv />}
        </span>
      </div>
      <div className="text-lg font-semibold tracking-wide" aria-label={text}>{[...text].map((ch, i) => <span key={i} data-letter aria-hidden className="inline-block whitespace-pre">{ch}</span>)}</div>
      <div className="max-w-full truncate text-sm text-white/70">{channel.flag} {channel.sortName}</div>
    </div>
  );
}
