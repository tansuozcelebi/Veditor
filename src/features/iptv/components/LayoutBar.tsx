import { useEffect, useRef } from 'react';
import { ChevronDown, LayoutGrid, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useI18n } from '../engine/i18n';
import { cn } from '@/lib/utils';
import { dropIn } from '../engine/motion';
import type { ViewSettings } from '../engine/prefs';

/** How many channels there are, and how they are laid out: a list, or cards of a chosen size and number per row. */
export function LayoutBar({ settings: s, count, onChange, open = true, onToggle }: { /** On a phone this bar is the heading of the accordion's channel section. */ open?: boolean; onToggle?: () => void; settings: ViewSettings; count: number; onChange: (patch: Partial<ViewSettings>) => void }) {
  const { t } = useI18n();
  const tools = useRef<HTMLDivElement>(null);
  const cards = s.layout === 'cards', first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (cards) dropIn(tools.current); }, [cards]);
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-3 py-1 text-[11px]" id="layoutBar">
      {onToggle ? (
        <button id="btnChannels" type="button" aria-expanded={open} aria-controls="channelSection" className="flex h-8 items-center gap-1 text-xs font-medium" onClick={onToggle}>
          <ChevronDown className={cn('size-4 transition-transform duration-300', !open && '-rotate-90')} /><span id="channelCount">{t('list.count', { n: count })}</span>
        </button>
      ) : <div className="text-muted-foreground" id="channelCount">{t('list.count', { n: count })}</div>}
      <div className="ml-auto flex" role="group" aria-label={t('kind.label')}>
        {(['all', 'tv', 'radio'] as const).map((k) => (
          <Button key={k} data-kind={k} size="xs" className="px-2" variant={s.kind === k ? 'secondary' : 'ghost'} aria-pressed={s.kind === k} onClick={() => onChange({ kind: k })}>{t('kind.' + k)}</Button>
        ))}
      </div>
      <div className="flex" role="group">
        {([['list', List], ['cards', LayoutGrid]] as const).map(([k, Icon]) => (
          <Button key={k} data-layout-pick={k} size="icon-xs" variant={s.layout === k ? 'secondary' : 'ghost'} aria-pressed={s.layout === k} aria-label={t('layout.' + k)} title={t('layout.' + k)} onClick={() => onChange({ layout: k })}><Icon /></Button>
        ))}
      </div>
      {cards && open && (
        <div ref={tools} className="flex w-full items-center gap-1.5">
          <div className="flex" role="group" aria-label={t('layout.size')}>
            {(['s', 'm', 'l'] as const).map((k) => <Button key={k} data-card-size={k} size="xs" variant={s.cardSize === k ? 'secondary' : 'ghost'} aria-pressed={s.cardSize === k} onClick={() => onChange({ cardSize: k })}>{t('layout.' + k)}</Button>)}
          </div>
          <label className="text-muted-foreground ml-auto flex items-center gap-1">{t('layout.columns')}
            <NativeSelect id="cardColumns" size="sm" className="h-6 py-0 text-[11px]" value={String(s.columns)} onChange={(e) => onChange({ columns: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4, 5, 6].map((n) => <NativeSelectOption key={n} value={String(n)}>{n || t('layout.auto')}</NativeSelectOption>)}
            </NativeSelect>
          </label>
          <Button id="cardInfo" size="xs" variant={s.cardInfo ? 'secondary' : 'ghost'} aria-pressed={s.cardInfo} onClick={() => onChange({ cardInfo: !s.cardInfo })}>{t('layout.info')}</Button>
        </div>
      )}
    </div>
  );
}
