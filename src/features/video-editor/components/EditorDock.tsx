import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ComponentProps } from 'react';
import { Check, EllipsisVertical, LayoutDashboard, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, themeDark } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import { MediaLibrary } from './MediaLibrary';
import { Preview } from './Preview';
import { Inspector } from './Inspector';
import { SourcePlayer } from './SourcePlayer';
import { TimelinePanel } from './TimelinePanel';
import { ScopesPanel } from './ScopesPanel';
import { useI18n } from '../hooks/useEditor';
import { t as translate } from '../engine/i18n';
import { cn } from '@/lib/utils';

/** Where the arrangement is remembered. Bump the suffix when the set of panels changes. */
const LAYOUT_KEY = 'veditor.layout.v1';

export type PanelId = 'library' | 'preview' | 'inspector' | 'source' | 'timeline' | 'scopes';

/** The props each panel needs; they come from the editor shell, not from dockview's serialized state. */
export interface DockPanelProps {
  library: ComponentProps<typeof MediaLibrary>;
  preview: ComponentProps<typeof Preview>;
  inspector: ComponentProps<typeof Inspector>;
  source: ComponentProps<typeof SourcePlayer>;
  timeline: ComponentProps<typeof TimelinePanel>;
}

// dockview instantiates panels itself, so the props travel through a context instead of JSX.
const PanelPropsContext = createContext<DockPanelProps | null>(null);
function usePanelProps(): DockPanelProps {
  const value = useContext(PanelPropsContext);
  if (!value) throw new Error('a Veditor panel was rendered outside <EditorDock>');
  return value;
}

/** Panel titles follow the interface language. */
const PANEL_TITLE: Record<PanelId, string> = {
  library: 'library.title', preview: 'panel.preview', inspector: 'inspector.title', source: 'source.title', timeline: 'panel.timeline', scopes: 'scopes.title',
};

function LibraryPanel() { return <MediaLibrary {...usePanelProps().library} />; }
function PreviewPanel() { return <Preview {...usePanelProps().preview} />; }
function InspectorPanel() { return <Inspector {...usePanelProps().inspector} />; }
function SourcePanel() { return <SourcePlayer {...usePanelProps().source} />; }
function TimelineDockPanel() { return <TimelinePanel {...usePanelProps().timeline} />; }
function ScopesDockPanel() { return <ScopesPanel />; }

const components = { library: LibraryPanel, preview: PreviewPanel, inspector: InspectorPanel, source: SourcePanel, timeline: TimelineDockPanel, scopes: ScopesDockPanel };

/** The arrangement a first-time user sees: settings and the source monitor on the left. */
function buildDefaultLayout(api: DockviewApi) {
  api.clear();
  api.addPanel({ id: 'preview', component: 'preview', title: translate(PANEL_TITLE.preview) });
  api.addPanel({ id: 'inspector', component: 'inspector', title: translate(PANEL_TITLE.inspector), position: { referencePanel: 'preview', direction: 'left' }, initialWidth: 330 });
  api.addPanel({ id: 'source', component: 'source', title: translate(PANEL_TITLE.source), position: { referencePanel: 'inspector', direction: 'below' }, initialHeight: 300 });
  api.addPanel({ id: 'library', component: 'library', title: translate(PANEL_TITLE.library), position: { referencePanel: 'preview', direction: 'right' }, initialWidth: 300 });
  api.addPanel({ id: 'timeline', component: 'timeline', title: translate(PANEL_TITLE.timeline), position: { direction: 'below' }, initialHeight: 320 });
  // the scopes share the media panel's place, as a tab behind it
  api.addPanel({ id: 'scopes', component: 'scopes', title: translate(PANEL_TITLE.scopes), position: { referencePanel: 'library', direction: 'within' }, inactive: true });
  // initialWidth/initialHeight only reserve space while the grid is being built – on a reset the
  // existing grid redistributes them – so the final proportions are set explicitly.
  api.getPanel('inspector')?.group.api.setSize({ width: 330 });
  api.getPanel('library')?.group.api.setSize({ width: 300 });
  api.getPanel('source')?.group.api.setSize({ height: 280 });
  api.getPanel('timeline')?.group.api.setSize({ height: 300 });
  api.getPanel('preview')?.api.setActive();
}

/** Puts back any panel the user closed or that a saved layout predates, so nothing is unreachable. */
function ensureAllPanels(api: DockviewApi) {
  for (const id of Object.keys(PANEL_TITLE) as PanelId[]) {
    if (api.getPanel(id)) continue;
    const beside = id === 'scopes' ? api.getPanel('library') : undefined;
    api.addPanel({ id, component: id, title: translate(PANEL_TITLE[id]), position: beside ? { referencePanel: 'library', direction: 'within' } : { direction: id === 'timeline' ? 'below' : 'right' }, inactive: true });
  }
}

