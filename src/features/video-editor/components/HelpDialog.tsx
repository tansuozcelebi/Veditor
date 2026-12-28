import { useState } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '../hooks/useEditor';
import { AboutArticle, HelpArticle } from './HelpContent';
import { SHORTCUTS } from '../engine/shortcuts';

type Tab = 'guide' | 'keys' | 'about';
const TABS: Tab[] = ['guide', 'keys', 'about'];

/** Guide, shortcuts and about, with a way back into the introduction. */
export function HelpDialog({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<Tab>('guide');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent id="helpDialog" className="dark bg-background text-foreground flex max-h-[85dvh] flex-col gap-3 sm:max-w-2xl">
        <div className="pr-8"><DialogTitle>{t('help.title')}</DialogTitle><DialogDescription>{t('help.desc')}</DialogDescription></div>
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {TABS.map((k) => <Button key={k} role="tab" aria-selected={tab === k} data-help-tab={k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{t('help.tab.' + k)}</Button>)}
          <Button id="btnStartTour" size="sm" variant="outline" className="ml-auto" onClick={onTour}><Play /> {t('help.tour')}</Button>
        </div>
        <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto pr-2">
          {tab === 'guide' && <HelpArticle lang={lang} />}
          {tab === 'about' && <AboutArticle lang={lang} />}
          {tab === 'keys' && (
            <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {SHORTCUTS.map(([k, l]) => <div key={k} className="contents"><kbd className="bg-muted h-fit w-fit rounded border px-1.5 font-mono text-xs leading-6">{k}</kbd><span>{t(l)}</span></div>)}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
