import type { Lang } from '../engine/i18n';
import { FAQ, GUIDE, KREA } from '../engine/help';

// Help and About as plain content: shown in the editor's Help window and on the site's own /help and
// /about pages, which are also written out as static HTML for readers without JavaScript.

export function HelpArticle({ lang, level: H = 'h3' }: { lang: Lang; level?: 'h2' | 'h3' }) {
  return (
    <div className="flex flex-col gap-5 text-sm leading-relaxed">
      {GUIDE[lang].map(([title, body]) => <section key={title}><H className="mb-1 font-semibold">{title}</H><p className="text-muted-foreground">{body}</p></section>)}
      <H className="border-t pt-4 font-semibold">{lang === 'tr' ? 'Sık sorulan sorular' : 'Frequently asked questions'}</H>
      <dl className="flex flex-col gap-3">
        {FAQ[lang].map(([q, a]) => <div key={q}><dt className="font-medium">{q}</dt><dd className="text-muted-foreground">{a}</dd></div>)}
      </dl>
    </div>
  );
}

export function AboutArticle({ lang }: { lang: Lang }) {
  const tr = lang === 'tr';
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed" data-testid="about">
      <p>{tr
        ? 'Veditor, tarayıcıda çalışan çok kanallı bir video editörüdür: 50 şablon, konuşmadan otomatik altyazı, hız eğrileri, yeşil perde, maskeler, video efektleri, renk düzenleme ve ses efektleri. Kurulum ve üyelik gerektirmez.'
        : 'Veditor is a multi-track video editor that runs in the browser: 50 templates, automatic captions from speech, speed curves, green screen, masks, video effects, colour grading and audio effects. Nothing to install, no sign-up.'}</p>
      <p className="font-medium">{tr ? 'KREA’nın gelişmiş yazılım gücü için bir örnektir. Ürünlerimiz için web sitemize bakınız.' : 'It is an example of KREA’s advanced software capability. For our products, please visit our website.'}</p>
      <ul className="flex flex-col gap-1">
        <li>{tr ? 'Web sitesi' : 'Website'}: <a className="text-sky-400 underline underline-offset-2" href={KREA.site} target="_blank" rel="noopener">www.kreamakina.com</a></li>
        <li>{tr ? 'Bilgi için e‑posta' : 'Email for information'}: <a className="text-sky-400 underline underline-offset-2" href={`mailto:${KREA.email}?subject=Veditor`}>{KREA.email}</a></li>
      </ul>
      <p className="text-muted-foreground text-xs">{tr ? 'Açık kaynak bileşenler: ffmpeg.wasm, transformers.js ve Whisper, hls.js, three.js, GSAP, React. Renk düzenleme FilmCraft’tan uyarlanmıştır. Dünya görüntüleri: Solar System Scope (CC BY 4.0); ülke sınırları: Natural Earth; kanal listeleri: iptv-org ve radio-browser.info.' : 'Open source inside: ffmpeg.wasm, transformers.js and Whisper, hls.js, three.js, GSAP, React. The colour grading is adapted from FilmCraft. Earth imagery: Solar System Scope (CC BY 4.0); borders: Natural Earth; channel lists: iptv-org and radio-browser.info.'}</p>
    </div>
  );
}
