// The globe, radio, card layout and start-up settings of the live-TV page, and – first of all – that a
// recording opened in the editor never costs the user a project or the recording itself.
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, join } from 'node:path';
import { chromium, devices } from './browser.mjs';

const root = new URL('../', import.meta.url).pathname, fixtures = join(root, 'test/fixtures'), dist = join(root, 'dist'), out = join(root, 'test/output');
mkdirSync(out, { recursive: true });
if (!existsSync(join(fixtures, 'clipA.webm'))) spawnSync(process.execPath, [join(root, 'test/gen-fixtures.mjs')], { stdio: 'inherit' });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.webm': 'video/webm', '.wav': 'audio/wav', '.json': 'application/json', '.m3u': 'application/x-mpegurl', '.wasm': 'application/wasm' };
const station = (n, cc, extra = {}) => ({ stationuuid: `s${n}`, name: `Radyo ${n}`, url: '', url_resolved: `https://radio.test/${n}`, favicon: '', tags: 'pop', countrycode: cc, language: 'turkish', codec: 'MP3', bitrate: 128, geo_lat: null, geo_long: null, ...extra });
const asked = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname);
  if (p === '/radio/json/stations/search') {
    asked.push(u.search);
    const list = u.searchParams.get('countrycode') === 'TR'
      ? [station(1, 'TR', { geo_lat: 41, geo_long: 29 }), station(2, 'TR'), station(3, 'TR')]
      : [station(1, 'TR', { geo_lat: 41, geo_long: 29 }), station(9, 'GB')];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(list)); return;
  }
  let f = p.startsWith('/iptv/') ? join(fixtures, p.slice(1)) : p.startsWith('/media/') ? join(fixtures, p.slice(7)) : join(dist, p);
  try { if (p === '/' || !statSync(f).isFile()) throw new Error(); } catch { f = join(dist, 'index.html'); }
  res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const tv = `${base}/player?playlist=/iptv/index.m3u&api=/iptv/api`, tvRadio = `${tv}&radio=/radio`;

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };
const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (options) => {
  const ctx = await browser.newContext({ locale: 'tr-TR', reducedMotion: 'reduce', ...options });
  await ctx.route('https://radio.test/**', (r) => r.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(join(fixtures, 'tone.wav')) }));
  // refused only after a moment, as a real host would: a lookup that fails at once never gets to say it is connecting
  await ctx.route('https://stream.invalid/**', async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.abort().catch(() => {}); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page };
};
const rows = (page) => page.waitForSelector('#channelList .channel-row', { timeout: 60000 });
const status = (page, s) => page.waitForFunction((want) => document.getElementById('playerStatus')?.dataset.status === want, s, { timeout: 40000 });
const record = async (page) => {
  await page.click('.channel-row[data-index="0"]');
  await status(page, 'playing');
  await page.click('#btnRecord');
  await page.waitForSelector('#recBadge');
  await page.waitForTimeout(2200);
  await page.click('#btnRecord');
  await page.waitForSelector('#btnRecToEditor', { timeout: 60000 });
};
const project = (page) => page.evaluate(() => { const { store } = window.veditor; return { name: store.project.name, clips: store.project.clips.map((c) => ({ n: c.name, k: c.kind, s: +c.start.toFixed(2), d: +c.duration.toFixed(2), ok: c.kind !== 'media' || store.media.has(c.mediaId) })), media: store.media.size }; });
const inEditor = async (page) => { await page.waitForURL('**/video-editor', { timeout: 60000 }); await page.waitForFunction(() => window.veditor?.store); };

