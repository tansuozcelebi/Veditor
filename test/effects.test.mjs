/* global T -- helpers the test puts on the page */
// Speed, reverse, freeze frame, canvas fill, chroma key, masks, video effects, text animation,
// stickers, beats and aspect ratio – against the production build. Runs on its own, next to smoke.test.mjs.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from './browser.mjs';

const root = new URL('../', import.meta.url).pathname, dist = join(root, 'dist'), fixtures = join(root, 'test/fixtures');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = [join(dist, path), join(dist, 'index.html')].find((f) => existsSync(f) && extname(f));
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let failed = 0, total = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${info ? ' — ' + info : ''}`); };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;
const J = JSON.stringify;

const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: 'tr-TR' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/video-editor`);
  await page.waitForFunction(() => window.veditor?.tl);
  await page.setInputFiles('#fileInput', join(fixtures, 'clipA.webm'));
  await page.waitForFunction(() => [...window.veditor.store.media.values()].some((m) => !m.analyzing), null, { timeout: 30000 });
  // a still made of flat colours: green left half, red right half, and helpers to read the picture
  await page.evaluate(async () => {
    const V = window.veditor, { store, player } = V;
    window.T = {};
    T.still = async (w, h, draw) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'));
      const [m] = await V.importFiles([new File([await new Promise((r) => cv.toBlob(r))], `s${Math.random()}.png`, { type: 'image/png' })]);
      if (!m.image.complete) await new Promise((r) => { m.image.onload = r; });
      return m;
    };
    T.px = (x, y, t = player.currentTime) => { player.render(t); return [...player.ctx2d.getImageData(Math.round(x * (store.project.width - 1)), Math.round(y * (store.project.height - 1)), 1, 1).data].slice(0, 3); };
    T.hash = (t) => { player.render(t); const d = player.ctx2d.getImageData(0, 0, store.project.width, store.project.height).data; let h = 7; for (let i = 0; i < d.length; i += 404) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0; return h; };
    T.reset = () => { player.pause(); store.project.clips = []; store.project.markers = []; store.project.background = '#0000ff'; store.clearSelection(); store.changed('t'); player.seek(0); };
    T.track = () => store.project.tracks.find((x) => x.kind === 'video').id;
    T.vid = [...store.media.values()][0];
    T.gr = await T.still(640, 360, (g) => { g.fillStyle = '#00d000'; g.fillRect(0, 0, 320, 360); g.fillStyle = '#d02020'; g.fillRect(320, 0, 320, 360); });
  });

  // ---- speed ----
  const sp = await page.evaluate(async () => {
    const { store, player, speed } = window.veditor;
    T.reset();
    const c = store.addClip({ trackId: T.track(), mediaId: T.vid.id, start: 0, duration: 4, offset: 1 });
    const n = store.addClip({ trackId: T.track(), kind: 'text', text: 'x', start: 4, duration: 1 });
    const get = () => store.getClip(c.id), out = {};
    store.setSpeed(c.id, 2);
    out.fast = [get().duration, store.getClip(n.id).start, speed.sourceAt(get(), 1)];
    store.splitClipAt(c.id, 0.5);
    out.split = store.clipsOnTrack(T.track()).filter((x) => x.kind === 'media').map((x) => [x.start, x.duration, x.offset]);
    store.undo(); store.undo();
    out.undone = [get().duration, get().speed, store.getClip(n.id).start];
    store.setSpeed(c.id, 1, 'hero');
    const s0 = get(); const at = (t) => { const x = store.clipsOnTrack(T.track()).find((y) => y.kind === 'media' && t >= y.start && t < y.start + y.duration); return speed.sourceAt(x, t - x.start); };
    const before = [0.5, 1.5, 2.2, 3.7].map(at);
    out.curve = [s0.duration, speed.sourceAt(s0, s0.duration), before.every((v, i) => !i || v > before[i - 1]), Math.abs(speed.localAt(s0, before[2]) - 2.2)];
    store.splitClipAt(c.id, 1.7);
    store.rippleTrim([store.clipsOnTrack(T.track())[1].id], 2, 'start');   // takes 0.3 s off the right half
    const right = store.clipsOnTrack(T.track()).filter((y) => y.kind === 'media')[1];
    out.curveCut = [Math.abs(speed.sourceAt(right, 2.2 - 2) - before[2]), Math.abs(speed.sourceAt(right, 3.7 - 2) - before[3])];
    // really playing: at 2x the element runs twice as fast as the clock
    T.reset();
    const p = store.addClip({ trackId: T.track(), mediaId: T.vid.id, start: 0, duration: 5, offset: 0 });
    store.setSpeed(p.id, 2);
    await player.prepare(); await player.play();
    await new Promise((r) => setTimeout(r, 1300));
    const el = player.nodes.get(p.id).el; out.play = [player.currentTime, el.currentTime, el.playbackRate]; player.pause();
    return out;
  });
  check('speed: twice as fast is half as long, what follows moves along, splits keep their frames, undo restores',
    J(sp.fast) === J([2, 2, 3]) && J(sp.split) === J([[0, 0.5, 1], [0.5, 1.5, 2]]) && J(sp.undone) === J([4, 1, 4]), J(sp));
  check('speed curve: same length and same end, and split or trimmed pieces keep showing the same frames',
    near(sp.curve[0], 4) && near(sp.curve[1], 5) && sp.curve[2] && sp.curve[3] < 1e-3 && sp.curveCut.every((d) => d < 1e-3), J({ curve: sp.curve, cut: sp.curveCut }));
  check('speed: the picture really plays at twice the speed', sp.play[2] === 2 && sp.play[0] > 0.7 && near(sp.play[1], sp.play[0] * 2, 0.35), J(sp.play));

  // ---- freeze frame and reverse ----
  const fr = await page.evaluate(async () => {
    const { store, player, freezeFrame } = window.veditor;
    T.reset();
    const c = store.addClip({ trackId: T.track(), mediaId: T.vid.id, start: 0, duration: 4, offset: 0 });
    store.selectClips([c.id]); player.seek(2);
    const still = await freezeFrame();
    return { clips: store.clipsOnTrack(T.track()).map((x) => [store.clipKind(x), x.start, x.duration, x.offset]), sel: store.selectedClips()[0]?.id === still.id };
  });
  check('freeze frame puts a three-second still at the playhead and moves the rest along',
    J(fr.clips) === J([['video', 0, 2, 0], ['image', 2, 3, 0], ['video', 5, 2, 2]]) && fr.sel, J(fr));
  const rv = await page.evaluate(async () => {
    const { store, player, reverseSelected } = window.veditor;
    T.reset();
    const c = store.addClip({ trackId: T.track(), mediaId: T.vid.id, start: 0, duration: 2, offset: 1 });
    store.selectClips([c.id]);
    const thumb = async (t) => { player.seek(t); const want = window.veditor.speed.sourceAt(store.getClip(c.id), t); for (let i = 0; i < 100; i++) { const el = player.nodes.get(c.id)?.el; if (el && el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - want) < 0.05) break; await new Promise((r) => setTimeout(r, 40)); } await new Promise((r) => setTimeout(r, 120)); player.render(t); const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36; const g = cv.getContext('2d'); g.drawImage(player.canvas, 0, 0, 64, 36); return [...g.getImageData(0, 0, 64, 36).data]; };
    const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
    const early = await thumb(0.3), late = await thumb(1.7);
    await reverseSelected();
    const r = store.getClip(c.id), rec = { mediaId: r.mediaId !== T.vid.id, offset: r.offset, d: r.duration, from: r.reversedFrom };
    const revEarly = await thumb(0.3);
    await reverseSelected();
    const back = store.getClip(c.id);
    return { rec, toLate: diff(revEarly, late), toEarly: diff(revEarly, early), back: [back.mediaId === T.vid.id, back.offset, back.reversedFrom] };
  });
  check('reverse: the clip starts with what used to be its end, and reversing again brings the original back',
    rv.rec.mediaId && rv.rec.offset === 0 && near(rv.rec.d, 2, 0.1) && rv.toLate < rv.toEarly * 0.6 && rv.back[0] && near(rv.back[1], 1, 0.1) && rv.back[2] === null, J(rv));

  // ---- picture ----
  const pic = await page.evaluate(async () => {
    const { store, player } = window.veditor;
    T.reset();
    const c = store.addClip({ trackId: T.track(), mediaId: T.gr.id, start: 0, duration: 4 });
    player._syncNodes(); player.seek(1);
    const set = (p) => store.updateClip(c.id, p, { history: false }), base = store.getClip(c.id), out = {};
    out.plain = [T.px(0.25, 0.5), T.px(0.75, 0.5)];
    set({ chroma: { ...base.chroma, on: true } }); out.keyed = [T.px(0.25, 0.5), T.px(0.75, 0.5)]; set({ chroma: { ...base.chroma, on: false } });
    set({ mask: { ...base.mask, type: 'circle', width: 40, height: 40, feather: 0 } }); out.mask = [T.px(0.55, 0.5), T.px(0.95, 0.95)];
    set({ mask: { ...store.getClip(c.id).mask, invert: true } }); out.maskInv = [T.px(0.55, 0.5), T.px(0.95, 0.95)];
    out.shapes = ['linear', 'mirror', 'rect', 'heart', 'star'].map((type) => { set({ mask: { ...base.mask, type, width: 60, height: 60, feather: 0, invert: false } }); return [T.px(0.52, type === 'linear' ? 0.3 : 0.5), T.px(0.97, 0.97)]; });
    // the right way up: a heart is wide at the top, a star has one point there and two at the bottom
    out.up = [['heart', 0.68, 0.33], ['heart', 0.68, 0.72], ['star', 0.505, 0.24], ['star', 0.505, 0.72]].map(([type, x, y]) => { set({ mask: { ...base.mask, type, width: 60, height: 60, feather: 0, invert: false } }); return T.px(x, y); });
    set({ mask: { ...base.mask, type: 'none', invert: false } });
    const still = T.hash(1);
    out.vfx = ['glitch', 'rgbSplit', 'vhs', 'grain', 'oldFilm', 'shake', 'zoomPulse', 'flash', 'lightLeak', 'waves', 'mirror', 'kaleidoscope', 'mosaic', 'neon'].filter((type) => {
      set({ vfx: { type, intensity: 90, speed: 1 } });
      const seen = [0.04, 0.55, 1.03, 1.5, 2.08].map(T.hash);
      return !seen.some((h) => h !== still) || T.hash(0.55) !== T.hash(0.55); // does nothing, or differs from itself at one moment
    });
    set({ vfx: { ...base.vfx, type: 'none' } });
    // a small picture leaves the frame empty; the fill takes its place
    set({ scale: 0.4 }); out.empty = T.px(0.03, 0.5);
    set({ canvasFill: 'blur' }); out.blur = [T.px(0.1, 0.5), T.px(0.9, 0.5), T.px(0.45, 0.5)];
    set({ canvasFill: 'color', canvasColor: '#ffff00' }); out.colour = T.px(0.03, 0.5);
    return out;
  });
  const is = (p, r, g, b, tol = 40) => Math.abs(p[0] - r) < tol && Math.abs(p[1] - g) < tol && Math.abs(p[2] - b) < tol;
  const green = (p) => is(p, 0, 208, 0), red = (p) => is(p, 208, 32, 32), blue = (p) => is(p, 0, 0, 255);
  check('chroma key removes the green and leaves the rest', green(pic.plain[0]) && red(pic.plain[1]) && blue(pic.keyed[0]) && red(pic.keyed[1]), J({ plain: pic.plain, keyed: pic.keyed }));
  check('masks cut the picture to a shape, and invert', red(pic.mask[0]) && blue(pic.mask[1]) && blue(pic.maskInv[0]) && red(pic.maskInv[1]) && pic.shapes.every(([a, b]) => red(a) && blue(b)) && red(pic.up[0]) && blue(pic.up[1]) && red(pic.up[2]) && blue(pic.up[3]), J({ up: pic.up, m: pic.mask, i: pic.maskInv, s: pic.shapes }));
  check('every video effect changes the picture, and the same moment always looks the same', J(pic.vfx) === '[]', 'broken: ' + J(pic.vfx));
  check('canvas background: blurred copy or a colour behind a small picture', blue(pic.empty) && pic.blur[0][1] > 80 && pic.blur[0][2] < 60 && pic.blur[1][0] > 80 && pic.blur[1][2] < 80 && green(pic.blur[2]) && is(pic.colour, 255, 255, 0), J({ e: pic.empty, b: pic.blur, c: pic.colour }));

  // ---- text ----
  const tx = await page.evaluate(() => {
    const { store, player } = window.veditor;
    T.reset(); store.project.background = '#000000';
    const c = store.addClip({ trackId: T.track(), kind: 'text', text: 'ABCD EFGH', start: 0, duration: 4, shadow: false, fontSize: 14, transIn: { type: 'none', duration: 0 }, transOut: { type: 'none', duration: 0 } });
    const set = (p) => store.updateClip(c.id, p, { history: false });
    // lit pixels in the left and right half
    const ink = (t) => { player.render(t); const W = store.project.width, H = store.project.height, d = player.ctx2d.getImageData(0, 0, W, H).data; const n = [0, 0]; let yellow = 0; for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4; if (d[i] > 120) { n[x < W / 2 ? 0 : 1]++; if (d[i + 2] < 90) yellow++; } } return [...n, yellow]; };
    const out = { full: ink(2) };
    set({ animIn: 'typewriter', animInDur: 1 }); out.type = [ink(0.4), ink(2)];
    out.each = [];
    const still = T.hash(2);
    for (const animIn of ['typewriter', 'words', 'fadeUp', 'pop', 'bounce', 'slide', 'blur', 'drop']) { set({ animIn, animInDur: 1 }); if (T.hash(0.35) === still || T.hash(2) !== T.hash(2.5)) out.each.push(animIn); }
    set({ animIn: 'none' });
    for (const animOut of ['typewriter', 'fadeDown', 'shrink', 'slide', 'blur', 'fall']) { set({ animOut, animOutDur: 1 }); if (T.hash(3.6) === still) out.each.push('out ' + animOut); }
    set({ animOut: 'none' });
    for (const animLoop of ['pulse', 'wave', 'shake', 'swing', 'blink', 'rainbow']) { set({ animLoop }); if ([1.1, 1.33, 1.71].every((t) => T.hash(t) === still)) out.each.push('loop ' + animLoop); }
    set({ animLoop: 'karaoke', highlightColor: '#ffff00' }); out.karaoke = [ink(1), ink(3)];
    return out;
  });
  check('typewriter shows the first letters first and ends with the plain text', tx.type[0][0] > 50 && tx.type[0][1] === 0 && near(tx.type[1][1], tx.full[1], tx.full[1] * 0.1), J(tx));
  check('every text animation moves the text and settles', J(tx.each) === '[]', 'broken: ' + J(tx.each));
  check('karaoke lights up the word being said', tx.karaoke.every((k) => k[2] > 50), J(tx.karaoke));

  // ---- beats ----
  const bt = await page.evaluate(() => {
    const peaks = new Float32Array(40 * 8).fill(0.05);
    for (let b = 0; b < 16; b++) { const i = Math.round(b * 0.5 * 40) + 2; [0.9, 0.6, 0.4, 0.2].forEach((v, k) => { if (i + k < peaks.length) peaks[i + k] = v; }); }
    const drone = new Float32Array(400).fill(0.5);
    return { t: window.veditor.detectBeats(peaks, 40), drone: window.veditor.detectBeats(drone, 40).length };
  });
  check('beats: 120 a minute are found where they are, none in a drone', bt.t.length === 16 && bt.t.every((t, i) => near(t, i * 0.5 + 0.05, 0.03)) && bt.drone === 0, J(bt));

  // ---- the controls themselves ----
  await page.evaluate(() => { const { store, player } = window.veditor; T.reset(); const c = store.addClip({ trackId: T.track(), mediaId: T.vid.id, start: 0, duration: 4 }); store.selectClips([c.id]); player.seek(1); });
  await page.waitForSelector('#speedSection');
  await page.locator('[data-testid=speed-presets] button', { hasText: /^2×$/ }).click();
  await page.selectOption('#speedCurve', 'montage');
  await page.selectOption('#vfxType', 'vhs');
  await page.selectOption('#maskType', 'heart');
  await page.click('#btnChroma');
  await page.click('#btnFill-blur');
  await page.selectOption('#ratioSelect', '9:16');
  const ui = await page.evaluate(() => { const { store } = window.veditor; const c = store.selectedClips()[0]; return { speed: c.speed, curve: c.speedCurve, d: c.duration, vfx: c.vfx.type, mask: c.mask.type, key: c.chroma.on, fill: c.canvasFill, size: [store.project.width, store.project.height], label: document.querySelector('.clip .clip-label').textContent }; });
  check('the inspector and the ratio menu set all of it', ui.speed === 2 && ui.curve === 'montage' && near(ui.d, 2) && ui.vfx === 'vhs' && ui.mask === 'heart' && ui.key && ui.fill === 'blur' && J(ui.size) === '[1080,1920]' && ui.label.startsWith('2×'), J(ui));
  await page.click('#btnAddSticker');
  await page.click('[data-sticker="🔥"]');
  await page.waitForSelector('#textAnimSection');
  const sticker = await page.evaluate(() => { const c = window.veditor.store.selectedClips()[0]; return [c.kind, c.text]; });
  await page.click('[data-style=comic]');
  const styled = await page.evaluate(() => { const c = window.veditor.store.selectedClips()[0]; return [c.fontFamily, c.animIn]; });
  check('a sticker lands on the timeline, and a text style applies in one click', J(sticker) === J(['text', '🔥']) && J(styled) === J(['Bangers', 'bounce']), J({ sticker, styled }));
  const real = errors.filter((e) => !/fonts\.g|ERR_|Failed to load resource/.test(e));
  check('no page errors', real.length === 0, real.slice(0, 3).join(' | '));
} catch (e) { check('test crashed: ' + e.message, false); } finally { await browser.close(); server.close(); }
console.log(`${total - failed}/${total} checks passed`);
process.exit(failed ? 1 : 0);