export interface DockHandle {
  api: DockviewApi;
  /** Back to the layout a first-time user sees. */
  reset: () => void;
  /** Whether a panel is currently part of the layout. */
  isOpen: (id: PanelId) => boolean;
  /** Closes an open panel, or brings a closed one back. */
  toggle: (id: PanelId) => void;
}

/**
 * The editor workspace as dockable panels: every panel can be dragged to another edge, stacked into
 * tabs, resized, closed and reopened, and the arrangement is remembered between sessions.
 */
/** The View menu: which panels are on screen, and a way back to the default arrangement. */
export function LayoutMenu({ dock }: { dock: DockHandle | null }) {
  const { t } = useI18n();
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  // a panel closed with its own × (or dragged back in) must update the ticks too, not only the menu's own toggles
  useEffect(() => {
    const api = dock?.api;
    if (!api) return;
    const subs = [api.onDidAddPanel(refresh), api.onDidRemovePanel(refresh)];
    return () => subs.forEach((s) => s.dispose());
  }, [dock]);
  return (
    <DropdownMenu onOpenChange={(open) => { if (open) refresh(); }}>
      <DropdownMenuTrigger asChild>
        <Button id="btnLayout" variant="ghost" size="sm" disabled={!dock} title={t('layout.hint')}><LayoutDashboard /> {t('layout.title')}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent id="layoutMenu" align="end" className="dark bg-popover text-popover-foreground w-60">
        <DropdownMenuLabel className="text-muted-foreground">{t('layout.panels')}</DropdownMenuLabel>
        {(Object.keys(PANEL_TITLE) as PanelId[]).map((id) => (
          <DropdownMenuCheckboxItem
            key={id} data-panel={id} checked={!!dock?.isOpen(id)}
            onSelect={(e) => { e.preventDefault(); dock?.toggle(id); refresh(); }}
          >
            {t(PANEL_TITLE[id])}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem id="btnResetLayout" onSelect={() => dock?.reset()}>{t('layout.reset')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function EditorDock({ panels, onHandle, className }: { panels: DockPanelProps; onHandle?: (handle: DockHandle | null) => void; className?: string }) {
  const { t, lang } = useI18n();
  const apiRef = useRef<DockviewApi | null>(null);
  const [ready, setReady] = useState(false);
  const onHandleRef = useRef(onHandle); onHandleRef.current = onHandle;

  const reset = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    try { localStorage.removeItem(LAYOUT_KEY); } catch { /* private mode */ }
    buildDefaultLayout(api);
  }, []);

  const toggle = useCallback((id: PanelId) => {
    const api = apiRef.current;
    if (!api) return;
    const panel = api.getPanel(id);
    if (panel) { panel.api.close(); return; }
    const beside = id === 'scopes' && api.getPanel('library');
    api.addPanel({ id, component: id, title: translate(PANEL_TITLE[id]), position: beside ? { referencePanel: 'library', direction: 'within' } : { direction: id === 'timeline' ? 'below' : 'right' } });
  }, []);

  const onReady = useCallback((event: DockviewReadyEvent) => {
    const api = event.api;
    apiRef.current = api;
    let restored = false;
    try {
      const saved = localStorage.getItem(LAYOUT_KEY);
      if (saved) { api.fromJSON(JSON.parse(saved)); restored = api.panels.length > 0; }
    } catch (e) {
      console.warn('[veditor] the saved layout could not be restored, starting from the default one', e);
    }
    if (!restored) buildDefaultLayout(api);
    else ensureAllPanels(api);
    setReady(true);
  }, []);

  // remember the arrangement, but not on every pixel of a drag
  useEffect(() => {
    const api = apiRef.current;
    if (!ready || !api) return;
    onHandleRef.current?.({ api, reset, toggle, isOpen: (id) => !!api.getPanel(id) });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(api.toJSON())); } catch { /* private mode / quota */ } }, 400);
    };
    const sub = api.onDidLayoutChange(save);
    return () => { clearTimeout(timer); sub.dispose(); onHandleRef.current?.(null); };
  }, [ready, reset, toggle]);

  // panel titles follow the language switch
  useEffect(() => {
    const api = apiRef.current;
    if (!ready || !api) return;
    for (const [id, key] of Object.entries(PANEL_TITLE)) api.getPanel(id)?.api.setTitle(t(key));
  }, [ready, lang, t]);

  return (
    <PanelPropsContext.Provider value={panels}>
      <DockviewReact
        className={className}
        components={components}
        onReady={onReady}
        theme={themeDark}
        singleTabMode="fullwidth"
        disableFloatingGroups={false}
      />
    </PanelPropsContext.Provider>
  );
}

