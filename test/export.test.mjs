// The fast export: every frame at its moment, the sound where the preview has it and at the right pitch,
// and much quicker than the film lasts. sync.webm makes that measurable: a white edge moves two pixels
// per frame across 240 (it starts at 2), and a 440 Hz beep sounds at 1, 2 and 3 s.
// MP4 needs a browser with H.264, so it is checked where Google Chrome is installed (the CI runner has it).
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from './browser.mjs';

const root = new URL('../', import.meta.url).pathname, dist = join(root, 'dist'), fixture = join(root, 'test/fixtures/sync.webm');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = [join(dist, path), join(dist, 'index.html')].find((f) => existsSync(f) && extname(f));
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
let failed = 0, total = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${info ? ' — ' + info : ''}`); };

/** Lays the fixture out in several ways one after the other, exports, and measures the file. */
async function measure(channel, wanted) {
  const browser = await chromium.launch({ channel, args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (/fast export is not possible/.test(m.text())) errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.veditor?.store);
    await page.setInputFiles('#fileInput', fixture);
    await page.waitForFunction(() => { const [m] = window.veditor.store.media.values(); return m && !m.analyzing; });
    const got = await page.evaluate(async (wanted) => {
      const { store, exporter, speed, addMediaToTimeline } = window.veditor, [m] = store.media.values(), p = store.project;
      p.width = 240; p.height = 136;
      const add = (start, duration, patch) => { const c = addMediaToTimeline(m.id, { time: start, quiet: true }); store.updateClip(c.id, { duration, transIn: { type: 'none', duration: 0 }, transOut: { type: 'none', duration: 0 }, ...patch }); return c.id; };
      const ids = [
        add(0, 4, {}), add(4, 2, { speed: 2, keepPitch: true }), add(6, 2, { speed: 2, keepPitch: false }),
        add(8, 4, { speedCurve: 'montage', curveFrom: 0, curveSpan: 4, keepPitch: true }),
        // past the 20 s at which the sound is mixed in a new piece, and with an effect
        add(18.5, 4, { audioFx: { ...store.getClip(store.project.clips[0].id).audioFx, eqLow: 1, pan: -1 } }),
      ];
      const format = window.veditor.supportedFormats().find((f) => f.mime.includes(wanted));
      if (!format) return { none: true };
      const t0 = performance.now(), out = await exporter.run({ format, fps: 30, videoBitrate: 3e6, audioBitrate: 192000 }), took = (performance.now() - t0) / 1000;
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(out.blob);
      await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error(v.error.message)); });
      const cv = document.createElement('canvas'); cv.width = 240; cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
      const clips = ids.map((id) => store.getClip(id)), frames = [];
      for (const i of [0, 1, 7, 29, 45, 90, 118, 121, 135, 160, 178, 181, 200, 238, 243, 270, 300, 330, 355, 556, 600, 630, 674]) {
        const t = (i + 0.5) / 30, c = clips.find((x) => i / 30 >= x.start - 1e-6 && i / 30 < x.start + x.duration - 1e-6);
        v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
        g.drawImage(v, 0, 0, 240, 1); const d = g.getImageData(0, 0, 240, 1).data;
        let sum = 0; for (let x = 0; x < 240; x++) sum += d[x * 4] / 255;
        frames.push([i, Math.round((sum / 2 - 1) * 10) / 10, Math.round(Math.min(119, Math.floor(speed.sourceAt(c, i / 30 - c.start) * 30 + 0.03)) * 10) / 10]);
      }
      const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await out.blob.arrayBuffer()), L = a.getChannelData(0), R = a.getChannelData(1);
      const beeps = []; let quiet = 1e9;
      for (let i = 0; i < L.length; i++) { if (Math.abs(L[i]) > 0.2) { if (quiet > 2400) beeps.push({ at: i / 48000, i }); quiet = 0; } else quiet++; }
      const pitch = (i) => { let n = 0; for (let k = i + 960; k < i + 960 + 1920; k++) if (L[k] <= 0 && L[k + 1] > 0) n++; return n / 0.04; };
      const expected = clips.flatMap((c) => [1, 2, 3].map((s) => c.start + speed.localAt(c, s)).filter((t) => t < c.start + c.duration));
      let right = 0; for (let i = 18.5 * 48000; i < R.length; i++) right = Math.max(right, Math.abs(R[i]));
      return { took, length: v.duration, sound: a.duration, realtime: !!out.realtime, bytes: out.blob.size, ext: out.ext, frames, beeps: beeps.map((b) => [b.at, pitch(b.i)]), expected, right };
    }, wanted);
    return { ...got, errors };
  } finally { await browser.close(); }
}

const verify = (what, r) => {
  const off = r.frames.filter(([, a, b]) => Math.abs(a - b) > 0.75), late = r.beeps.map(([t], i) => Math.abs(t - r.expected[i]));
  check(`${what}: made ahead of time, faster than it plays`, !r.realtime && !r.errors.length && r.took < 15, JSON.stringify({ took: +r.took.toFixed(1), length: r.length, bytes: r.bytes, errors: r.errors }));
  check(`${what}: every frame shows its own moment, at any speed`, !off.length && Math.abs(r.length - 22.5) < 0.1, JSON.stringify(off.length ? off : { frames: r.frames.length, length: r.length }));
  check(`${what}: the sound is in time with the picture`, r.beeps.length === r.expected.length && Math.max(...late) < 0.045, JSON.stringify({ heard: r.beeps.length, wanted: r.expected.length, worst: Math.max(...late).toFixed(3) }));
  const hz = (t) => r.beeps.find(([b]) => Math.abs(b - t) < 0.1)?.[1];
  check(`${what}: a faster clip keeps its pitch only when asked to`, Math.abs(hz(4.5) - 440) < 40 && Math.abs(hz(6.5) - 880) < 60 && Math.abs(hz(1) - 440) < 30, JSON.stringify([hz(1), hz(4.5), hz(6.5)]));
  check(`${what}: sound effects are applied`, r.right < 0.05, `right=${r.right.toFixed(3)}`);
};
verify('WebM', await measure('chromium', 'vp8'));
const mp4 = await measure('chrome', 'mp4').catch((e) => ({ none: true, why: e.message.split('\n')[0] }));
if (mp4.none) console.log(`– MP4 not checked: ${mp4.why ?? 'this browser has no H.264'}`); else verify('MP4', mp4);

server.close();
console.log(`${total - failed}/${total} checks passed`);
process.exit(failed ? 1 : 0);
