#!/usr/bin/env node
/**
 * After `vite build`: writes a static HTML file per public page (title, description, canonical address,
 * structured data and the page's text), plus sitemap.xml, robots.txt and llms.txt. Search engines and
 * AI assistants that run no JavaScript then read real content; a browser starts the app over it.
 *   VITE_SITE_URL           public address, default https://veditor.krea.tr
 *   VITE_GSC_VERIFICATION   optional Google Search Console "HTML tag" code
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(root, 'dist'), tmp = join(root, 'node_modules/.prerender');
const site = (process.env.VITE_SITE_URL || 'https://veditor.krea.tr').replace(/\/+$/, '');
await build({ root, logLevel: 'error', build: { ssr: 'src/app/prerender.tsx', outDir: tmp, emptyOutDir: true, copyPublicDir: false } });
const { PAGES, FAQ, GUIDE, KREA, TEMPLATES, html } = await import(pathToFileURL(join(tmp, 'prerender.js')).href);
rmSync(tmp, { recursive: true, force: true });

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const url = (p) => site + (p === '/' ? '/' : p);
const org = { '@type': 'Organization', '@id': `${KREA.site}#organization`, name: KREA.name, url: KREA.site, email: KREA.email };
const jsonLd = (p) => {
  const page = { '@type': 'WebPage', '@id': url(p.path), url: url(p.path), name: p.title, description: p.description, inLanguage: p.lang, publisher: { '@id': org['@id'] } };
  const graph = [page, org];
  if (p.path === '/' || p.path === '/en') {
    graph.push({
      '@type': 'WebApplication', '@id': `${site}/#app`, name: 'Veditor', url: url(p.path), description: p.description, applicationCategory: 'MultimediaApplication', operatingSystem: 'Web', browserRequirements: 'JavaScript, WebGL 2', inLanguage: ['tr', 'en'],
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'TRY' }, image: `${site}/assets/og.png`, publisher: { '@id': org['@id'] },
      featureList: p.lang === 'tr' ? ['50 video şablonu', 'Konuşmadan otomatik altyazı', 'Yeşil perde ve maskeler', 'Hız eğrileri ve ters oynatma', 'Video efektleri ve renk düzenleme', 'Ses efektleri', 'Dikey video oranları'] : ['50 video templates', 'Automatic captions from speech', 'Green screen and masks', 'Speed curves and reverse', 'Video effects and colour grading', 'Audio effects', 'Vertical aspect ratios'],
    });
  }
  if (p.path === '/help') graph.push({ '@type': 'FAQPage', mainEntity: FAQ.tr.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  if (p.path === '/templates') graph.push({ '@type': 'ItemList', numberOfItems: TEMPLATES.length, itemListElement: TEMPLATES.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name[0], description: t.about[0] })) });
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
};
const shell = readFileSync(join(dist, 'index.html'), 'utf8');
const gsc = process.env.VITE_GSC_VERIFICATION?.trim();
for (const p of PAGES) {
  const head = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    `<link rel="canonical" href="${url(p.path)}" />`,
    ...(p.twin ? [[p.lang, p.path], [p.lang === 'tr' ? 'en' : 'tr', p.twin], ['x-default', '/']].map(([l, x]) => `<link rel="alternate" hreflang="${l}" href="${url(x)}" />`) : []),
    ...Object.entries({ 'og:type': 'website', 'og:site_name': 'Veditor', 'og:title': p.title, 'og:description': p.description, 'og:url': url(p.path), 'og:image': `${site}/assets/og.png`, 'og:image:width': '1200', 'og:image:height': '630', 'og:locale': p.lang === 'tr' ? 'tr_TR' : 'en_US' }).map(([k, v]) => `<meta property="${k}" content="${esc(v)}" />`),
    '<meta name="twitter:card" content="summary_large_image" />',
    ...(gsc ? [`<meta name="google-site-verification" content="${esc(gsc)}" />`] : []),
    `<script type="application/ld+json">${jsonLd(p)}</script>`,
  ].join('\n    ');
  const out = shell.replace(/<html lang="[^"]*">/, `<html lang="${p.lang}">`).replace(/<title>[\s\S]*?<\/title>/, () => head).replace('<div id="root"></div>', () => `<div id="root"><div class="dark bg-background text-foreground h-dvh">${html(p)}</div></div>`);
  if (!out.includes('rel="canonical"') || !out.includes('<h1')) throw new Error(`prerender: index.html no longer has the parts ${p.path} is written into`);
  writeFileSync(join(dist, p.path === '/' ? 'index.html' : `${p.path.slice(1)}.html`), out);
}
const day = new Date().toISOString().slice(0, 10);
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${PAGES.map((p) => `  <url><loc>${url(p.path)}</loc><lastmod>${day}</lastmod>${p.twin ? [['tr', '/'], ['en', '/en']].map(([l, x]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url(x)}"/>`).join('') : ''}</url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`);
const guide = (l) => GUIDE[l].map(([t, b]) => `### ${t}\n\n${b}`).join('\n\n'), faq = (l) => FAQ[l].map(([q, a]) => `- **${q}** ${a}`).join('\n');
const en = PAGES.find((p) => p.path === '/en');
writeFileSync(join(dist, 'llms.txt'), `# Veditor

> ${en.description} Made by KREA Makina (Türkiye) as an example of its software capability. Interface in Turkish and English.

Veditor runs entirely in the browser: editing, automatic captions (Whisper, on the device) and export need no upload. The one exception is a video format the browser cannot open, which may be sent to Veditor's server for conversion.

## Pages

${PAGES.map((p) => `- [${p.title}](${url(p.path)}): ${p.description}`).join('\n')}
- [Full guide and template list as text](${site}/llms-full.txt)

## Contact

- KREA Makina: ${KREA.site}
- Email: ${KREA.email}
`);
writeFileSync(join(dist, 'llms-full.txt'), `# Veditor – full guide\n\n${en.description}\n\n## Guide\n\n${guide('en')}\n\n## Questions\n\n${faq('en')}\n\n## Templates (${TEMPLATES.length})\n\n${TEMPLATES.map((t) => `- ${t.name[1]} (${t.ratio.join(':')}, ${t.shots.length} shots, ${Math.round(t.shots.reduce((s, x) => s + x.seconds, 0))} s): ${t.about[1]}`).join('\n')}\n\n# Veditor – Türkçe rehber\n\n${guide('tr')}\n\n## Sorular\n\n${faq('tr')}\n\nKREA Makina: ${KREA.site} · ${KREA.email}\n`);
console.log(`✓ prerendered ${PAGES.length} pages, sitemap.xml, robots.txt, llms.txt for ${site}`);
