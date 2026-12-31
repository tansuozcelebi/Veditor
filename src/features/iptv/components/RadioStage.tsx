import { useEffect, useRef } from 'react';
import { Radio } from 'lucide-react';
import type { Channel } from '../engine/catalog';
import { equalizer } from '../engine/motion';

/** What a radio station shows where a TV channel has its picture. */
export function RadioStage({ channel, playing }: { channel: Channel; playing: boolean }) {
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => equalizer(bars.current, playing), [playing, channel.key]);
  return (
    <div id="radioStage" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-emerald-950 to-black p-4 text-center text-white max-[900px]:gap-2">
      <div className="grid size-28 place-items-center overflow-hidden rounded-2xl bg-white/10 max-[900px]:size-16 [&_svg]:size-10">
        {channel.logo ? <img src={channel.logo} alt="" className="size-full object-contain p-2" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} /> : <Radio />}
      </div>
      <div className="max-w-full"><div className="truncate text-xl font-semibold max-[900px]:text-base">{channel.sortName}</div><div className="truncate text-sm text-white/60">{[channel.flag, channel.countryName, channel.quality].filter(Boolean).join(' · ')}</div></div>
      <div ref={bars} className="flex h-16 items-end gap-1 max-[900px]:h-8" aria-hidden>{Array.from({ length: 28 }, (_, i) => <span key={i} data-bar className="h-full w-1.5 origin-bottom rounded-full bg-emerald-400/80" style={{ transform: 'scaleY(.12)' }} />)}</div>
    </div>
  );
}
