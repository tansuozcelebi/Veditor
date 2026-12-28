// Bundled for Node by scripts/prerender.mjs: the text of each public page as HTML, and the data for
// structured markup and llms.txt.
import { renderToStaticMarkup } from 'react-dom/server';
import { FAQ, GUIDE, KREA } from '@/features/video-editor/engine/help';
import { TEMPLATES } from '@/features/video-editor/engine/template-data';
import { AboutPage, HelpPage, HomeText, TemplatesText, TextPage } from './pages';
import { PAGES, type SitePage } from './seo';

export { FAQ, GUIDE, KREA, PAGES, TEMPLATES };
export function html(p: SitePage): string {
  return renderToStaticMarkup(
    p.path === '/help' ? <HelpPage lang={p.lang} /> : p.path === '/about' ? <AboutPage lang={p.lang} /> : p.path === '/templates' ? <TemplatesText />
      : p.path === '/player' ? <TextPage title="Canlı TV oynatıcı"><p>{p.description}</p></TextPage> : <HomeText lang={p.lang} />,
  );
}
