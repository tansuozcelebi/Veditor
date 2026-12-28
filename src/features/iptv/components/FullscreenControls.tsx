import { ChevronLeft, ChevronRight, Globe2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useI18n } from '../engine/i18n';
import { nudge } from '../engine/motion';

const ROUND = 'pointer-events-auto grid place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/20 backdrop-blur-sm transition active:scale-90 active:bg-white/30 disabled:opacity-30';

/** What lies over the picture in full screen: previous and next at the sides, the rest in the corner. */
export function FullscreenControls({ visible, canStep, onStep, muted, onMute, globe, globeOpen, onGlobe, onExit }: {
  visible: boolean;
  canStep: boolean;
  onStep: (delta: number) => void;
  muted: boolean;
  onMute: () => void;
  globe: boolean;
  globeOpen: boolean;
  onGlobe: () => void;
  onExit: () => void;
}) {
  const { t } = useI18n();
  return (
    <div id="fullControls" data-visible={visible} inert={!visible} className={cn('pointer-events-none absolute inset-0 z-40 transition-opacity duration-300', !visible && 'opacity-0')}>
      <button id="btnFullPrev" type="button" disabled={!canStep} aria-label={t('nav.prev')} className={cn(ROUND, 'absolute top-1/2 left-3 size-14 -translate-y-1/2 [&_svg]:size-8')} onClick={(e) => { nudge(e.currentTarget.firstElementChild as HTMLElement, -1); onStep(-1); }}><ChevronLeft /></button>
      <button id="btnFullNext" type="button" disabled={!canStep} aria-label={t('nav.next')} className={cn(ROUND, 'absolute top-1/2 right-3 size-14 -translate-y-1/2 [&_svg]:size-8')} onClick={(e) => { nudge(e.currentTarget.firstElementChild as HTMLElement, 1); onStep(1); }}><ChevronRight /></button>
      <div className="absolute top-3 right-3 flex gap-2 [&_button]:size-11 [&_svg]:size-5">
        {globe && <button id="btnFullGlobe" type="button" aria-pressed={globeOpen} aria-label={t(globeOpen ? 'globe.hide' : 'globe.show')} className={ROUND} onClick={onGlobe}><Globe2 /></button>}
        <button id="btnFullMute" type="button" aria-pressed={muted} aria-label={t('player.mute')} className={ROUND} onClick={onMute}>{muted ? <VolumeX /> : <Volume2 />}</button>
        <button id="btnFullExit" type="button" aria-label={t('full.exit')} className={ROUND} onClick={onExit}><Minimize2 /></button>
      </div>
    </div>
  );
}
