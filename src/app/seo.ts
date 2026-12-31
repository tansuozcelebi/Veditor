// Every public address of the site with its title and description. The app sets them while it runs, and
// scripts/prerender.mjs writes them (with the page's text) into static HTML for search and answer engines.
export type SiteLang = 'tr' | 'en';
export interface SitePage { path: string; lang: SiteLang; title: string; description: string; /** The same page in the other language. */ twin?: string }

export const PAGES: SitePage[] = [
  { path: '/', lang: 'tr', twin: '/en', title: 'Veditor – Ücretsiz Online Video Editörü | Şablon, Otomatik Altyazı', description: 'Tarayıcıda çalışan ücretsiz video editörü: 50 hazır şablon, konuşmadan otomatik altyazı, yeşil perde, hız eğrileri ve efektler. Kurulum, üyelik ve filigran yok.' },
  { path: '/en', lang: 'en', twin: '/', title: 'Veditor – Free Online Video Editor | Templates, Auto Captions', description: 'A free video editor in your browser: 50 templates, automatic captions from speech, green screen, speed curves and effects. No install, no sign-up, no watermark.' },
  { path: '/templates', lang: 'tr', title: '50 Ücretsiz Video Şablonu | Veditor', description: 'Reels, Shorts, ürün tanıtımı, düğün, gezi ve eğitim videoları için 50 hazır şablon. Fotoğraf ve videolarınızı ekleyin, yazıları değiştirin, indirin.' },
  { path: '/help', lang: 'tr', title: 'Yardım ve Kullanım Rehberi | Veditor', description: 'Veditor ile video düzenleme: şablon kullanma, otomatik altyazı, dikey video, yeşil perde, hız ayarı, dışa aktarma ve sık sorulan sorular.' },
  { path: '/about', lang: 'tr', title: 'Hakkında | Veditor – KREA Makina', description: 'Veditor, KREA Makina’nın gelişmiş yazılım gücü için bir örnektir. Ürünlerimiz ve iletişim bilgileri.' },
  { path: '/player', lang: 'tr', title: 'Canlı TV Oynatıcı | Veditor', description: 'Dünya üzerinde ülke seçin, açık IPTV kanallarını ve radyoları tarayıcıda açın; yayını geri sarın, kaydedin ve kaydı editörde açın.' },
];
export const pageAt = (path: string): SitePage => PAGES.find((p) => p.path === (path.replace(/\/+$/, '') || '/')) ?? PAGES[0];
