import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../hooks/useEditor';
import { markSeen } from '../engine/tour';
import { cn } from '@/lib/utils';
import type { MobileTab } from './EditorDock';

/** What each step points at, and the phone tab that shows it. The first and last step stand on their own. */
const STEPS: { key: string; target?: string; tab?: MobileTab }[] = [
  { key: 'welcome' },
  { key: 'templates', target: '#btnTemplates' },
  { key: 'import', target: '#libraryPanel', tab: 'library' },
  { key: 'timeline', target: '#timelinePanel', tab: 'timeline' },
  { key: 'preview', target: '#previewPanel', tab: 'preview' },
  { key: 'inspector', target: '#inspectorPanel', tab: 'inspector' },
  { key: 'captions', target: '#btnAutoCaptions', tab: 'timeline' },
  { key: 'export', target: '#btnExport' },
  { key: 'end', target: '#btnHelp' },
];

/**
 * The introduction shown on the first visit, and from the Help menu after that. Every step can be
 * jumped to; skipping, Esc or finishing closes it for good.
 */
export function Tour({ onClose, onTab }: { onClose: () => void; onTab?: (tab: MobileTab) => void }) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const step = STEPS[i], last = i === STEPS.length - 1;
  const close = useCallback(() => { markSeen(); onClose(); }, [onClose]);

  useEffect(() => {
    if (step.tab) onTab?.(step.tab);
    const measure = () => { const r = step.target ? document.querySelector(step.target)?.getBoundingClientRect() : null; setBox(r && r.width > 0 && r.height > 0 ? r : null); };
    measure();
    const id = requestAnimationFrame(measure); // a phone tab may only appear with the next frame
    window.addEventListener('resize', measure);
    return () => { cancelAnimationFrame(id); window.removeEventListener('resize', measure); };
  }, [step, onTab]);

  // beside the thing it explains, wherever there is room; in the middle otherwise
  useLayoutEffect(() => {
    const c = card.current!.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight, gap = 14;
    const inX = (x: number) => Math.max(8, Math.min(W - c.width - 8, x)), inY = (y: number) => Math.max(8, Math.min(H - c.height - 8, y));
    if (!box) { setPlace({ left: (W - c.width) / 2, top: (H - c.height) / 2 }); return; }
    const midX = inX(box.left + box.width / 2 - c.width / 2), midY = inY(box.top + box.height / 2 - c.height / 2);
    if (box.bottom + gap + c.height < H) setPlace({ left: midX, top: box.bottom + gap });
    else if (box.top - gap - c.height > 0) setPlace({ left: midX, top: box.top - gap - c.height });
    else if (box.right + gap + c.width < W) setPlace({ left: box.right + gap, top: midY });
    else if (box.left - gap - c.width > 0) setPlace({ left: box.left - gap - c.width, top: midY });
    else setPlace({ left: midX, top: inY(H) });
  }, [box, i]);

  useEffect(() => {
    // before the editor's own shortcuts: the arrows turn pages here
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(STEPS.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    card.current?.querySelector<HTMLElement>('#btnTourNext')?.focus();
    return () => window.removeEventListener('keydown', key, true);
  }, [close]);

  return (
    <div id="tour" className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="tourTitle">
      {box
        ? <div className="pointer-events-none absolute rounded-lg ring-2 ring-sky-400 transition-all duration-200 motion-reduce:transition-none" style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8, boxShadow: '0 0 0 9999px rgba(0,0,0,.66)' }} />
        : <div className="absolute inset-0 bg-black/70" />}
      <div ref={card} data-step={step.key} className="bg-popover text-popover-foreground absolute flex w-[min(380px,calc(100vw-16px))] flex-col gap-3 rounded-xl border p-4 shadow-2xl" style={place ?? { visibility: 'hidden' }}>
        <div className="flex items-start justify-between gap-3">
          <h2 id="tourTitle" className="text-base font-semibold">{t(`tour.${step.key}.title`)}</h2>
          <Button id="btnTourSkip" size="xs" variant="ghost" className="text-muted-foreground -mt-0.5 shrink-0" onClick={close}>{last ? t('tour.close') : t('tour.skip')}</Button>
        </div>
        <p className="text-sm leading-relaxed" aria-live="polite">{t(`tour.${step.key}.text`)}</p>
        <div className="flex items-center justify-between gap-2">
          <div className="flex" role="group" aria-label={t('tour.steps')}>
            {STEPS.map((s, n) => (
              <button key={s.key} type="button" data-tour-dot={n} aria-label={`${n + 1}. ${t(`tour.${s.key}.title`)}`} title={t(`tour.${s.key}.title`)} aria-current={n === i ? 'step' : undefined} className="group grid h-6 w-4 place-items-center" onClick={() => setI(n)}>
                <span className={cn('size-2 rounded-full bg-current opacity-30 transition-opacity group-hover:opacity-70', n === i && 'bg-sky-400 opacity-100')} />
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            {i > 0 && <Button id="btnTourBack" size="sm" variant="outline" onClick={() => setI(i - 1)}>{t('tour.back')}</Button>}
            <Button id="btnTourNext" size="sm" onClick={() => (last ? close() : setI(i + 1))}>{last ? t('tour.start') : i === 0 ? t('tour.begin') : t('tour.next')}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
