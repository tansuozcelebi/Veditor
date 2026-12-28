import type { ReactNode } from 'react';
import { AboutArticle, HelpArticle } from '@/features/video-editor/components/HelpContent';
import { TEMPLATES, TEMPLATE_CATEGORIES } from '@/features/video-editor/engine/template-data';
import type { SiteLang } from './seo';

/** A page of text in the app's frame. */
export function TextPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-4 py-8 max-[900px]:py-5"><h1 className="mb-4 text-2xl font-semibold">{title}</h1>{children}</div>
    </main>
  );
}
export const HelpPage = ({ lang }: { lang: SiteLang }) => <TextPage title={lang === 'tr' ? 'Yardım ve kullanım rehberi' : 'Help and guide'}><HelpArticle lang={lang} level="h2" /></TextPage>;
export const AboutPage = ({ lang }: { lang: SiteLang }) => <TextPage title={lang === 'tr' ? 'Veditor hakkında' : 'About Veditor'}><AboutArticle lang={lang} /></TextPage>;

const CATEGORY: Record<typeof TEMPLATE_CATEGORIES[number], string> = { social: 'Sosyal medya', business: 'İş ve ürün tanıtımı', celebration: 'Kutlama', travel: 'Gezi', education: 'Eğitim ve daha fazlası' };
/** What the static HTML of the editor's own addresses says; the running app replaces it. */
export function HomeText({ lang }: { lang: SiteLang }) {
  return (
    <TextPage title={lang === 'tr' ? 'Veditor: tarayıcıda çalışan ücretsiz video editörü' : 'Veditor: a free video editor in your browser'}>
      <AboutArticle lang={lang} /><div className="h-6" /><HelpArticle lang={lang} level="h2" />
    </TextPage>
  );
}
export function TemplatesText() {
  return (
    <TextPage title={`${TEMPLATES.length} ücretsiz video şablonu`}>
      {TEMPLATE_CATEGORIES.map((c) => (
        <section key={c}><h2>{CATEGORY[c]}</h2><ul>{TEMPLATES.filter((t) => t.category === c).map((t) => <li key={t.id}><strong>{t.name[0]}</strong> ({t.ratio.join(':')}): {t.about[0]}.</li>)}</ul></section>
      ))}
    </TextPage>
  );
}