/** The way through the editor on a phone: import, arrange, watch. */
const MOBILE_STEPS = ['library', 'timeline', 'preview'] as const;
const MOBILE_EXTRAS = ['source', 'scopes'] as const;
export type MobileTab = PanelId;
/** What sits under the picture; the import player has a picture of its own, and importing needs none. */
const MOBILE_PANELS: Exclude<PanelId, 'preview'>[] = ['library', 'timeline', 'inspector', 'source', 'scopes'];
const WITH_PICTURE: MobileTab[] = ['timeline', 'inspector', 'scopes'];

const MOBILE_COMPONENTS: Record<(typeof MOBILE_PANELS)[number], () => React.ReactElement> = { timeline: TimelineDockPanel, inspector: InspectorPanel, library: LibraryPanel, source: SourcePanel, scopes: ScopesDockPanel };

/**
 * The workspace on a phone. Three numbered steps lead from the files to the finished film: importing has
 * the screen to itself, the timeline comes with a small picture above it, the player shows it large.
 * Properties and the rest are beside the steps. Every panel stays mounted, so switching keeps the
 * timeline's scroll, the import player and the properties exactly where they were.
 */
export function MobileWorkspace({ panels, tab, onTab, done, className }: { panels: DockPanelProps; tab: MobileTab; onTab: (tab: MobileTab) => void; /** The steps that have something in them. */ done: MobileTab[]; className?: string }) {
  const { t } = useI18n();
  const extra = (MOBILE_EXTRAS as readonly PanelId[]).includes(tab);
  const item = 'text-muted-foreground flex min-w-0 flex-col items-center justify-end gap-1 px-1 py-1.5 text-[11px] leading-tight font-medium', on = 'text-foreground shadow-[inset_0_-2px_0_var(--ve-video)]';
  return (
    <PanelPropsContext.Provider value={panels}>
      <div className={cn('flex min-h-0 flex-col', className)} id="mobileWorkspace">
        <div role="tablist" aria-label={t('panel.mobileTabs')} className="bg-card flex shrink-0 border-b" id="mobileTabs">
          {MOBILE_STEPS.map((id, i) => (
            <button key={id} type="button" role="tab" data-tab={id} aria-selected={tab === id} className={cn(item, 'flex-auto', tab === id && on)} onClick={() => onTab(id)}>
              <span aria-hidden className={cn('bg-muted grid size-4.5 shrink-0 place-items-center rounded-full text-[10px]', done.includes(id) && 'bg-emerald-600 text-white', tab === id && 'bg-sky-600 text-white')}>{done.includes(id) && tab !== id ? <Check className="size-3" /> : i + 1}</span>
              <span className="max-w-full truncate">{t(`mobile.${id}`)}</span>
            </button>
          ))}
          <button type="button" role="tab" data-tab="inspector" aria-selected={tab === 'inspector'} className={cn(item, 'flex-auto border-l', tab === 'inspector' && on)} onClick={() => onTab('inspector')}><SlidersHorizontal className="size-4" /><span className="max-w-full truncate">{t('inspector.title')}</span></button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" id="btnMobileMore" aria-label={t('mobile.more')} className={cn(item, 'w-9 shrink-0 justify-center', extra && on)}><EllipsisVertical className="size-4" /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="dark bg-popover text-popover-foreground">
              {MOBILE_EXTRAS.map((id) => <DropdownMenuItem key={id} data-tab={id} onSelect={() => onTab(id)}>{t(PANEL_TITLE[id])}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className={cn('min-h-0 flex-col border-b [&>*]:min-h-0 [&>*]:flex-1', tab === 'preview' ? 'flex flex-1' : WITH_PICTURE.includes(tab) ? 'flex h-[34vh] min-h-[190px] shrink-0' : 'hidden')}>
          <PreviewPanel />
        </div>
        {MOBILE_PANELS.map((id) => {
          const Panel = MOBILE_COMPONENTS[id];
          return (
            <div key={id} role="tabpanel" className="min-h-0 flex-1 flex-col [&>*]:min-h-0 [&>*]:flex-1" style={{ display: tab === id ? 'flex' : 'none' }}>
              <Panel />
            </div>
          );
        })}
      </div>
    </PanelPropsContext.Provider>
  );
}
