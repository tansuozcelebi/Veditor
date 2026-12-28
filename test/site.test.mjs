// The introduction, help and about, templates, automatic captions and the static pages for search
// engines – on a desktop and on a phone, against the production build.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium, devices } from './browser.mjs';

const root = new URL('../', import.meta.url).pathname, dist = join(root, 'dist'), fixtures = join(root, 'test/fixtures');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.txt': 'text/plain', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json' };
// the same rules as public/.htaccess: a file, then <path>.html, then the app
const server = http.createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = [join(dist, path), join(dist, `${path.replace(/\/$/, '')}.html`), join(dist, 'index.html')].find((f) => existsSync(f) && extname(f));
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0, total = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${info ? ' — ' + info : ''}`); };
const J = JSON.stringify;
const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const open = async (options) => {
  const page = await (await browser.newContext({ locale: 'tr-TR', ...options })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return page;
};
const ready = (page) => page.waitForFunction(() => window.veditor?.store);
const fitsScreen = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5; }, sel);

/** The whole tour, forward with the button; every card must be on screen and explain something visible. */
async function walk(page) {
  const bad = [], seen = [];
  for (;;) {
    await page.waitForTimeout(260);
    const s = await page.evaluate(() => { const c = document.querySelector('#tour [data-step]'), ring = document.querySelector('#tour .ring-2'); return { step: c.dataset.step, ring: !!ring, raw: /^tour\./.test(c.querySelector('p').textContent) }; });
    seen.push(s.step);
    if (!(await fitsScreen(page, '#tour [data-step]')) || s.raw || (s.step !== 'welcome' && !s.ring)) bad.push(s);
    if (s.step === 'end') break;
    await page.click('#btnTourNext');
  }
  await page.click('#btnTourNext');
  return { bad, n: seen.length, closed: (await page.locator('#tour').count()) === 0 };
}

async function desktop() {
  const page = await open({ viewport: { width: 1600, height: 950 }, firstVisit: true });
  await page.goto(base); await ready(page);
  await page.waitForSelector('#tour');
  await page.click('[data-tour-dot="5"]');
  const jumped = await page.getAttribute('#tour [data-step]', 'data-step');
  await page.keyboard.press('ArrowLeft');
  const back = await page.getAttribute('#tour [data-step]', 'data-step');
  await page.click('#btnTourSkip');
  const gone = (await page.locator('#tour').count()) === 0;
  await page.reload(); await ready(page); await page.waitForTimeout(500);
  check('the tour greets a first visit, jumps to any step, can be skipped, and does not come back', jumped === 'inspector' && back === 'preview' && gone && (await page.locator('#tour').count()) === 0, J({ jumped, back, gone }));
  await page.click('#btnHelp');
  await page.click('[data-help-tab=about]');
  const about = await page.textContent('#helpDialog [data-testid=about]');
  const links = await page.$$eval('#helpDialog [data-testid=about] a', (a) => a.map((x) => x.href));
  await page.click('[data-help-tab=keys]');
  const keys = await page.locator('#helpDialog kbd').count();
  check('Help has the guide, the shortcuts and About with KREA’s site and email', /KREA’nın gelişmiş yazılım gücü için bir örnektir\. Ürünlerimiz için web sitemize bakınız\./.test(about) && links.some((l) => l.startsWith('https://www.kreamakina.com')) && links.some((l) => l.startsWith('mailto:sales@kreamakina.com')) && keys > 15, J({ links, keys }));
  await page.click('#btnStartTour');
  const tour = await walk(page);
  check('the tour starts again from Help, and every step stays on screen beside what it explains', !tour.bad.length && tour.n === 9 && tour.closed, J(tour));

  // ---- templates ----
  await page.click('nav a[href="/templates"]');
  await page.waitForSelector('#templateGrid');
  const cards = await page.locator('[data-template]').count();
  await page.waitForFunction(() => document.querySelectorAll('#templateGrid img').length > 5);
  await page.click('[data-category=business]');
  const business = await page.locator('[data-template]').count();
  await page.fill('#templateSearch', 'fabrika');
  const found = await page.$$eval('[data-template]', (x) => x.map((e) => e.dataset.template));
  check('fifty templates, by category and by search', cards === 50 && business === 12 && J(found) === '["factory-tour"]', J({ cards, business, found }));
  await page.click('[data-template=factory-tour]');
  await page.setInputFiles('#templateFilesInput', [join(fixtures, 'clipA.webm'), join(fixtures, 'logo.png')]);
  await page.waitForFunction(() => /^2\//.test(document.getElementById('templateFilled').textContent), null, { timeout: 20000 });
  await page.fill('[data-template-text="0"]', 'KREA ÜRETİM');
  await page.waitForTimeout(600);
  const moving = await page.evaluate(async () => { const c = document.querySelector('#templateStage canvas'); const h = () => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 997) s = (s * 31 + d[i]) | 0; return s; }; const a = h(); await new Promise((r) => setTimeout(r, 500)); return a !== h(); });
  await page.click('#btnTemplateCreate');
  const made = await page.evaluate(() => { const { store } = window.veditor, p = store.project; const media = p.clips.filter((c) => c.kind === 'media').sort((a, b) => a.start - b.start); return { size: [p.width, p.height], shots: media.length, linked: media.every((c) => store.media.has(c.mediaId)), gapless: media.every((c, i) => !i || Math.abs(c.start - media[i - 1].start - media[i - 1].duration) < 1e-6), text: p.clips.some((c) => c.text === 'KREA ÜRETİM'), dialog: !!document.getElementById('templatesDialog') }; });
  await page.evaluate(() => window.veditor.store.undo());
  const undone = await page.evaluate(() => window.veditor.store.project.clips.length);
  check('a template with two files and a new text becomes a full project, and one undo takes it back', moving && J(made.size) === '[1920,1080]' && made.shots === 6 && made.linked && made.gapless && made.text && !made.dialog && undone === 0, J({ moving, made, undone }));

  // every template, built with a short video and a picture, and drawn
  const all = await page.evaluate(() => {
    const { store, player, templates: { TEMPLATES, buildTemplate } } = window.veditor;
    const vid = [...store.media.values()].find((m) => m.kind === 'video'), img = [...store.media.values()].find((m) => m.kind === 'image');
    const bad = [];
    for (const t of TEMPLATES) for (const lang of [0, 1]) {
      const p = buildTemplate(t, t.shots.map((_, i) => (i === 1 ? { mediaId: vid.id, from: vid.duration - 0.4 } : i === 0 ? { mediaId: img.id, from: 0 } : null)), store.media, t.texts.map((x) => x.text[lang]), t.id);
      const pics = p.clips.filter((c) => c.kind === 'media').sort((a, b) => a.start - b.start), texts = p.clips.filter((c) => c.kind === 'text'), end = pics.at(-1).start + pics.at(-1).duration;
      const say = (why) => bad.push(`${t.id}/${lang}: ${why}`);
      if (pics.length !== t.shots.length) say('shots');
      if (texts.length !== t.texts.length || texts.some((c) => c.start < 0 || c.start + c.duration > end + 1e-6 || c.duration <= 0.2)) say('text times');
      if (pics.some((c, i) => i && Math.abs(c.start - pics[i - 1].start - pics[i - 1].duration) > 1e-6)) say('gap');
      const v = pics[1]; if (v && (v.offset < 0 || v.offset + v.duration * v.speed > vid.duration + 0.02)) say('reads past the video');
      // texts of one track would hide each other only if they sat on the same spot at the same time
      for (const a of texts) for (const b of texts) if (a !== b && a.y === b.y && a.start < b.start + b.duration - 1e-6 && b.start < a.start + a.duration - 1e-6) say('texts on top of each other');
      store.project = p; player._syncNodes();
      for (const c of texts) { const f = player.clipFrame(c, c.start + c.duration * 0.6); if (!f || f.x < 0 || f.x + f.w > p.width || f.y < 0 || f.y + f.h > p.height) say(`“${c.text}” does not fit`); }
      // drawn with the picture alone: a video would need time to seek to every one of these moments
      if (lang) continue;
      const q = buildTemplate(t, t.shots.map(() => ({ mediaId: img.id, from: 0 })), store.media, t.texts.map(() => ''), t.id);
      const k = 360 / Math.max(q.width, q.height); q.width = Math.round(q.width * k); q.height = Math.round(q.height * k);
      store.project = q; player._syncNodes();
      let at = 0;
      { player.render(0); const d = player.ctx2d.getImageData(0, 0, q.width, q.height).data; let lit = 0; for (let i = 0; i < d.length; i += 40) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++; if (lit < d.length / 40 * 0.05) say('starts with a black frame'); }
      for (const shot of t.shots) {
        player.render(at + shot.seconds * 0.75); at += shot.seconds;
        const d = player.ctx2d.getImageData(0, 0, q.width, q.height).data; let lit = 0, n = 0;
        for (let i = 0; i < d.length; i += 40, n++) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
        if (lit < n * 0.05) say(`shot ending at ${at.toFixed(1)} is black`);
      }
    }
    return [...new Set(bad)];
  });
  check('all fifty templates build in both languages: no gaps, texts fit the frame, nothing reads past a short video', !all.length, J(all.slice(0, 12)) + (all.length > 12 ? ` +${all.length - 12}` : ''));

  // ---- automatic captions, with a stand-in for the speech model ----
  const lines = await page.evaluate(() => {
    const { wordsToLines, splitAtPauses } = window.veditor.captioning;
    const w = (text, start, end) => ({ text, start, end });
    const d = new Float32Array(16000 * 60).fill(0.3); d.fill(0, 16000 * 25, 16000 * 25.4);
    return { l: wordsToLines([w(' Merhaba', 1, 1.4), w(' dünya.', 1.5, 2), w(' Bugün', 2.1, 2.5), w(' hava', 4, 4.4), w(' güzel', 4.4, 4.9), w(' (Müzik', 9, 9.5), w(' sesi)', 9.5, 10)]), cuts: splitAtPauses(d).map(([a, b]) => [a / 16000, b / 16000]) };
  });
  check('captions: lines break at sentences and pauses, noises are left out, long sound is cut at a pause',
    J(lines.l.map((x) => x.text)) === J(['Merhaba dünya.', 'Bugün', 'hava güzel']) && lines.l[0].end <= lines.l[1].start && J(lines.l[0].wordTimes) === '[0,0.5]' && lines.cuts[0][1] > 25 && lines.cuts[0][1] < 25.4 && lines.cuts.at(-1)[1] === 60 && lines.cuts.every(([a, b]) => b - a <= 28.01), J(lines));
  await page.evaluate(() => {
    const V = window.veditor, { store } = V, m = [...store.media.values()].find((x) => x.kind === 'video');
    store.project.clips = []; const c = V.addMediaToTimeline(m.id, { time: 2 }); store.setSpeed(c.id, 2);
    window.heard = [];
    V.captioning.recogniser.current = { load: async (model, _s, p) => { window.heard.push(model); p?.(0.5); }, words: async (d, lang) => { window.heard.push([Math.round(d.length / 16000), lang]); return [{ text: ' Bir', start: 1, end: 1.4 }, { text: ' iki', start: 2, end: 2.4 }]; } };
  });
  await page.click('#btnAutoCaptions');
  await page.selectOption('#ccLanguage', 'de');
  await page.click('#btnRunCaptions');
  await page.waitForFunction(() => window.veditor.store.project.clips.some((c) => c.kind === 'text'));
  const cc = await page.evaluate(() => { const c = window.veditor.store.project.clips.find((x) => x.kind === 'text'); return { heard: window.heard, start: c.start, text: c.text, words: c.wordTimes, loop: c.animLoop, open: !!document.getElementById('autoCaptionDialog') }; });
  check('captions land where the words are said, through the clip’s speed, and as karaoke', J(cc.heard) === J(['small', [6, 'de']]) && Math.abs(cc.start - 2.5) < 0.05 && cc.text === 'Bir iki' && Math.abs(cc.words[1] - 0.5) < 0.05 && cc.loop === 'karaoke' && !cc.open, J(cc));
  // English address
  const en = await open({ viewport: { width: 1200, height: 800 } });
  await en.goto(base + '/en'); await ready(en);
  check('/en opens the editor in English', await en.evaluate(() => document.documentElement.lang === 'en' && /Free Online Video Editor/.test(document.title) && document.getElementById('btnTemplates').textContent.includes('Templates')));
  await en.context().close(); await page.context().close();
}

async function phone() {
  const page = await open({ ...devices['Pixel 7'], firstVisit: true });
  await page.goto(base); await ready(page); await page.waitForSelector('#tour');
  const tour = await walk(page);
  check('phone: the tour fits and shows each panel it talks about', !tour.bad.length && tour.closed, J(tour));
  const wide = [];
  const overflow = async (name) => { const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (w > 0) wide.push(name); };
  await overflow('editor');
  await page.tap('#btnTemplates');
  await page.waitForFunction(() => document.querySelectorAll('#templateGrid img').length > 2);
  await overflow('templates'); const grid = await fitsScreen(page, '#templatesDialog');
  await page.tap('[data-template=hook-reel]');
  await page.setInputFiles('#templateFilesInput', [join(fixtures, 'logo.png')]);
  await page.waitForFunction(() => !document.getElementById('btnTemplateCreate').disabled, null, { timeout: 20000 });
  const button = (await fitsScreen(page, '#btnTemplateCreate')) && await page.evaluate(() => { const c = document.querySelector('#templateStage canvas').getBoundingClientRect(), s = document.querySelector('#templateStage').getBoundingClientRect(); return c.height > 100 && c.top >= s.top && c.bottom <= s.bottom; });
  await page.tap('#btnTemplateCreate');
  await page.waitForFunction(() => window.veditor.store.project.clips.length > 5);
  const vertical = await page.evaluate(() => [window.veditor.store.project.width, window.veditor.store.project.height]);
  check('phone: a template becomes a vertical video in a few taps', grid && button && J(vertical) === '[1080,1920]' && !wide.length, J({ grid, button, vertical, wide }));
  await page.tap('#btnHelp'); await page.waitForSelector('#helpDialog');
  const help = await fitsScreen(page, '#helpDialog'); await overflow('help'); await page.keyboard.press('Escape');
  await page.tap('nav a[href="/about"]'); await page.waitForSelector('[data-testid=about]'); await overflow('about');
  check('phone: help and about fit', help && !wide.length, J({ help, wide }));
  await page.context().close();
}

async function pages() {
  const get = async (p) => (await fetch(base + p)).text();
  const bad = [], titles = new Set();
  for (const [p, lang, says] of [['/', 'tr', 'Otomatik altyazı'], ['/en', 'en', 'Automatic captions'], ['/templates', 'tr', 'Fabrika Turu'], ['/help', 'tr', 'Yeşil perde'], ['/about', 'tr', 'sales@kreamakina.com'], ['/player', 'tr', 'IPTV']]) {
    const h = await get(p), one = (re) => h.match(re)?.[1] ?? '';
    const title = one(/<title>([^<]*)/), desc = one(/name="description" content="([^"]*)/), canon = one(/rel="canonical" href="([^"]*)/);
    titles.add(title);
    let ld = null; try { ld = JSON.parse(one(/ld\+json">([\s\S]*?)<\/script>/)); } catch { /* reported below */ }
    if (!title || title.length > 70 || desc.length < 70 || desc.length > 170 || canon !== 'https://veditor.krea.tr' + p || !h.includes(`<html lang="${lang}"`) || !h.includes(says) || !ld?.['@graph']?.length || (h.match(/<h1/g) || []).length !== 1) bad.push([p, title.length, desc.length, canon]);
  }
  const map = await get('/sitemap.xml'), robots = await get('/robots.txt'), llms = await get('/llms.txt'), full = await get('/llms-full.txt');
  check('static pages: own title, description, address, language, one heading, text and valid structured data', !bad.length && titles.size === 6, J(bad));
  check('sitemap, robots and llms.txt are real files', (map.match(/<loc>/g) || []).length === 6 && /Sitemap: https:\/\/veditor\.krea\.tr\/sitemap\.xml/.test(robots) && llms.startsWith('# Veditor') && (full.match(/shots, /g) || []).length === 50, J({ map: map.length, robots: robots.length, llms: llms.length }));
  for (const f of ['assets/og.png', 'assets/icon-192.png', 'assets/icon-512.png', 'site.webmanifest', 'ort/ort-wasm-simd-threaded.jsep.wasm']) if (!existsSync(join(dist, f))) check(`${f} is in the build`, false);
}
const run = async (name, fn) => { try { await fn(); } catch (e) { check(`${name} crashed: ${e.message.split('\n').slice(0, 3).join(' ')}`, false); } };
await Promise.all([run('desktop', desktop), run('phone', phone), run('pages', pages)]);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close(); server.close();
console.log(`${total - failed}/${total} checks passed`);
process.exit(failed ? 1 : 0);