// ---------- nothing is lost on the way into the editor ----------
try {
  const { ctx, page } = await open({ viewport: { width: 1400, height: 900 } });
  await page.goto(base + '/video-editor');
  await page.waitForFunction(() => window.veditor?.store);
  await page.setInputFiles('#fileInput', join(fixtures, 'clipB.webm'));
  await page.waitForFunction(() => [...window.veditor.store.media.values()].some((m) => !m.analyzing), null, { timeout: 30000 });
  await page.evaluate(() => { const { store, addMediaToTimeline, addTextClip } = window.veditor; addMediaToTimeline([...store.media.keys()][0], { time: 0 }); addTextClip(1, 'EMEK'); store.project.name = 'Emek'; store.changed('name'); });
  await page.waitForSelector('#autosaveStatus[data-state=saved]', { timeout: 15000 });

  // the reported loss: the tab is reloaded, and the editor is not visited before recording
  await page.goto(tv); await rows(page);
  await record(page);
  await page.click('#btnRecToEditor');
  await page.waitForSelector('#btnHandoffAdd');
  const asks = await page.textContent('#openInEditor');
  await page.click('#btnHandoffAdd');
  await inEditor(page);
  const added = await project(page);
  const rec = added.clips.at(-1), before = Math.max(...added.clips.slice(0, -1).map((c) => c.s + c.d));
  check('a recording joins the project saved before a reload, after its last clip',
    /Emek/.test(asks) && added.name === 'Emek' && added.clips.length === 3 && added.media === 2 && added.clips.every((c) => c.ok) && /Haber 1/.test(rec.n) && Math.abs(rec.s - before) < 0.05 && rec.d > 1.5,
    JSON.stringify(added));

  // straight after a reload it is all still there
  await page.reload();
  await page.waitForSelector('#btnRestoreSession', { timeout: 15000 });
  await page.click('#btnRestoreSession');
  await page.waitForFunction(() => window.veditor.store.project.clips.length === 3, null, { timeout: 30000 });
  check('the joined project was saved, and comes back after another reload', true);

  // a new project instead: the old one goes to the shelf, whole
  await page.goto(tv); await rows(page);
  await page.waitForSelector('#btnRecordings');
  await page.click('#btnRecordings');
  const kept = await page.locator('#recordings [data-recording]').count();
  await page.click('#recordings [data-recording] button:has-text("Editörde aç")');
  await page.waitForSelector('#btnHandoffNew');
  await page.click('#btnHandoffNew');
  await inEditor(page);
  const fresh = await project(page);
  await page.click('#btnKeptProjects');
  const shelf = await page.textContent('#keptProjects [data-kept]');
  await page.click('#keptProjects [data-kept] button:has-text("Aç")');
  await page.waitForFunction(() => window.veditor.store.project.clips.length === 3, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const back = await project(page);
  check('a recording outlives a reload, opens as a new project, and the old project can be reopened from the shelf',
    kept === 1 && fresh.clips.length === 1 && fresh.media === 1 && /Emek/.test(shelf) && back.name === 'Emek' && back.clips.every((c) => c.ok) && back.media === 2, JSON.stringify({ kept, fresh, shelf, back }));

  // starting something else while the restore question is unanswered must not write over the saved project
  await page.waitForSelector('#autosaveStatus[data-state=saved]', { timeout: 15000 });
  await page.reload();
  await page.waitForSelector('#restoreBanner', { timeout: 15000 });
  await page.setInputFiles('#fileInput', join(fixtures, 'clipA.webm'));
  await page.waitForSelector('#autosaveStatus[data-state=saved]', { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.click('#btnKeptProjects');
  const names = await page.locator('#keptProjects [data-kept]').allTextContents();
  check('working on without answering the restore question keeps the earlier project too', names.some((n) => /Emek/.test(n)), JSON.stringify(names));
  await page.keyboard.press('Escape');

  // leaving the page in the middle of a recording
  await page.goto(tv); await rows(page);
  await page.click('.channel-row[data-index="0"]'); await status(page, 'playing');
  await page.click('#btnRecord'); await page.waitForSelector('#recBadge'); await page.waitForTimeout(1500);
  await page.click('a[href="/help"]');
  await page.waitForTimeout(1500);
  await page.goto(tv); await rows(page); await page.waitForSelector('#btnRecordings');
  await page.click('#btnRecordings');
  await page.waitForTimeout(300);
  const after = await page.locator('#recordings [data-recording]').allTextContents();
  check('a recording that is running when the page is left is finished and kept', after.length === 2, JSON.stringify(after));
  await ctx.close();
} catch (e) { check('data safety', false, String(e).slice(0, 400)); }

// ---------- the globe ----------
try {
  const { ctx, page } = await open({ viewport: { width: 1500, height: 900 } });
  await page.goto(tvRadio); await rows(page);
  await page.waitForSelector('#globe[data-ready=true]', { timeout: 60000 });
  const state = () => page.evaluate(() => window.veditorTv.globe.state);
  await page.waitForFunction(() => window.veditorTv.globe.state.points === 7);
  const first = await state();
  const box = await page.locator('#globe canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 20, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(700);
  const turned = await state();
  await page.mouse.wheel(0, -400); await page.waitForTimeout(700);
  const zoomed = await state();
  // a glide still under way must not carry on after a flight, from under the pointer
  await page.mouse.move(box.x + 300, box.y + 400); await page.mouse.down(); await page.mouse.move(box.x + 420, box.y + 400, { steps: 3 }); await page.mouse.up();
  const still = await page.evaluate(async () => { const g = window.veditorTv.globe; g.flyTo(39, 35, 2); const at = () => [g.state.lat, g.state.lng]; await new Promise((r) => setTimeout(r, 50)); const a = at(); await new Promise((r) => setTimeout(r, 600)); const b = at(); return Math.hypot(a[0] - b[0], a[1] - b[1]); });
  check('the globe stands still where a flight ends', still < 0.01, String(still));
  await page.screenshot({ path: join(out, 'globe.png') });
  check('the globe shows TV and radio together, turns under the mouse and zooms with the wheel',
    first.points === 7 && Math.abs(turned.lng - first.lng) > 8 && zoomed.distance < turned.distance - 0.05, JSON.stringify({ first, turned, zoomed }));

  // choosing a country by clicking its land
  await page.evaluate(() => window.veditorTv.globe.flyTo(39, 35, 2));
  await page.waitForTimeout(400);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('#globeCountry');
  await page.waitForFunction(() => /3 radyo/.test(document.getElementById('globeCountry').textContent), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  const chosen = await page.evaluate(() => ({ chip: document.getElementById('globeCountry').textContent, filter: document.getElementById('filterCountry').value, count: document.getElementById('channelCount').textContent }));
  check('clicking a country chooses it: list, filter and the rest of its radio stations follow',
    chosen.filter === 'TR' && /Türkiye/.test(chosen.chip) && /^6/.test(chosen.count) && asked.some((q) => /countrycode=TR/.test(q)), JSON.stringify(chosen));
  await page.screenshot({ path: join(out, 'globe-country.png') });

  // choosing a channel by clicking its point
  const key = await page.evaluate(() => [...document.querySelectorAll('.channel-row')].find((r) => /Haber 1(?! yedek)/.test(r.textContent)).dataset.key);
  const spot = await page.evaluate((k) => window.veditorTv.globe.screenOf(k), key);
  await page.mouse.move(spot.x, spot.y); await page.waitForTimeout(200);
  const tip = await page.textContent('#globeTip').catch(() => null);
  await page.mouse.click(spot.x, spot.y);
  await status(page, 'playing');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('globeLayer')).display === 'none', null, { timeout: 5000 });
  const title = await page.textContent('#playerTitle');
  await page.click('#btnGlobe'); await page.waitForTimeout(300);
  const mini = await page.evaluate(() => { const r = document.getElementById('playerVideo').getBoundingClientRect(); return { w: Math.round(r.width), status: document.getElementById('playerStatus').dataset.status }; });
  check('clicking a point plays that channel in place of the globe; the globe comes back with the picture in the corner',
    /Haber 1/.test(tip ?? '') && /^Haber 1/.test(title) && mini.w === 224 && mini.status === 'playing', JSON.stringify({ tip, title, mini }));

  // radio
  await page.click('[data-kind=radio]'); await page.waitForTimeout(300);
  const radios = await page.locator('.channel-row').allTextContents();
  await page.click('.channel-row[data-index="0"]');
  await status(page, 'playing');
  await page.waitForSelector('#radioStage');
  check('radio stations can be listed by themselves, and play', radios.length === 3 && radios.every((r) => /Radyo/.test(r)), JSON.stringify(radios));
  await page.click('[data-kind=all]');

  // what does not open leaves the globe
  await page.click('#btnGlobe'); await page.click('#globeCountry button'); await page.waitForTimeout(400);
  const full = (await state()).points;
  const said = page.evaluate(() => new Promise((done) => { const look = () => { const el = document.querySelector('#playerLoading [aria-label]'); if (el?.querySelector('[data-letter]')) done(el.getAttribute('aria-label')); else requestAnimationFrame(look); }; setTimeout(() => done(null), 5000); look(); }));
  await page.click('.channel-row:has-text("News 24")');
  const says = await said;
  await page.waitForSelector('#playerError', { timeout: 60000 });
  await page.waitForTimeout(500);
  const gone = (await state()).points;
  await page.click('#btnErrorClose'); await page.waitForTimeout(300);
  const listed = await page.locator('.channel-row:has-text("News 24")').count();
  check('a channel that will not open says it is connecting, then leaves the globe and the list', says === 'Bağlanıyor…' && gone === full - 1 && listed === 0, JSON.stringify({ says, full, gone, listed }));

  // a country chosen on the globe is tried in the background – but a dead connection proves nothing
  await page.evaluate(() => { localStorage.removeItem('veditor.iptv.failed'); });
  let down = true;
  await ctx.route('**/iptv/index.m3u', (r) => (down && r.request().method() === 'HEAD' ? r.abort() : r.continue()));
  const us = async () => {
    await page.reload(); await rows(page); await page.waitForFunction(() => window.veditorTv?.globe.state.points >= 7);
    await page.evaluate(() => window.veditorTv.globe.flyTo(44, -108, 2)); await page.waitForTimeout(300);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForSelector('#globeCountry');
    await page.waitForTimeout(3000);
    const n = await page.locator('.channel-row:has-text("News 24")').count();
    await page.click('#globeCountry button'); await page.waitForTimeout(200);
    return n;
  };
  const offline = await us(); down = false; const online = await us();
  check('a chosen country is tried by itself, and loses its dead channels only when the connection is known to work', offline === 1 && online === 0, JSON.stringify({ offline, online }));

  // cards, and everything as it was left – but adult channels hidden again
  await page.click('[data-layout-pick=cards]'); await page.click('[data-card-size=l]');
  await page.selectOption('#cardColumns', '3'); await page.click('#cardInfo');
  const handle = await page.locator('#panelResize').boundingBox();
  await page.mouse.move(handle.x + 4, 400); await page.mouse.down(); await page.mouse.move(handle.x + 144, 400, { steps: 5 }); await page.mouse.up();
  await page.click('#hideNsfw'); await page.selectOption('#sortSelect', 'name-desc');
  await page.waitForTimeout(400);
  const look = () => page.evaluate(() => { const c = [...document.querySelectorAll('.channel-card')].map((x) => x.getBoundingClientRect()), l = document.getElementById('channelList'); return { cols: l.dataset.columns, layout: l.dataset.layout, sameRow: c.filter((r) => r.top === c[0]?.top).length, panel: document.getElementById('channelPanel')?.offsetWidth, adult: document.getElementById('hideNsfw').getAttribute('aria-checked'), sort: document.getElementById('sortSelect').value, info: document.getElementById('cardInfo').getAttribute('aria-pressed') }; });
  const set = await look();
  await page.screenshot({ path: join(out, 'cards.png') });
  await page.reload(); await rows(page); await page.waitForTimeout(400);
  const again = await look();
  check('cards can be arranged, and every setting is as it was left – except that adult channels are hidden again',
    set.cols === '3' && set.sameRow === 3 && set.adult === 'false' && set.panel >= 480 && JSON.stringify({ ...set, adult: 'true' }) === JSON.stringify(again), JSON.stringify({ set, again }));
  await ctx.close();
} catch (e) { check('globe', false, String(e).slice(0, 400)); }

// ---------- fingers ----------
try {
  const { ctx, page } = await open({ ...devices['Pixel 7'] });
  await page.goto(tvRadio); await rows(page);
  await page.waitForSelector('#globe[data-ready=true]', { timeout: 60000 });
  const cdp = await ctx.newCDPSession(page), state = () => page.evaluate(() => window.veditorTv.globe.state);
  const b = await page.locator('#globe canvas').boundingBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const s0 = await state();
  await touch('touchStart', [[cx, cy]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - i * 15, cy]]); await touch('touchEnd', []);
  await page.waitForTimeout(600);
  const s1 = await state();
  await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - 20 - i * 12, cy], [cx + 20 + i * 12, cy]]); await touch('touchEnd', []);
  await page.waitForTimeout(600);
  const s2 = await state();
  await page.evaluate(() => window.veditorTv.globe.flyTo(47, 2.5, 2)); await page.waitForTimeout(300);
  await page.touchscreen.tap(cx, cy);
  await page.waitForSelector('#globeCountry');
  const chip = await page.textContent('#globeCountry');
  const fits = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, y: scrollY, list: document.getElementById('channelScroller')?.clientHeight }));
  await page.screenshot({ path: join(out, 'globe-phone.png') });
  check('on a phone one finger turns the globe, two pinch it, and a tap chooses', Math.abs(s1.lng - s0.lng) > 5 && s2.distance < s1.distance - 0.2 && !s2.country && /Fran/.test(chip) && fits.list !== 0 && fits.over <= 0 && fits.y === 0, JSON.stringify({ s0, s1, s2, chip, fits }));
  await ctx.close();
} catch (e) { check('phone', false, String(e).slice(0, 400)); }

