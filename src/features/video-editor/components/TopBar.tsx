import { ChevronDown, CircleHelp, Download, Files, FolderOpen, LayoutTemplate, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useEditor, useI18n, useStoreEvents } from '../hooks/useEditor';
import type { Lang } from '../engine/i18n';
import { useRef } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatBytes } from '../engine/state';

export function TopBar({ onExport, onExportSettings, onSave, onOpen, layout, embedded, status, onTemplates, onHelp, kept, onKept }: { /** How many projects are on the shelf. */ kept: number; onKept: () => void; onExport: () => void; onExportSettings: () => void; onSave: (kind: 'full' | 'light') => void; onOpen: (file: File) => void; layout?: React.ReactNode; embedded?: boolean; status?: React.ReactNode; onTemplates: () => void; onHelp: () => void }) {
  const { store } = useEditor();
  const { t, lang, setLang } = useI18n();
  useStoreEvents(['change', 'media']);
  const file = useRef<HTMLInputElement>(null);
  const bytes = [...store.media.values()].reduce((n, m) => n + m.size, 0);
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3 max-[900px]:gap-1.5 max-[900px]:px-2">
      {!embedded && (
        <div className="flex items-center gap-2 font-bold">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="3" fill="#ef4444" /><path d="M10 8.5v7l6-3.5-6-3.5z" fill="#fff" /></svg>
          Veditor
        </div>
      )}
      <Input
        id="projectName"
        className="h-8 w-56 min-w-0 max-[900px]:w-auto max-[900px]:flex-1 border-transparent bg-transparent hover:border-input focus-visible:border-input"
        value={store.project.name}
        onChange={(e) => { store.project.name = e.target.value; store.dirty = true; store.changed('project-name'); }}
        spellCheck={false}
      />
      {status}
      <div className="ml-auto flex shrink-0 items-center gap-2 max-[900px]:gap-0.5">
        <Button id="btnTemplates" variant="secondary" size="sm" onClick={onTemplates}><LayoutTemplate /> <span className="max-[900px]:hidden">{t('tpl.button')}</span></Button>
        <Button id="btnOpenProject" variant="ghost" size="sm" onClick={() => file.current?.click()}><FolderOpen /> <span className="max-[900px]:hidden">{t('project.open')}</span></Button>
        {/* no filter: phones grey out files whose extension they do not know */}
        <input ref={file} id="projectFileInput" type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onOpen(f); e.target.value = ''; }} />
        {kept > 0 && <Button id="btnKeptProjects" variant="ghost" size="sm" title={t('kept.title')} aria-label={t('kept.title')} onClick={onKept}><Files /> <span className="tabular-nums">{kept}</span></Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button id="btnSaveProject" variant="ghost" size="sm" aria-label={t('project.save')}><Save /> <span className="max-[900px]:hidden">{t('project.save')}</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent id="saveMenu" align="end" className="dark bg-popover text-popover-foreground w-80 max-w-[calc(100vw-1rem)]">
            {(['full', 'light'] as const).map((k) => (
              <DropdownMenuItem key={k} id={k === 'full' ? 'btnSaveFull' : 'btnSaveLight'} className="flex-col items-start gap-0.5" onSelect={() => onSave(k)}>
                <span className="font-medium">{t('project.save.' + k)}</span>
                <span className="text-muted-foreground text-xs">{t(`project.save.${k}Hint`, { size: formatBytes(bytes) })}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {layout}
        <div className="w-20 max-[900px]:w-[4.5rem]"><NativeSelect id="langSelect" size="sm" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="Language">
          <NativeSelectOption value="tr">TR</NativeSelectOption><NativeSelectOption value="en">EN</NativeSelectOption>
        </NativeSelect></div>
        <Button id="btnHelp" variant="ghost" size="sm" title={t('help.title')} aria-label={t('help.title')} onClick={onHelp}><CircleHelp /> <span className="max-[1100px]:hidden">{t('help.title')}</span></Button>
        <div className="flex">
          <Button id="btnExport" size="sm" className="rounded-r-none" aria-label={t('export.button')} onClick={onExport}><Download /> <span className="max-[900px]:hidden">{t('export.button')}</span></Button>
          <Button id="btnExportSettings" size="sm" className="border-background/30 w-7 rounded-l-none border-l px-0 has-[>svg]:px-0" title={t('export.settings')} aria-label={t('export.settings')} onClick={onExportSettings}><ChevronDown /></Button>
        </div>
      </div>
    </header>
  );
}
