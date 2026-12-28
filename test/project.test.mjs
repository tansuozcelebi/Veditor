// Project files that carry their media and open where they were left, captions from a sound file, and
// song lyrics – against the production build, each "device" being a browser profile of its own.
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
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
const out = join(root, 'test/output'); mkdirSync(out, { recursive: true });
const near = (a, b, by = 0.05) => Math.abs(a - b) <= by;
// 12 s of tone as an mp3
const mp3 = join(out, 'song.mp3');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=12', '-b:a', '64k', mp3]);
// any font will do; the name must not be one the system has
const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'].find(existsSync);
if (font) copyFileSync(font, join(out, 'Benim Yazim.ttf'));

const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const device = async ({ profile, ...more } = {}) => {
  const options = { locale: 'tr-TR', viewport: { width: 1500, height: 900 }, acceptDownloads: true, ...more };
  // a private window keeps stored files as references to the originals; a normal profile, as people use, copies them
  const ctx = profile ? await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'veditor-')), { channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'], ...options }) : await browser.newContext(options);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => void d.accept());
  await page.goto(base + '/'); await page.waitForFunction(() => window.veditor?.store);
  return page;
};
const imported = (page, n) => page.waitForFunction((k) => { const m = [...window.veditor.store.media.values()]; return m.length === k && m.every((x) => !x.analyzing); }, n);
const save = async (page, button, name) => {
  await page.click('#btnSaveProject');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  const path = join(out, name); await d.saveAs(path);
  return { path, suggested: d.suggestedFilename() };
};
/** Everything that makes up "where I left off", with media by name because their ids are new on each device. */
const state = (page) => page.evaluate(() => {
  const { store, player, tl } = window.veditor, name = (id) => store.media.get(id)?.name ?? null;
  return {
    name: store.project.name, clips: store.project.clips.map(({ mediaId, ...c }) => ({ ...c, media: name(mediaId) })), tracks: store.project.tracks, markers: store.project.markers,
    media: [...store.media.values()].map((m) => [m.name, m.size]),
    time: player.currentTime, pps: Math.round(tl.pps * 100) / 100, scroll: Math.round(tl.els.body.scrollLeft), selected: [...store.selection.clipIds],
    program: store.programMarks, source: [...store.sourceMarks].map(([id, m]) => [name(id), m]), shown: name(document.querySelector('.media-card.selected')?.dataset.id),
    font: [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Benim Yazim' && f.status === 'loaded'),
  };
});
const readable = (page) => page.evaluate(async () => { for (const m of window.veditor.store.media.values()) { const b = await m.file.arrayBuffer(); if (b.byteLength !== m.size) return false; } return true; });

async function projects() {
  const page = await device();
  await page.setInputFiles('#fileInput', [join(fixtures, 'clipA.webm'), join(fixtures, 'logo.png')]); await imported(page, 2);
  await page.setInputFiles('#audioFileInput', mp3); await imported(page, 3);
  await page.evaluate(() => {
    const V = window.veditor, { store, player, tl } = V, id = (n) => [...store.media.values()].find((m) => m.name === n).id;
    store.project.name = 'Tatil: 1/2'; store.changed('project-name');
    V.addMediaToTimeline(id('clipA.webm'), { time: 1 });
    const song = V.addMediaToTimeline(id('song.mp3'), { time: 0 });
    store.updateClip(song.id, { volume: 0.4 });
    // a clip that was converted on import: the library keeps the name the user knows, the file has the converter's
    store.media.get(id('clipA.webm')).name = 'telefon.mov';
    store.addMarker(3);
    store.setProgramMark('in', 2); store.setProgramMark('out', 5); store.setSourceMark(id('song.mp3'), 'in', 4);
    store.selectClips([V.addTextClip(2, 'Merhaba').id]);
    tl.zoomBy(3); player.seek(3.4); tl.els.body.scrollLeft = 120;
  });
  if (font) { await page.setInputFiles('input[accept*=".ttf"]', join(out, 'Benim Yazim.ttf')); await page.waitForFunction(() => window.veditor.store.project.clips.some((c) => c.fontFamily === 'Benim Yazim')); }
  await page.click('.media-card[data-id]:has-text("song.mp3")');
  await page.evaluate(() => { const { store } = window.veditor; store.selectClips([store.project.clips.find((c) => c.kind === 'text').id]); });
  await page.waitForTimeout(300);
  const before = await state(page);
  const full = await save(page, '#btnSaveFull', 'tatil.veditor');

  const other = await device({ profile: true });
  await other.setInputFiles('#projectFileInput', full.path);
  await imported(other, 3); await other.waitForFunction(() => window.veditor.store.project.clips.length === 3); await other.waitForTimeout(500);
  const after = await state(other);
  const diff = Object.keys(before).filter((k) => J(before[k]) !== J(after[k])).map((k) => [k, before[k], after[k]]);
  check('a saved project opens on another device with its media, exactly where it was left',
    !diff.length && full.suggested === 'Tatil_ 1_2.veditor' && before.time === 3.4 && before.clips.length === 3 && before.shown === 'song.mp3' && before.scroll > 0 && (!font || before.font), J(diff.length ? diff : { time: after.time, pps: after.pps, media: after.media }).slice(0, 900));
  // the file is saved over: what is open must not depend on it
  writeFileSync(full.path, 'gone');
  const alive = await readable(other);
  const again = await save(other, '#btnSaveFull', 'tatil2.veditor');
  const third = await device();
  await third.setInputFiles('#projectFileInput', again.path); await imported(third, 3); await third.waitForTimeout(300);
  check('it can be saved over its own file and opened once more', alive && J((await state(third)).clips) === J(before.clips) && await readable(third), J({ alive }));

  // a cut-off download is refused, and nothing is replaced
  const half = join(out, 'yarim.veditor'); copyFileSync(again.path, half); truncateSync(half, 40000);
  await third.setInputFiles('#projectFileInput', half);
  await third.waitForSelector('text=Proje dosyası eksik');
  const kept = (await state(third)).clips.length;
  // opening another project puts the open one on the shelf
  await third.setInputFiles('#projectFileInput', again.path);
  await third.waitForSelector('#btnKeptProjects', { timeout: 20000 });
  check('an incomplete file replaces nothing, and an open project goes to the shelf when another is opened', kept === 3);

  // the light file: media still in this browser are found, elsewhere they are asked for
  const light = await save(page, '#btnSaveLight', 'tatil.json');
  await page.waitForFunction(() => window.veditor.store.media.size === 3); await page.waitForTimeout(1500); // auto-saved
  await page.goto(base + '/about'); await page.goto(base + '/'); await page.waitForSelector('#btnRestoreSession');
  await page.setInputFiles('#projectFileInput', light.path);
  await page.waitForFunction(() => document.querySelectorAll('#openProjectDialog [data-found=true]').length === 3, null, { timeout: 10000 });
  await page.click('#btnLoadProject'); await imported(page, 3); await page.waitForTimeout(400);
  const lit = await state(page);
  const fourth = await device();
  await fourth.setInputFiles('#projectFileInput', light.path); await fourth.waitForSelector('#openProjectDialog');
  const missing = await fourth.locator('#openProjectDialog [data-found=false]').count();
  await fourth.setInputFiles('#relinkInput', [mp3, join(fixtures, 'logo.png')]);
  await fourth.waitForFunction(() => document.querySelectorAll('#openProjectDialog [data-found=true]').length === 2);
  await fourth.keyboard.press('Escape');
  check('the light file finds its media in this browser, and asks for them elsewhere', lit.clips.length === 3 && near(lit.time, 3.4) && missing === 3, J({ n: lit.clips.length, t: lit.time, missing }));

  // auto-save brings back the place as well
  await other.evaluate(() => { window.veditor.player.seek(4.2); window.veditor.store.changed('x'); }); await other.waitForTimeout(1800);
  await other.reload(); await other.click('#btnRestoreSession'); await imported(other, 3); await other.waitForTimeout(500);
  const back = await state(other);
  check('the restored session is where it was left, converted files included', near(back.time, 4.2) && back.clips.length === 3 && back.pps === before.pps && (!font || back.font), J({ t: back.time, n: back.clips.length, pps: back.pps, font: back.font }));
  for (const p of [page, other, third, fourth]) await p.context().close();
}

async function captions() {
  const page = await device();
  await page.setInputFiles('#audioFileInput', mp3); await imported(page, 1);
  await page.evaluate(() => {
    window.veditor.captioning.recogniser.current = { load: async () => {}, words: async (d) => { window.heard = d.length / 16000; return window.say ?? [{ text: ' Bir', start: 1, end: 1.4 }, { text: ' iki', start: 2, end: 2.4 }]; } };
  });
  const texts = () => page.evaluate(() => window.veditor.store.project.clips.filter((c) => c.kind === 'text').sort((a, b) => a.start - b.start).map((c) => ({ text: c.text, start: +c.start.toFixed(2), end: +(c.start + c.duration).toFixed(2), words: c.wordTimes })));
  const clear = () => page.evaluate(() => { const { store } = window.veditor; store.removeClips(store.project.clips.filter((c) => c.kind === 'text').map((c) => c.id)); });
  // an mp3 that is only in the library
  await page.click('#btnAutoCaptions');
  const offered = await page.evaluate(() => { const s = document.getElementById('ccScope'); return s.selectedOptions[0].textContent; });
  await page.click('#btnRunCaptions'); await page.waitForSelector('#autoCaptionDialog', { state: 'detached' });
  const cc = await texts(), heard = await page.evaluate(() => [window.heard, window.veditor.store.project.clips.filter((c) => c.kind === 'media').length]);
  check('captions are written from an mp3 that was only in the library', offered.includes('song.mp3') && near(heard[0], 12, 0.2) && heard[1] === 1 && cc.length === 1 && near(cc[0].start, 1) && cc[0].text === 'Bir iki', J({ offered, heard, cc }));
  await clear();

  // lyrics: reading
  const read = await page.evaluate(() => {
    const { parseLyrics, alignLyrics } = window.veditor.captioning;
    const lrc = parseLyrics('[ti:Deneme]\n[offset:+500]\n[00:02.50]Birinci dize\n[00:05.00][00:09.00]Nakarat\n[00:07.50]\n[00:11.00]<00:11.00>son <00:11.60>dize');
    const plain = parseLyrics('[Kıta 1]\nBirinci  dize\n\nİkinci dize\n');
    const w = (text, start) => ({ text: ' ' + text, start, end: start + 0.4 });
    // misheard, missing and extra words; the second line is not heard at all
    const a = alignLyrics(['Gökyüzü bugün çok mavi', 'Kimse duymadı', 'Yıldızlar parlıyor'], [w('eee', 0.2), w('gökyüsü', 1), w('bugün,', 1.6), w('mavi', 2.8), w('Yıldızlar', 8), w('parlıyo', 8.7)]);
    const none = alignLyrics(['Gökyüzü bugün'], [w('xyz', 1), w('qqq', 2)]);
    return { lrc, plain, a, none };
  });
  const [l1, l2, l3] = read.a.lines, T = read.lrc.timed;
  check('lyrics: LRC times, repeats, offset and word times are read; headings in plain text are left out',
    J(T.map((l) => [l.start, l.text])) === J([[2, 'Birinci dize'], [4.5, 'Nakarat'], [8.5, 'Nakarat'], [10.5, 'son dize']]) && T[0].end === 4.5 && T[1].end === 7 && J(T[3].wordTimes) === '[0,0.6]' && J(read.plain) === J({ lines: ['Birinci dize', 'İkinci dize'], timed: null }), J(read.lrc));
  check('lyrics: written words get the times they were heard at; what was not heard goes in between',
    near(l1.start, 1) && l1.text === 'Gökyüzü bugün çok mavi' && near(l1.wordTimes[3], 1.8) && l1.wordTimes[2] > 0.6 && l1.wordTimes[2] < 1.8 && l2.start >= l1.end && l2.end <= l3.start && near(l3.start, 8) && read.none.matched === 0, J(read.a));

  // by listening, for a song that starts later and is trimmed
  await page.evaluate(() => { const { store } = window.veditor, c = store.project.clips[0]; store.updateClip(c.id, { start: 3, offset: 1, duration: 8 }); window.say = [{ text: ' gökyüzü', start: 1, end: 1.4 }, { text: ' mavi', start: 1.5, end: 2 }, { text: ' yıldızlar', start: 5, end: 5.6 }]; });
  await page.click('#btnLyrics'); await page.fill('#lyricsText', 'Gökyüzü mavi\nYıldızlar'); await page.selectOption('#ccLook', 'social');
  await page.screenshot({ path: join(out, 'lyrics-dialog.png') });
  await page.click('#btnRunLyrics'); await page.waitForSelector('#lyricsDialog', { state: 'detached' });
  const auto = await texts(); await clear();
  check('lyrics are timed by listening to the song, where it is on the timeline', auto.length === 2 && near(auto[0].start, 4) && near(auto[1].start, 8), J(auto));

  // a file with times, through the captions button; lines outside the trimmed song are left out
  await page.setInputFiles('#captionFileInput', { name: 'sarki.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00.20]Kesilen\n[00:02.00]Birinci\n[00:06.00]İkinci\n[00:11.50]Sonrası') });
  await page.waitForFunction(() => document.getElementById('lyricsMethod')?.value === 'file');
  await page.click('#btnRunLyrics'); await page.waitForSelector('#lyricsDialog', { state: 'detached' });
  const timed = await texts();
  await page.click('[data-testid=caption-shift] [data-shift="0.5"]');
  const shifted = await texts();
  await page.click('[data-testid=caption-shift] [data-shift="-0.1"]'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  const undone = await texts(); await clear();
  check('an LRC file lands on the song, and the whole track can be shifted and undone', J(timed.map((x) => [x.text, x.start])) === J([['Birinci', 4], ['İkinci', 8]]) && J(shifted.map((x) => x.start)) === '[4.5,8.5]' && J(undone) === J(timed), J({ timed, shifted }));

  // tapping along: space taps, undo takes one back
  await page.click('#btnLyrics'); await page.fill('#lyricsText', 'Bir\nİki\nÜç'); await page.selectOption('#lyricsMethod', 'tap'); await page.click('#btnRunLyrics');
  await page.waitForSelector('#tapAlong'); await page.waitForFunction(() => document.querySelector('#tapAlong audio').readyState >= 2);
  const playing = (at) => page.waitForFunction((x) => { const a = document.querySelector('#tapAlong audio'); return !a.paused && a.currentTime >= x; }, at);
  const now = () => page.evaluate(() => document.querySelector('#tapAlong audio').currentTime);
  await page.keyboard.press('Space'); await playing(1.6); const t1 = await now(); await page.keyboard.press('Space');
  await playing(2.6); const box = await page.locator('#btnTap').boundingBox(); await page.mouse.click(box.x + 50, box.y + 20);
  await page.click('#btnTapUndo'); const undoneTaps = await page.getAttribute('#tapAlong', 'data-taps');
  await playing(3.2); const t2 = await now(); await page.keyboard.press('Space');
  await page.screenshot({ path: join(out, 'lyrics-tap.png') });
  await page.click('#btnTapDone'); await page.waitForSelector('#lyricsDialog', { state: 'detached' });
  const tapped = await texts();
  check('lyrics are timed by tapping along with the song', undoneTaps === '1' && tapped.length === 2 && near(tapped[0].start, t1 + 2, 0.3) && near(tapped[1].start, t2 + 2, 0.3) && tapped[1].text === 'İki', J({ t1, t2, tapped }));
  await page.context().close();
}

async function phone() {
  const page = await device({ ...devices['Pixel 7'], defaultBrowserType: undefined });
  await page.setInputFiles('#audioFileInput', mp3); await imported(page, 1);
  const fits = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 && document.documentElement.scrollWidth <= innerWidth; }, sel);
  await page.tap('#btnSaveProject'); await page.waitForSelector('#saveMenu'); await page.waitForTimeout(300); const menu = await fits('#saveMenu');
  await page.screenshot({ path: join(out, 'phone-save.png') }); await page.keyboard.press('Escape');
  await page.evaluate(() => document.getElementById('btnLyrics').click()); await page.waitForSelector('#lyricsDialog');
  await page.fill('#lyricsText', 'Birinci dize\nİkinci dize\nÜçüncü dize'); await page.waitForTimeout(300); const dialog = await fits('#lyricsDialog');
  await page.screenshot({ path: join(out, 'phone-lyrics.png') });
  await page.selectOption('#lyricsMethod', 'tap'); await page.tap('#btnRunLyrics'); await page.waitForSelector('#tapAlong');
  await page.tap('#btnTap'); await page.waitForFunction(() => document.querySelector('#tapAlong audio').currentTime > 0.5); await page.tap('#btnTap'); await page.waitForTimeout(200);
  const taps = await page.getAttribute('#tapAlong', 'data-taps'), tapFits = await fits('#lyricsDialog');
  await page.screenshot({ path: join(out, 'phone-tap.png') });
  check('phone: saving, lyrics and tapping along fit the screen and work', menu && dialog && tapFits && taps === '1', J({ menu, dialog, tapFits, taps }));
  await page.context().close();
}
const run = async (name, fn) => { try { await fn(); } catch (e) { check(`${name} crashed: ${e.message.split('\n').slice(0, 4).join(' ')}`, false); } };
await Promise.all([run('projects', projects), run('captions', captions), run('phone', phone)]);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close(); server.close();
console.log(`${total - failed}/${total} checks passed`);
process.exit(failed ? 1 : 0);