// ---------- a phone: the menu as an accordion, channels in full screen ----------
for (const iphone of [false, true]) try {
  const { ctx, page } = await open({ ...devices[iphone ? 'iPhone 14' : 'Pixel 7'], defaultBrowserType: undefined, ...(iphone && { reducedMotion: 'no-preference' }) });
  // the iPhone has full screen for a bare <video> only
  if (iphone) await ctx.addInitScript(() => { delete Element.prototype.requestFullscreen; });
  await page.goto(tvRadio); await rows(page); await page.waitForSelector('#globe[data-ready=true]', { timeout: 60000 });
  const look = () => page.evaluate(() => { const h = (id) => Math.round(document.getElementById(id)?.getBoundingClientRect().height ?? 0), r = document.getElementById('playerStage').getBoundingClientRect(); return { stage: h('playerStage'), list: h('channelScroller'), drawer: h('filterBar'), selects: document.querySelectorAll('#filterBar select').length, search: !!document.getElementById('channelSearch'), full: document.getElementById('playerStage').dataset.full, covers: r.x === 0 && r.y === 0 && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight, over: document.documentElement.scrollWidth - innerWidth, title: document.getElementById('playerTitle').textContent }; });
  if (!iphone) {
    const start = await look();
    await page.tap('#btnFilters'); await page.waitForTimeout(200); const filters = await look();
    await page.screenshot({ path: join(out, 'phone-filters.png') });
    await page.tap('#btnChannels'); await page.waitForTimeout(200); const list = await look();
    await page.tap('#btnChannels'); await page.waitForTimeout(200); const none = await look();
    await page.tap('#btnMenu'); await page.waitForTimeout(200); const folded = await look();
    await page.screenshot({ path: join(out, 'phone-folded.png') });
    await page.reload(); await page.waitForSelector('#btnMenu'); await page.waitForTimeout(500); const kept = await look();
    await page.tap('#btnMenu'); await page.waitForTimeout(200); const again = await look();
    check('phone: filters and channels are an accordion, and folding the menu gives its room to the globe',
      start.list > 200 && filters.selects === 5 && !filters.list && filters.stage === start.stage && list.list === start.list && !list.selects
        && !none.list && none.stage > start.stage + 150 && !folded.search && folded.stage > none.stage && kept.stage === folded.stage && again.list > 200
        && [start, filters, folded].every((x) => x.over <= 0), JSON.stringify({ start, filters, none, folded, kept, again }));
  }
  await page.tap('.channel-row[data-index="0"]');
  await status(page, 'playing'); await page.waitForTimeout(500);
  const first = await look();
  await page.screenshot({ path: join(out, `phone-full-${iphone ? 'iphone' : 'android'}.png`) });
  await page.tap('#btnFullNext');
  await page.waitForFunction(() => document.getElementById('playerTitle').textContent === 'Haber 1 yedek'); await status(page, 'playing');
  const next = await look();
  // the buttons go away by themselves; a tap brings them back without pausing
  await page.waitForSelector('#fullControls[data-visible=false]', { timeout: 8000 });
  await page.touchscreen.tap(200, 250); await page.waitForTimeout(200);
  const woke = await page.evaluate(() => ({ shown: document.getElementById('fullControls').dataset.visible, paused: document.getElementById('playerVideo').paused }));
  await page.tap('#btnFullPrev');
  await page.waitForFunction(() => document.getElementById('playerTitle').textContent === 'Haber 1'); const prev = await look();
  await page.tap('#btnFullExit'); await page.waitForTimeout(500);
  const left = await look();
  check(`phone${iphone ? ' without element full screen' : ''}: a picked channel opens in full screen, where previous and next work`,
    first.full === 'true' && first.covers && next.full === 'true' && next.covers && prev.full === 'true' && woke.shown === 'true' && !woke.paused && left.full === 'false' && left.stage < 400,
    JSON.stringify({ first, next, woke, prev, left }));
  if (!iphone) {
    await page.tap('#btnFilters'); await page.tap('#openFull'); await page.tap('#btnFilters'); await page.waitForTimeout(200);
    await page.tap('.channel-row[data-index="1"]'); await page.waitForTimeout(600);
    check('phone: opening in full screen can be turned off', (await look()).full === 'false');
  }
  await ctx.close();
} catch (e) { check(`phone menu and full screen${iphone ? ' (iPhone)' : ''}`, false, String(e).slice(0, 400)); }

check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 400));
await browser.close(); server.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
