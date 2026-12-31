import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CircleHelp, Clapperboard, Info, LayoutTemplate, Tv } from 'lucide-react';
import { cn } from '@/lib/utils';
import { OpenInEditorDialog, VideoEditor, createEditorSession, setLang, useI18n } from '@/features/video-editor';
import { AboutPage, HelpPage } from './pages';
import { pageAt } from './seo';
// Live TV brings hls.js with it; loading it only on its own route keeps the editor's bundle small.
const IptvViewer = lazy(() => import('@/features/iptv').then((m) => ({ default: m.IptvViewer })));

// One session for the whole app: the project, media and playhead survive switching menu pages.
const editorSession = createEditorSession();

/**
 * Standalone shell that mimics a host application's sidebar menu (e.g. the WMS front-end):
 * the editor is mounted as a regular route so the same module can be dropped into another app.
 */
export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <div className="dark bg-background text-foreground flex h-dvh w-screen overflow-hidden max-[900px]:flex-col-reverse">
        <nav className="bg-sidebar text-sidebar-foreground flex w-14 shrink-0 flex-col items-center gap-1 border-r py-3 max-[900px]:w-full max-[900px]:flex-row max-[900px]:justify-around max-[900px]:border-t max-[900px]:border-r-0 max-[900px]:py-0.5 max-[900px]:pb-[max(0.125rem,env(safe-area-inset-bottom))]" aria-label="Menü">
          <div className="mb-2 max-[900px]:hidden flex size-9 items-center justify-center rounded-md bg-red-600 font-bold text-white" title="Veditor">V</div>
          <Menu />
        </nav>
        <div className="min-h-0 min-w-0 flex-1">
          <Routes>
            <Route path="/" element={<Editor />} />
            <Route path="/en" element={<Editor english />} />
            <Route path="/video-editor" element={<Editor />} />
            <Route path="/templates" element={<Editor show="templates" />} />
            <Route path="/player" element={<Suspense fallback={<Loading />}><PlayerPage /></Suspense>} />
            <Route path="/help" element={<Page of={HelpPage} />} />
            <Route path="/about" element={<Page of={AboutPage} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </BrowserRouter>
  );
}

/**
 * The live-TV page. ?playlist=<m3u url>&api=<iptv-org api base> points it at another list (a private
 * playlist, a mirror, or a stub in the tests); without them it loads the public iptv-org index.
 * &radio=<radio-browser api base> adds radio stations to such a list.
 * A recording made here can be handed to the editor's session, whose own project is never replaced.
 */
function PlayerPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const playlist = params.get('playlist');
  const api = params.get('api') ?? '', radio = params.get('radio') ?? undefined;
  const sources = useMemo(() => (playlist ? { playlist, api, radio } : undefined), [playlist, api, radio]);
  const [handing, setHanding] = useState<{ file: File; done: (opened: boolean) => void } | null>(null);
  return (
    <>
      <IptvViewer sources={sources} onRecorded={(file) => new Promise<boolean>((done) => setHanding({ file, done }))} />
      {handing && (
        <OpenInEditorDialog
          session={editorSession} file={handing.file}
          onClose={(opened) => { handing.done(opened); setHanding(null); if (opened) navigate('/video-editor'); }}
        />
      )}
    </>
  );
}

function MenuLink({ to, icon, label, on }: { to: string; icon: React.ReactNode; label: string; on?: boolean }) {
  return (
    <NavLink to={to} title={label} className={({ isActive }) => cn('flex size-10 max-[900px]:size-9 items-center justify-center rounded-md transition-colors hover:bg-sidebar-accent [&_svg]:size-5', (on ?? isActive) && 'bg-sidebar-accent text-sidebar-primary')}>
      {icon}<span className="sr-only">{label}</span>
    </NavLink>
  );
}

function Loading() {
  return <div className="text-muted-foreground flex h-full items-center justify-center text-sm">…</div>;
}

/** The menu, and the tab's title and language, which follow the address. */
function Menu() {
  const { lang } = useI18n();
  const { pathname } = useLocation();
  const tr = lang === 'tr';
  useEffect(() => { document.title = pageAt(pathname).title; document.documentElement.lang = lang; }, [pathname, lang]);
  return (
    <>
      <MenuLink to="/video-editor" on={['/', '/en', '/video-editor'].includes(pathname)} icon={<Clapperboard />} label={tr ? 'Video Editörü' : 'Video editor'} />
      <MenuLink to="/templates" icon={<LayoutTemplate />} label={tr ? 'Şablonlar' : 'Templates'} />
      <MenuLink to="/player" icon={<Tv />} label={tr ? 'Canlı TV' : 'Live TV'} />
      <MenuLink to="/help" icon={<CircleHelp />} label={tr ? 'Yardım' : 'Help'} />
      <MenuLink to="/about" icon={<Info />} label={tr ? 'Hakkında' : 'About'} />
    </>
  );
}

function Editor({ show, english }: { show?: 'templates'; english?: boolean }) {
  useEffect(() => { if (english) setLang('en'); }, [english]);
  return <VideoEditor key={show ?? 'editor'} embedded session={editorSession} show={show} />;
}
function Page({ of: Of }: { of: typeof HelpPage }) {
  const { lang } = useI18n();
  return <Of lang={lang} />;
}
