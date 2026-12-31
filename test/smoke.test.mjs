// End-to-end smoke test: serves the app, drives it in headless Chromium and verifies
// import → timeline editing → playback → voice-over recording → export (validated with ffmpeg).
import http from 'node:http';
import net from 'node:net';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync, rmSync } from 'node:fs';
import { join, extname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium, devices } from './browser.mjs';
import { findFfmpeg } from './gen-fixtures.mjs';

const root = new URL('../', import.meta.url).pathname;
const fixtures = join(root, 'test/fixtures');
const outDir = join(root, 'test/output'); mkdirSync(outDir, { recursive: true });
if (!existsSync(join(fixtures, 'clipA.webm'))) { console.log('generating fixtures…'); const r = spawnSync(process.execPath, [join(root, 'test/gen-fixtures.mjs')], { stdio: 'inherit' }); if (r.status !== 0) process.exit(1); }

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webm': 'video/webm', '.wav': 'audio/wav', '.json': 'application/json', '.m3u': 'application/x-mpegurl', '.m3u8': 'application/vnd.apple.mpegurl', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4' };
// Serves the production build (dist/) with an SPA fallback, so the React router route /video-editor resolves.
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'index.html'))) { console.error('dist/index.html not found – run `npm run build` first'); process.exit(1); }
// A live HLS channel for the timeshift checks: the fixture's segments are published one by one, as
// a broadcaster would, and the playlist never ends (no ENDLIST) – so the player treats it as live.
const SEGS = [1.666667, 0.833333, 0.833333, 0.833333, 0.833333, 1.0];
let liveStartedAt = 0;
function livePlaylist() {
  if (!liveStartedAt) liveStartedAt = Date.now();
  const n = Math.min(SEGS.length, 2 + Math.floor((Date.now() - liveStartedAt) / 900));
  return ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:2', '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-MAP:URI="init.mp4"',
    ...SEGS.slice(0, n).flatMap((d, i) => [`#EXTINF:${d.toFixed(6)},`, `seg${String(i).padStart(3, '0')}.m4s`]), ''].join('\n');
}
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/iptv/hls/live.m3u8') { res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }); res.end(livePlaylist()); return; }
  if (p === '/iptv/dvr.m3u') {
    res.writeHead(200, { 'Content-Type': 'application/x-mpegurl' });
    res.end('#EXTM3U\n#EXTINF:-1 tvg-id="Dvr1.tr@HD" group-title="Test",Canli DVR\n/iptv/hls/live.m3u8\n'
      + '#EXTINF:-1 tvg-id="Web1.tr" group-title="Test",Web Oynatici\n/iptv/webplayer.html\n'
      + '#EXTINF:-1 tvg-id="Kapali1.tr" group-title="Test",Kapali HLS\nhttps://stream.invalid/live/index.m3u8\n');
    return;
  }
  // a channel whose address is a web-player page rather than a stream: only a frame can show it
  if (p === '/iptv/webplayer.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><body style="margin:0;background:#000"><video id="v" src="/media/clipA.webm" autoplay muted playsinline style="width:100%"></video></body>'); return; }
  // a stand-in for iptv-org: the playlist and its metadata, plus the fixture clips they point at
  let f = p.startsWith('/iptv/') ? join(fixtures, p.slice(1))
    : p.startsWith('/media/') ? join(fixtures, p.slice('/media/'.length))
    : join(dist, p);
  try { if (p === '/' || !statSync(f).isFile()) throw new Error(); }
  catch { f = join(dist, 'index.html'); }
  res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
const results = [];
function check(name, cond, detail = '') { results.push({ name, ok: !!cond, detail }); if (!cond) failures++; console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); }
const approx = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const context = await browser.newContext({ viewport: { width: 1600, height: 950 }, permissions: ['microphone'], locale: 'tr-TR' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const consoleLines = [];
page.on('console', (m) => { consoleLines.push(`${m.type()} ${m.text()}`); if (m.type() === 'error') errors.push('console: ' + m.text()); });

try {
  await page.goto(base + '/video-editor');
  await page.waitForFunction(() => window.veditor && window.veditor.store && window.veditor.tl);
  check('app boots', true);

  // ---- import ----
  await page.setInputFiles('#fileInput', ['clipA.webm', 'clipB.webm', 'tone.wav', 'logo.png'].map((f) => join(fixtures, f)));
  await page.waitForFunction(() => document.querySelectorAll('.media-card').length === 4, null, { timeout: 30000 });
  await page.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 60000 });
  const media = await page.evaluate(() => [...window.veditor.store.media.values()].map((m) => ({ name: m.name, kind: m.kind, duration: m.duration, w: m.width, h: m.height, thumbs: m.thumbnails.length, peaks: m.peaks ? m.peaks.length : 0, hasAudio: m.hasAudio })));
  const byName = Object.fromEntries(media.map((m) => [m.name, m]));
  check('clipA metadata', byName['clipA.webm'] && byName['clipA.webm'].kind === 'video' && approx(byName['clipA.webm'].duration, 6, 0.2) && byName['clipA.webm'].w === 640, JSON.stringify(byName['clipA.webm']));
  check('clipA thumbnails + waveform', byName['clipA.webm'].thumbs >= 4 && byName['clipA.webm'].peaks > 100 && byName['clipA.webm'].hasAudio === true);
  check('clipB metadata', byName['clipB.webm'].kind === 'video' && approx(byName['clipB.webm'].duration, 4, 0.2));
  check('tone metadata', byName['tone.wav'].kind === 'audio' && approx(byName['tone.wav'].duration, 5, 0.05) && byName['tone.wav'].peaks > 100);
  check('image metadata', byName['logo.png'].kind === 'image' && byName['logo.png'].w === 200 && byName['logo.png'].duration === 5);

  // ---- console diagnostics: an import must be explainable from the browser console alone ----
  const traceLines = consoleLines.filter((l) => /\[veditor\]|detected kind|metadata read/.test(l));
  check('the console reports the environment and each import step',
    traceLines.some((l) => /environment/.test(l)) && traceLines.some((l) => /blob: playback|detected kind/.test(l)) && consoleLines.some((l) => /detected kind/.test(l)) && consoleLines.some((l) => /metadata read/.test(l)),
    JSON.stringify(traceLines.slice(0, 3).map((l) => l.replace(/%c/g, '').slice(0, 60))));

  // ---- awkward real-world files: no extension / no MIME type, and a file the browser cannot decode ----
  const odd = {
    noExtVideo: join(outDir, 'camera-clip'),            // valid video bytes, no extension → must be sniffed
    noExtAudio: join(outDir, 'recording'),              // valid audio bytes, no extension
    broken: join(outDir, 'undecodable.mp4'),            // looks like video, cannot be decoded (like HEVC in a browser without it)
  };
  writeFileSync(odd.noExtVideo, readFileSync(join(fixtures, 'clipA.webm')));
  writeFileSync(odd.noExtAudio, readFileSync(join(fixtures, 'tone.wav')));
  writeFileSync(odd.broken, Buffer.alloc(300000, 7));
  await page.setInputFiles('#fileInput', [odd.noExtVideo, odd.noExtAudio]);
  await page.waitForFunction(() => window.veditor.store.media.size === 6, null, { timeout: 30000 }).catch(() => null);
  const sniffed = await page.evaluate(() => [...window.veditor.store.media.values()].filter((m) => ['camera-clip', 'recording'].includes(m.name)).map((m) => ({ name: m.name, kind: m.kind, duration: m.duration })));
  check('files without an extension are detected from their content', sniffed.length === 2 && sniffed.find((m) => m.name === 'camera-clip')?.kind === 'video' && sniffed.find((m) => m.name === 'recording')?.kind === 'audio', JSON.stringify(sniffed));

  const beforeBroken = await page.evaluate(() => window.veditor.store.media.size);
  await page.setInputFiles('#fileInput', odd.broken);
  await page.waitForTimeout(3000);
  const brokenOutcome = await page.evaluate(() => ({ n: window.veditor.store.media.size, toasts: [...document.querySelectorAll('[data-sonner-toast]')].map((t) => t.textContent) }));
  const codecToast = brokenOutcome.toasts.find((t) => t.includes('undecodable.mp4'));
  check('an undecodable file is rejected with a reason, not a generic error', brokenOutcome.n === beforeBroken && !!codecToast && /(kode|codec|dönüştür|convert)/i.test(codecToast), JSON.stringify({ added: brokenOutcome.n - beforeBroken, toast: (codecToast || '').slice(0, 100) }));
  await page.waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length === 0, null, { timeout: 15000 }).catch(() => null); // let the toasts dismiss themselves; removing them by hand corrupts React's tree
  await page.evaluate(() => { const { store } = window.veditor; for (const m of [...store.media.values()]) if (['camera-clip', 'recording'].includes(m.name)) store.removeMedia(m.id); }); // back to the four fixtures for the rest of the run

  // ---- codec fallback: a file this browser cannot decode is converted with the bundled ffmpeg.wasm ----
  // The fixtures are VP8/Opus because that is what a browser can produce; an H.264/AAC MP4 (what phones
  // and WhatsApp hand out) is made here with the same ffmpeg core, then imported like a user's file.
  const nativeH264 = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  const mp4Path = join(outDir, 'phone-clip.mp4');
  const mp4Bytes = await page.evaluate(async (bytes) => {
    const src = new File([new Uint8Array(bytes)], 'clipA.webm', { type: 'video/webm' });
    const out = await window.veditor.ffmpeg.runFFmpeg(src, ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k'], 'out.mp4', { type: 'video/mp4' });
    return [...new Uint8Array(await out.arrayBuffer())];
  }, [...readFileSync(join(fixtures, 'clipA.webm'))]);
  writeFileSync(mp4Path, Buffer.from(mp4Bytes));
  check('ffmpeg.wasm core runs in the browser', mp4Bytes.length > 50000, `${mp4Bytes.length} bytes of H.264/AAC, native support: ${nativeH264 || 'none'}`);

  const mediaBefore = await page.evaluate(() => window.veditor.store.media.size);
  await page.setInputFiles('#fileInput', mp4Path);
  await page.waitForFunction((n) => window.veditor.store.media.size === n + 1, mediaBefore, { timeout: 180000 });
  await page.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 120000 });
  const imported = await page.evaluate(() => { const m = [...window.veditor.store.media.values()].find((x) => x.name === 'phone-clip.mp4'); return { kind: m.kind, duration: +m.duration.toFixed(2), w: m.width, h: m.height, transcoded: !!m.transcoded, thumbs: m.thumbnails.length, peaks: m.peaks ? m.peaks.length : 0, hasAudio: m.hasAudio }; });
  check('an H.264 file imports (converted when the browser lacks the codec)',
    imported.kind === 'video' && approx(imported.duration, 6, 0.3) && imported.w === 640 && imported.thumbs >= 4 && imported.peaks > 100 && imported.hasAudio === true && (nativeH264 ? true : imported.transcoded),
    JSON.stringify(imported));
  await page.evaluate(() => { const { store } = window.veditor; const m = [...store.media.values()].find((x) => x.name === 'phone-clip.mp4'); store.removeMedia(m.id); });

  // ---- place on timeline ----
  const placed = await page.evaluate(() => {
    const { store, addMediaToTimeline } = window.veditor;
    const id = (n) => [...store.media.values()].find((m) => m.name === n).id;
    const v1 = store.firstTrackOfKind('video');
    const a = addMediaToTimeline(id('clipA.webm'), { trackId: v1.id, time: 0 });
    const v2 = store.addTrack('video'); // new top layer
    const b = addMediaToTimeline(id('clipB.webm'), { trackId: v2.id, time: 1 });
    store.updateClip(b.id, { scale: 0.33, x: 32, y: -32, fit: 'contain' }); // PiP top-right
    const tone = addMediaToTimeline(id('tone.wav'), { time: 0.5 }); // auto audio track
    const logo = addMediaToTimeline(id('logo.png'), { time: 6 }); // no track given → primary (bottom) video track, after clipA
    return { clips: store.project.clips.map((c) => ({ id: c.id, track: store.getTrack(c.trackId).kind, trackId: c.trackId, start: c.start, duration: c.duration })), tracks: store.project.tracks.map((t) => t.kind), duration: store.projectDuration(), a: a.id, b: b.id, tone: tone.id, logo: logo.id, v1: v1.id, v2: v2.id };
  });
  check('4 clips placed', placed.clips.length === 4, JSON.stringify(placed.clips));
  check('audio auto-track chosen', placed.clips.find((c) => c.id === placed.tone).track === 'audio');
  check('logo placed on primary video track right after clipA', (() => { const l = placed.clips.find((c) => c.id === placed.logo); return l.trackId === placed.v1 && approx(l.start, 6, 0.3); })());
  check('project duration ~11s', approx(placed.duration, 11, 0.4), String(placed.duration));

  // ---- overlap prevention ----
  const overlap = await page.evaluate(({ a }) => {
    const { store } = window.veditor;
    const clip = store.getClip(a);
    const start = store.findPlacement(clip.trackId, 2, 3, []); // clipA occupies 0–6 → must move after it
    return { start, free: store.isFree(clip.trackId, 2, 3) };
  }, placed);
  check('overlap prevented (placement pushed after clip)', overlap.free === false && overlap.start >= 5.9, JSON.stringify(overlap));

  // ---- split / undo / redo ----
  const split = await page.evaluate(({ a }) => {
    const { store, player, splitSelected } = window.veditor;
    player.seek(2); store.selectClips([a]); splitSelected();
    const after = store.project.clips.length;
    const parts = store.clipsOnTrack(store.getClip(a).trackId).map((c) => ({ start: c.start, duration: c.duration, offset: c.offset }));
    store.undo(); const undone = store.project.clips.length; store.redo(); const redone = store.project.clips.length;
    return { after, parts, undone, redone };
  }, placed);
  check('split creates two parts', split.after === 5 && approx(split.parts[0].duration, 2) && approx(split.parts[1].start, 2) && approx(split.parts[1].offset, 2), JSON.stringify(split.parts));
  check('undo / redo', split.undone === 4 && split.redone === 5);

  // ---- mouse drag: move clipB right by 120px, then trim its right edge ----
  const pps = await page.evaluate(() => window.veditor.tl.pps);
  const bBox = await page.locator(`.clip[data-clip-id="${placed.b}"]`).boundingBox();
  await page.mouse.move(bBox.x + bBox.width / 2, bBox.y + bBox.height / 2);
  await page.mouse.down(); await page.mouse.move(bBox.x + bBox.width / 2 + 60, bBox.y + bBox.height / 2, { steps: 5 }); await page.mouse.move(bBox.x + bBox.width / 2 + 120, bBox.y + bBox.height / 2, { steps: 5 }); await page.mouse.up();
  const afterMove = await page.evaluate(({ b }) => window.veditor.store.getClip(b).start, placed);
  check('drag moves clip', approx(afterMove, 1 + 120 / pps, 0.3), `start=${afterMove.toFixed(2)} expected≈${(1 + 120 / pps).toFixed(2)}`);
  const bBox2 = await page.locator(`.clip[data-clip-id="${placed.b}"]`).boundingBox();
  await page.mouse.move(bBox2.x + bBox2.width - 3, bBox2.y + bBox2.height / 2);
  await page.mouse.down(); await page.mouse.move(bBox2.x + bBox2.width - 43, bBox2.y + bBox2.height / 2, { steps: 6 }); await page.mouse.up();
  const afterTrim = await page.evaluate(({ b }) => window.veditor.store.getClip(b).duration, placed);
  check('trim handle shortens clip', afterTrim < 4 && approx(afterTrim, 4 - 40 / pps, 0.3), `duration=${afterTrim.toFixed(2)}`);
  const hist = await page.evaluate(() => ({ canUndo: window.veditor.store.canUndo(), n: window.veditor.store.history.length }));
  check('drag operations recorded in history', hist.canUndo && hist.n >= 6, JSON.stringify(hist));

  // ---- playback ----
  const play = await page.evaluate(async ({ b }) => {
    const { player, store } = window.veditor;
    player.seek(store.getClip(b).start + 0.2); await player.play();
    await new Promise((r) => setTimeout(r, 1500));
    // give slow decoders (loaded CI machines) a moment: wait until every active visual element has a frame
    for (let i = 0; i < 40 && player._visualClips(player.currentTime).some(({ clip }) => player.nodes.get(clip.id)?.el.readyState < 2); i++) await new Promise((r) => setTimeout(r, 100));
    const t = player.currentTime; const playing = player.playing;
    const g = player.canvas.getContext('2d');
    const px = g.getImageData(player.canvas.width / 2, player.canvas.height / 2, 1, 1).data; // centre of frame → clipA blue
    const pip = g.getImageData(Math.round(player.canvas.width * 0.82), Math.round(player.canvas.height * 0.18), 1, 1).data; // PiP area → clipB
    const actives = [...player.nodes.values()].filter((n) => n.el && n.el.tagName !== 'IMG' && !n.el.paused).length;
    player.pause();
    return { t: t - store.getClip(b).start - 0.2, playing, px: [...px], pip: [...pip], actives, ctxState: player.audio.state };
  }, placed);
  check('clock advances while playing', play.playing && play.t > 1.0 && play.t < 2.0, `elapsed=${play.t.toFixed(2)} audio=${play.ctxState}`);
  check('composite frame shows base video', play.px[2] > 100 && play.px[0] < 80, `centre rgb=${play.px.slice(0, 3)}`);
  check('PiP layer drawn on top', (play.pip[1] > 120 || play.pip[0] > 200), `pip rgb=${play.pip.slice(0, 3)}`);
  check('media elements were playing', play.actives >= 2, `active=${play.actives}`);

  // ---- engine revival (React StrictMode runs effect cleanup + re-run on the same engine instance) ----
  const revive = await page.evaluate(async ({ b }) => {
    const { player, store } = window.veditor;
    player.destroy(); player.attach();
    player.seek(store.getClip(b).start + 0.2); await player.play();
    await new Promise((r) => setTimeout(r, 1200));
    const t = player.currentTime - store.getClip(b).start - 0.2; const playing = player.playing;
    const ui = document.getElementById('timeCurrent').textContent;
    const px = player.canvas.getContext('2d').getImageData(player.canvas.width / 2, player.canvas.height / 2, 1, 1).data;
    const actives = [...player.nodes.values()].filter((n) => n.el && n.el.tagName !== 'IMG' && !n.el.paused).length;
    player.pause();
    return { t, playing, ui, px: [...px], actives };
  }, placed);
  check('player plays again after destroy()+attach()', revive.playing && revive.t > 0.8 && revive.ui !== '00:00.000' && revive.px[2] > 100 && revive.actives >= 2, JSON.stringify(revive));

  // ---- grid view ----
  const grid = await page.evaluate(async ({ b }) => {
    const { player, store } = window.veditor; player.viewMode = 'grid'; player.seek(store.getClip(b).start + 0.5);
    await new Promise((r) => setTimeout(r, 400)); // let both decoders deliver the seeked frame
    for (let i = 0; i < 40 && player._visualClips(player.currentTime).some(({ clip }) => player.nodes.get(clip.id)?.el.readyState < 2); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 50)); // one more frame so the render loop draws the ready frame
    const g = player.canvas.getContext('2d'); const W = player.canvas.width, H = player.canvas.height;
    const left = g.getImageData(Math.round(W * 0.25), Math.round(H * 0.5), 1, 1).data; const right = g.getImageData(Math.round(W * 0.75), Math.round(H * 0.5), 1, 1).data;
    const tm = player.currentTime;
    const visual = player._visualClips(tm).map((v) => { const n = player.nodes.get(v.clip.id); return `${v.track.name}:${v.clip.name}@${v.clip.start.toFixed(2)} rs=${n && n.el.readyState} ct=${n && (+n.el.currentTime).toFixed(2)}`; });
    player.viewMode = 'composite';
    return { left: [...left], right: [...right], tm, visual };
  }, placed);
  check('grid view renders two channels side by side', (grid.left[0] + grid.left[1] + grid.left[2] > 60) && (grid.right[0] + grid.right[1] + grid.right[2] > 60), JSON.stringify(grid));

  // ---- detach audio ----
  const detach = await page.evaluate(({ a }) => {
    const { store, detachAudioSelected } = window.veditor; store.selectClips([a]); detachAudioSelected();
    const orig = store.getClip(a); const audioTracks = store.project.tracks.filter((t) => t.kind === 'audio');
    const copies = store.project.clips.filter((c) => c.mediaId === orig.mediaId && audioTracks.some((t) => t.id === c.trackId));
    return { muted: orig.muted, copies: copies.length, sameStart: copies.some((c) => Math.abs(c.start - orig.start) < 1e-6 && Math.abs(c.duration - orig.duration) < 1e-6) };
  }, placed);
  check('detach audio → copy on audio track, original muted', detach.muted && detach.copies === 1 && detach.sameStart, JSON.stringify(detach));

  // ---- voice-over recording (fake microphone) ----
  await page.evaluate(() => window.veditor.player.seek(3));
  const clipsBefore = await page.evaluate(() => window.veditor.store.project.clips.length);
  await page.click('#btnRecordVoice');
  await page.click('[data-testid=record-start]');
  await page.waitForTimeout(1800);
  await page.click('[data-testid=record-stop]');
  await page.waitForFunction((n) => window.veditor.store.project.clips.length === n + 1, clipsBefore, { timeout: 20000 });
  await page.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 30000 });
  const rec = await page.evaluate(() => { const { store } = window.veditor; const m = [...store.media.values()].find((x) => x.recorded); const c = store.project.clips.find((x) => x.mediaId === m.id); return { kind: m.kind, duration: m.duration, start: c.start, track: store.getTrack(c.trackId).kind }; });
  check('voice-over recorded and placed at playhead on an audio track', rec.kind === 'audio' && rec.duration > 1 && rec.duration < 4 && approx(rec.start, 3, 0.05) && rec.track === 'audio', JSON.stringify(rec));

  // ---- project save / load round trip ----
  const roundtrip = await page.evaluate(() => {
    const { store } = window.veditor; const json = JSON.parse(JSON.stringify(store.toJSON()));
    const before = store.project.clips.length;
    store.loadProject(json.project);
    return { before, after: store.project.clips.length, tracks: store.project.tracks.length, media: json.media.length };
  });
  check('project JSON round trip', roundtrip.before === roundtrip.after && roundtrip.media === 5, JSON.stringify(roundtrip));

  // ---- text layer ----
  const txt = await page.evaluate(async () => {
    const { store, player, addTextClip } = window.veditor;
    player.pause(); player.seek(0.5);
    const c = addTextClip(0.5, 'VEDITOR TEST');
    store.updateClip(c.id, { bgEnabled: true, bgColor: '#ff0000', bgOpacity: 1, color: '#ffffff', fontSize: 12, x: 0, y: 30, transIn: { type: 'none', duration: 0.4 } });
    player.seek(1.5);
    await new Promise((r) => setTimeout(r, 300));
    const g = player.canvas.getContext('2d'); const W = player.canvas.width, H = player.canvas.height;
    // the box is centred at (50%, 80%) and padded around a 12%-high line: sample inside the box just above the glyphs
    const box = g.getImageData(Math.round(W * 0.5), Math.round(H * 0.8 - H * 0.12 * 0.75), 1, 1).data;
    const el = document.querySelector(`.clip[data-clip-id="${c.id}"]`);
    return { kind: c.kind, track: store.getTrack(c.trackId).kind, duration: c.duration, box: [...box], label: el && el.querySelector('.clip-label').textContent, cls: el && el.className };
  });
  check('text layer placed on a video track', txt.kind === 'text' && txt.track === 'video' && txt.duration === 5 && /VEDITOR TEST/.test(txt.label) && /\btext\b/.test(txt.cls), JSON.stringify({ ...txt, box: undefined }));
  check('text layer renders its background box', txt.box[0] > 180 && txt.box[1] < 90 && txt.box[2] < 90, `rgb=${txt.box.slice(0, 3)}`);

  // ---- transitions: cross dissolve between the two halves of clip A, fade-in on clip B ----
  const trans = await page.evaluate(async ({ b, v1 }) => {
    const { store, player } = window.veditor;
    const parts = store.clipsOnTrack(v1).filter((c) => c.kind !== 'text');
    const a2 = parts[1]; // starts at 2.0 right after the first half
    store.updateClip(a2.id, { transIn: { type: 'fade', duration: 1 } });
    const bc = store.getClip(b);
    store.updateClip(b, { transIn: { type: 'fade', duration: 1 }, scale: 1, x: 0, y: 0 });
    const vis = player._visualClips(a2.start + 0.5).map((v) => ({ name: v.clip.name, ext: v.extended }));
    const fx0 = player._transitionFx(bc, bc.start + 0.1), fx1 = player._transitionFx(bc, bc.start + 0.9), fxN = player._transitionFx(bc, bc.start + 2);
    // element of the extended predecessor must be considered active during the blend
    player.seek(a2.start + 0.5); player._syncElements(a2.start + 0.5);
    const prevNode = player.nodes.get(parts[0].id);
    const g = player.canvas.getContext('2d'); const W = player.canvas.width, H = player.canvas.height;
    player.seek(bc.start + 0.1); await new Promise((r) => setTimeout(r, 350)); player.render(bc.start + 0.1);
    const early = g.getImageData(Math.round(W * 0.5), Math.round(H * 0.5), 1, 1).data;
    player.seek(bc.start + 0.95); await new Promise((r) => setTimeout(r, 350)); player.render(bc.start + 0.95);
    const late = g.getImageData(Math.round(W * 0.5), Math.round(H * 0.5), 1, 1).data;
    return { vis, fx0: fx0.alpha, fx1: fx1.alpha, fxN: fxN.alpha, prevGain: prevNode && prevNode.gain ? prevNode.gain.gain.value : null, early: [...early], late: [...late] };
  }, placed);
  check('cross dissolve keeps the previous clip drawn (extended) during the blend', trans.vis.length >= 2 && trans.vis[0].ext === true && trans.vis[1].ext === false && trans.vis.slice(2).every((v) => !v.ext), JSON.stringify(trans.vis));
  check('fade transition ramps alpha 0→1 over its duration', approx(trans.fx0, 0.1, 0.02) && approx(trans.fx1, 0.9, 0.02) && trans.fxN === 1, `alpha=${trans.fx0},${trans.fx1},${trans.fxN}`);
  check('fading-in clip blends over the layer below', trans.early[2] > trans.late[2] + 40 && trans.late[1] > trans.early[1] + 40, `early=${trans.early.slice(0, 3)} late=${trans.late.slice(0, 3)}`);

  // ---- every transition renders, and the two-clip ones move the predecessor too ----
  const allTrans = await page.evaluate(async ({ v1 }) => {
    const { store, player } = window.veditor;
    const parts = store.clipsOnTrack(v1).filter((c) => c.kind !== 'text');
    const a2 = parts[1];
    const keep = { ...a2.transIn };
    const types = ['fade', 'fade-black', 'fade-white', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'push-left', 'push-right', 'push-up', 'push-down', 'reveal-left', 'reveal-right', 'wipe-left', 'wipe-right', 'wipe-up', 'wipe-down', 'barn-h', 'barn-v', 'iris', 'diamond', 'clock', 'blinds-h', 'blinds-v', 'zoom', 'zoom-out', 'cross-zoom', 'spin', 'flip', 'blur', 'pixelate'];
    const failed = [];
    for (const type of types) {
      store.updateClip(a2.id, { transIn: { type, duration: 1 } }, { silent: true });
      try { player.render(a2.start + 0.5); } catch (e) { failed.push(type + ': ' + e.message); }
    }
    store.updateClip(a2.id, { transIn: { type: 'push-left', duration: 1 } }, { silent: true });
    const out = player._outgoingFx(a2, a2.start + 0.5), inc = player._transitionFx(a2, a2.start + 0.5);
    store.updateClip(a2.id, { transIn: { type: 'fade-black', duration: 1 } }, { silent: true });
    const dipOut = player._outgoingFx(a2, a2.start + 0.25), dipIn = player._transitionFx(a2, a2.start + 0.25);
    store.updateClip(a2.id, { transIn: keep });
    const picker = !!document.querySelector('#transInType optgroup');
    return { failed, out: out.dx, inc: inc.dx, dipOut: dipOut.overlay?.alpha, dipIn: dipIn.alpha, n: types.length, picker };
  }, placed);
  check('all 31 transitions render; push moves both clips, dip goes through black',
    allTrans.failed.length === 0 && approx(allTrans.out, -0.5) && approx(allTrans.inc, 0.5) && approx(allTrans.dipOut, 0.5) && allTrans.dipIn === 0,
    JSON.stringify(allTrans));

  // ---- text: font, shadow, reflection; layer opacity; moving / resizing on the preview ----
  const textFx = await page.evaluate(async () => {
    const { store, player, addTextClip } = window.veditor;
    const free = store.projectDuration() + 1;
    player.pause();
    const c = addTextClip(free, 'REFLECT');
    store.updateClip(c.id, { color: '#ffffff', fontSize: 14, y: -20, shadow: false, reflection: false, transIn: { type: 'none', duration: 0.4 }, transOut: { type: 'none', duration: 0.4 } });
    const W = player.canvas.width, H = player.canvas.height, g = player.canvas.getContext('2d');
    const bright = () => { player.render(free + 1); const d = g.getImageData(0, Math.round(H * 0.42), W, Math.round(H * 0.15)).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s; };
    const without = bright();
    store.updateClip(c.id, { reflection: true, reflectionOpacity: 0.8, reflectionLength: 100 });
    const withRefl = bright();
    const b = player.clipBounds(c);
    store.updateClip(c.id, { reflection: false, shadow: true, shadowColor: '#ff0000', shadowOpacity: 1, shadowBlur: 0, shadowX: 10, shadowY: 10 });
    player.render(free + 1);
    // a red copy of the glyphs, offset down-right of the white ones
    const d = g.getImageData(Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)).data;
    let red = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) red++;
    const trackOk = (() => { store.updateTrack(c.trackId, { opacity: 0.5 }); player.render(free + 1); const p = g.getImageData(0, 0, W, H).data; let m = 0; for (let i = 0; i < p.length; i += 4) m = Math.max(m, p[i + 1]); store.updateTrack(c.trackId, { opacity: 1 }); return m; })();
    store.selectClips([c.id]);
    player.seek(free + 1);
    return { id: c.id, without, withRefl, red, trackMax: trackOk, bounds: !!b && b.w > 50 };
  });
  await page.waitForSelector('#transformBox', { timeout: 5000 });
  const tb = await page.locator('#transformBox').boundingBox();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2 + 60, tb.y + tb.height / 2 + 30, { steps: 4 }); await page.mouse.up();
  const corner = await page.locator('#transformBox [data-corner=se]').boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2); await page.mouse.down();
  await page.mouse.move(corner.x + 50, corner.y + 30, { steps: 4 }); await page.mouse.up();
  const moved = await page.evaluate((id) => { const c = window.veditor.store.getClip(id); const r = { x: c.x, y: c.y, scale: c.scale, preview: !!document.querySelector('[data-testid=font-preview]'), fonts: document.querySelectorAll('#textFont option').length }; window.veditor.store.removeClips([id]); return r; }, textFx.id);
  check('text reflection paints a mirror image below the text', textFx.withRefl > textFx.without * 1.05, JSON.stringify(textFx));
  check('text shadow uses its own colour and offset', textFx.red > 50, `red px=${textFx.red}`);
  check('layer opacity dims the whole track', textFx.trackMax > 90 && textFx.trackMax < 170, `max=${textFx.trackMax}`);
  check('the selected layer can be moved and resized on the preview', moved.x > 1 && moved.y > -20 && moved.scale > 1.05 && moved.preview && moved.fonts > 40, JSON.stringify(moved));

  // ---- crop, rotate, mirror, effects, keyframes and the magnifier layer ----
  // a test card: red left half, blue right half, a small white square in the middle
  const card = await page.evaluate(async () => {
    const { store, player, importFiles } = window.veditor;
    player.pause();
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 200;
    const cg = cv.getContext('2d');
    cg.fillStyle = '#ff0000'; cg.fillRect(0, 0, 200, 200); cg.fillStyle = '#0000ff'; cg.fillRect(200, 0, 200, 200); cg.fillStyle = '#ffffff'; cg.fillRect(195, 95, 10, 10);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const [m] = await importFiles([new File([blob], 'testcard.png', { type: 'image/png' })]);
    await new Promise((r) => { const img = store.media.get(m.id).image; if (!img || img.complete) r(); else img.onload = r; });
    const free = store.projectDuration() + 1;
    const top = store.addTrack('video');
    store.project.tracks.splice(store.project.tracks.indexOf(top), 1); store.project.tracks.unshift(top); store.changed('test');
    const c = store.addClip({ trackId: top.id, mediaId: m.id, name: 'testcard', start: free, duration: 4 });
    player._syncNodes();
    const at = free + 1, g = player.canvas.getContext('2d');
    const px = (x, y) => { player.render(at); return [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]; };
    const isRed = (p) => p[0] > 200 && p[1] < 60 && p[2] < 60, isBlue = (p) => p[2] > 200 && p[0] < 60 && p[1] < 60, isDark = (p) => p[0] < 40 && p[1] < 40 && p[2] < 40, isWhite = (p) => p.every((v) => v > 200);
    const out = {};
    out.plain = isRed(px(500, 540)) && isBlue(px(1400, 540));
    store.updateClip(c.id, { cropR: 50 }, { silent: true });
    out.cropped = isRed(px(500, 540)) && isDark(px(1400, 540));
    const fit = player.fitCropPatch(store.getClip(c.id));
    store.updateClip(c.id, fit, { silent: true });
    out.fit = fit; out.fitFills = isRed(px(1400, 540)) && isRed(px(960, 200)) && isDark(px(1800, 540));
    store.updateClip(c.id, { cropR: 0, scale: 1, x: 0, y: 0, rotation: 180 }, { silent: true });
    out.rotated = isBlue(px(500, 540)) && isRed(px(1400, 540));
    store.updateClip(c.id, { rotation: 0, flipH: true }, { silent: true });
    out.flipped = isBlue(px(500, 540));
    store.updateClip(c.id, { flipH: false, grayscale: 100 }, { silent: true });
    const grey = px(500, 540); out.grey = Math.abs(grey[0] - grey[1]) < 12 && Math.abs(grey[1] - grey[2]) < 12 && grey[0] > 20;
    store.updateClip(c.id, { grayscale: 0, blendMode: 'multiply' }, { silent: true });
    out.blend = isRed(px(500, 540)) === false; // red multiplied with the black background goes dark
    store.updateClip(c.id, { blendMode: 'normal' }, { silent: true });
    // a magnifier over the middle enlarges the white square
    const before = px(1040, 540);
    const magTrack = store.addTrack('video');
    store.project.tracks.splice(store.project.tracks.indexOf(magTrack), 1); store.project.tracks.unshift(magTrack);
    const mag = store.addClip({ kind: 'magnifier', trackId: magTrack.id, name: 'lens', start: free, duration: 4, magZoom: 4, magSize: 20 });
    out.magnified = isBlue(before) && isWhite(px(1040, 540)) && isBlue(px(1400, 540));
    out.magKind = mag.kind;
    store.removeClips([mag.id]);
    store.removeTrack(magTrack.id);
    store.selectClips([c.id]);
    player.seek(at);
    return { id: c.id, mediaId: m.id, at, ...out };
  });
  check('crop keeps only part of the picture, and "fit crop" blows it up to fill the frame', card.plain && card.cropped && card.fitFills, JSON.stringify(card));
  check('a layer can be rotated, mirrored, colour-graded and blended', card.rotated && card.flipped && card.grey && card.blend, JSON.stringify(card));
  check('the magnifier layer enlarges what is below it', card.magnified && card.magKind === 'magnifier', JSON.stringify(card));

  // on the preview: crop mode cuts from an edge, the round handle rotates
  await page.waitForSelector('#transformBox #rotateHandle', { timeout: 5000 });
  await page.click('#btnCanvasCrop');
  await page.waitForSelector('#transformBox[data-crop=on] [data-edge=e]', { timeout: 3000 });
  const edge = await page.locator('#transformBox [data-edge=e]').boundingBox();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2); await page.mouse.down();
  await page.mouse.move(edge.x - 80, edge.y + edge.height / 2, { steps: 5 }); await page.mouse.up();
  const cropUi = await page.evaluate((id) => ({ cropR: window.veditor.store.getClip(id).cropR, full: !!document.querySelector('[data-testid=crop-full]') }), card.id);
  await page.click('#btnCanvasCrop');
  await page.waitForSelector('#transformBox[data-crop=off] #rotateHandle', { timeout: 3000 });
  const tbox = await page.locator('#transformBox').boundingBox();
  const rh = await page.locator('#rotateHandle').boundingBox();
  const ccx = tbox.x + tbox.width / 2, ccy = tbox.y + tbox.height / 2;
  await page.mouse.move(rh.x + rh.width / 2, rh.y + rh.height / 2); await page.mouse.down();
  // a quarter turn clockwise: from above the centre to its right
  const rad = Math.hypot(rh.x + rh.width / 2 - ccx, rh.y + rh.height / 2 - ccy);
  for (const a of [20, 45, 70, 90]) await page.mouse.move(ccx + rad * Math.sin(a * Math.PI / 180), ccy - rad * Math.cos(a * Math.PI / 180));
  await page.mouse.up();
  const rotUi = await page.evaluate((id) => window.veditor.store.getClip(id).rotation, card.id);
  check('on the preview, crop mode cuts from an edge and the round handle rotates the layer', cropUi.cropR > 5 && cropUi.full && Math.abs(rotUi - 90) < 1.5, JSON.stringify({ ...cropUi, rotation: rotUi }));

  // keyframes: animating, auto-key from an edit at another time, interpolation and the timeline diamonds
  await page.click('#btnAnimate');
  const anim = await page.evaluate(async (id) => {
    const { store, player } = window.veditor;
    const c = store.getClip(id);
    const k1 = c.keyframes.length;
    player.seek(c.start + 3);
    await new Promise((r) => setTimeout(r, 300));
    return { k1, sections: ['cropSection', 'effectsSection', 'keyframeSection'].every((s) => document.getElementById(s)) };
  }, card.id);
  await page.click('#btnRotLeft');
  const anim2 = await page.evaluate((id) => {
    const { store, player } = window.veditor;
    const c = store.getClip(id);
    const mid = player.clipFrame(c, c.start + 2);
    return { n: c.keyframes.length, rotK: c.keyframes.map((k) => k.rotation), plainRotation: c.rotation, mid: mid.rotation, diamonds: document.querySelectorAll(`.clip[data-id="${id}"] .clip-kfs .kf`).length || document.querySelectorAll('.clip-kfs .kf').length, count: document.getElementById('kfCount')?.textContent };
  }, card.id);
  check('keyframes: an edit at another time adds a keyframe and the frames between are interpolated',
    anim.k1 === 1 && anim.sections && anim2.n === 2 && Math.abs(anim2.rotK[1]) < 1 && Math.abs(anim2.rotK[0] - 90) < 1.5 && anim2.mid > 5 && anim2.mid < 85 && anim2.diamonds >= 2,
    JSON.stringify({ ...anim, ...anim2 }));

  // the magnifier from the timeline toolbar opens its own settings
  await page.click('#btnAddMagnifier');
  await page.waitForSelector('#magnifierSection', { timeout: 3000 });
  const magUi = await page.evaluate(() => { const { store } = window.veditor; const c = store.selectedClips()[0]; const label = document.querySelector('.clip.magnifier .clip-label')?.textContent || ''; store.removeClips([c.id]); return { kind: c.kind, label }; });
  check('the toolbar adds a magnifier layer with its own settings', magUi.kind === 'magnifier' && magUi.label.includes('🔍'), JSON.stringify(magUi));
  await page.evaluate(({ id, mediaId }) => { const { store } = window.veditor; const tr = store.getClip(id).trackId; store.removeMedia(mediaId); store.removeTrack(tr); store.clearSelection(); }, card);

  // ---- after FilmCraft: colour grading, scopes, loudness, markers, ripple edits, captions ----
  const graded = await page.evaluate(async () => {
    const { store, player, importFiles } = window.veditor;
    player.pause();
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
    const cg = cv.getContext('2d'); cg.fillStyle = '#808080'; cg.fillRect(0, 0, 320, 180); cg.fillStyle = '#c03030'; cg.fillRect(0, 0, 80, 180);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const [m] = await importFiles([new File([blob], 'greycard.png', { type: 'image/png' })]);
    await new Promise((r) => { const img = store.media.get(m.id).image; if (!img || img.complete) r(); else img.onload = r; });
    const free = store.projectDuration() + 1;
    const top = store.addTrack('video');
    store.project.tracks.splice(store.project.tracks.indexOf(top), 1); store.project.tracks.unshift(top);
    const c = store.addClip({ trackId: top.id, mediaId: m.id, name: 'greycard', start: free, duration: 3 });
    player._syncNodes();
    const at = free + 1, g = player.canvas.getContext('2d');
    const px = (x, y) => { player.render(at); return [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]; };
    const grade = (p) => store.updateClip(c.id, { grade: { ...store.getClip(c.id).grade, ...p } }, { silent: true });
    const out = { neutral: px(1200, 540), red: px(200, 540) };
    grade({ temperature: 60 }); out.warm = px(1200, 540);
    grade({ temperature: 0, exposure: 1 }); out.bright = px(1200, 540);
    grade({ exposure: 0, saturation: 0 }); out.mono = px(200, 540);
    grade({ saturation: 100, vignetteAmount: -4, vignetteMidpoint: 30 }); out.centre = px(960, 540); out.corner = px(1880, 1040);
    out.gpu = !!document.createElement('canvas').getContext('webgl2');
    store.removeClips([c.id]); store.removeTrack(top.id); store.removeMedia(m.id);
    return out;
  });
  const gr = graded;
  check('the colour grade warms, brightens, desaturates and vignettes the picture (GPU)',
    gr.gpu && Math.abs(gr.neutral[0] - gr.neutral[2]) < 4 && gr.warm[0] > gr.warm[2] + 15 && gr.bright[0] > gr.neutral[0] + 30
      && Math.abs(gr.mono[0] - gr.mono[1]) < 6 && Math.abs(gr.mono[1] - gr.mono[2]) < 6 && gr.corner[0] < gr.centre[0] - 25,
    JSON.stringify(gr));

  // loudness of a known tone: 1 kHz at −20 dBFS peak reads about −23 LUFS (BS.1770's 1 kHz reference)
  const loud = await page.evaluate(async () => {
    const { player } = window.veditor;
    const ctx = player.ensureAudio(); await ctx.resume();
    const osc = ctx.createOscillator(); osc.frequency.value = 1000;
    const amp = ctx.createGain(); amp.gain.value = 0.1;
    const merge = ctx.createChannelMerger(2);
    osc.connect(amp); amp.connect(merge, 0, 0); amp.connect(merge, 0, 1);
    const tap = ctx.createGain(); merge.connect(tap);
    const { LoudnessMeter } = { LoudnessMeter: player.meter.constructor };
    const meter = new LoudnessMeter(ctx, tap);
    osc.start();
    await new Promise((r) => setTimeout(r, 900));
    let rd = null;
    for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 100)); rd = meter.sample(); }
    osc.stop(); tap.disconnect();
    return { m: rd.momentary, peak: rd.peak, running: ctx.state };
  });
  // stereo tone at −23 LUFS per channel sums to about −20 LUFS
  check('the loudness meter reads a −20 dBFS stereo 1 kHz tone at about −20 LUFS, peak −20 dBFS',
    Math.abs(loud.m - -20) < 1.2 && Math.abs(loud.peak[0] - -20) < 1 && Math.abs(loud.peak[1] - -20) < 1, JSON.stringify(loud));

  // the scopes panel draws the composed frame
  await page.locator('.dv-tab', { hasText: 'Scope' }).first().click();
  await page.waitForSelector('#scopeCanvas', { timeout: 5000 });
  await page.waitForTimeout(500);
  const scopeLit = async () => page.evaluate(() => { const c = document.getElementById('scopeCanvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 120) n++; return { n, mode: c.dataset.mode }; });
  const wave = await scopeLit();
  await page.selectOption('#scopeMode', 'vectorscope');
  await page.waitForTimeout(500);
  const vec = await scopeLit();
  await page.selectOption('#scopeMode', 'waveform');
  check('the scopes panel shows a waveform and a vectorscope of the frame, with loudness meters', wave.n > 50 && vec.mode === 'vectorscope' && vec.n > 20 && !!(await page.$('#loudnessMeter #loudI')), JSON.stringify({ wave, vec }));
  await page.locator('.dv-tab', { hasText: 'Medya' }).first().click().catch(() => {});

  // markers from the keyboard, on the ruler, in the inspector and as CSV
  await page.evaluate(() => { const { player, store } = window.veditor; player.pause(); store.clearSelection(); player.seek(1.25); document.activeElement?.blur?.(); });
  await page.keyboard.press('m');
  await page.evaluate(() => window.veditor.player.seek(3));
  await page.keyboard.press('m');
  await page.evaluate(() => window.veditor.player.seek(0));
  await page.keyboard.press('Shift+m');
  const mk = await page.evaluate(() => { const { store, player } = window.veditor; return { n: store.project.markers.length, t: player.currentTime, sel: store.selection.markerId === store.sortedMarkers()[0]?.id, inspector: !!document.getElementById('markerInspector'), csv: store.markersCsv() }; });
  await page.fill('#markerName', 'Açılış, "ilk" sahne');
  await page.keyboard.press('Enter');
  const csv = await page.evaluate(() => window.veditor.store.markersCsv());
  check('markers: M adds one at the playhead, Shift+M steps to the next, the inspector renames, CSV lists them',
    mk.n === 2 && Math.abs(mk.t - 1.25) < 0.01 && mk.sel && mk.inspector && /^Name,In,Out/.test(mk.csv) && csv.includes('"Açılış, ""ilk"" sahne"') && csv.split('\r\n').filter(Boolean).length === 3,
    JSON.stringify({ ...mk, csv }));
  await page.evaluate(() => { const { store } = window.veditor; for (const m of [...store.project.markers]) store.removeMarker(m.id); store.clearSelection(); });

  // ripple delete, close gap, ripple trim (Q / W)
  const ripple = await page.evaluate(() => {
    const { store, player } = window.veditor;
    const base = store.projectDuration() + 5;
    const tr = store.addTrack('video');
    const mk = (s, d) => store.addClip({ kind: 'text', text: 'R' + s, trackId: tr.id, start: base + s, duration: d });
    const a = mk(0, 2), b = mk(2, 2), c = mk(4, 2), e = mk(8, 2);
    store.rippleDelete([b.id]);
    const afterRipple = { c: store.getClip(c.id).start - base, e: store.getClip(e.id).start - base, a: store.getClip(a.id).start - base };
    const closed = store.closeGap([tr.id], base + 5);
    const afterClose = store.getClip(e.id).start - base;
    const cs = store.getClip(c.id).start;
    const q = store.rippleTrim([c.id], cs + 0.5, 'start');
    const afterQ = { start: store.getClip(c.id).start - cs, dur: store.getClip(c.id).duration };
    store.rippleTrim([c.id], cs + 1, 'end');
    const afterW = store.getClip(c.id).duration;
    player.pause();
    store.removeTrack(tr.id);
    return { afterRipple, closed, afterClose, q, afterQ, afterW };
  });
  check('ripple delete, close gap and Q / W ripple trims close the holes they leave',
    approx(ripple.afterRipple.c, 2, 0.001) && approx(ripple.afterRipple.e, 6, 0.001) && ripple.afterRipple.a === 0 && ripple.closed === 1 && approx(ripple.afterClose, 4, 0.001) && ripple.q === 1 && approx(ripple.afterQ.start, 0, 0.001) && approx(ripple.afterQ.dur, 1.5, 0.001) && approx(ripple.afterW, 1, 0.001),
    JSON.stringify(ripple));

  // captions: an SRT file becomes a caption track, and the track exports back as SRT / WebVTT
  const srt = '1\r\n00:00:01,000 --> 00:00:02,500\r\nMerhaba <i>dünya</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nİkinci satır\r\nüçüncü\r\n';
  const cc = await page.evaluate(async (text) => {
    const { store, importCaptions } = window.veditor;
    const tr = await importCaptions(new File([text], 'film.srt', { type: 'application/x-subrip' }));
    const clips = store.clipsOnTrack(tr.id).map((c) => ({ s: c.start, d: Math.round(c.duration * 1000) / 1000, text: c.text, bg: c.bgEnabled }));
    return { id: tr.id, name: tr.name, clips, sel: store.selection.trackId === tr.id };
  }, srt);
  await page.waitForSelector('[data-testid=caption-export] #btnExportVTT', { timeout: 3000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExportVTT')]);
  const vtt = readFileSync(await dl.path(), 'utf8');
  check('an SRT file imports as a caption track and exports back as WebVTT',
    cc.clips.length === 2 && cc.clips[0].s === 1 && cc.clips[0].d === 1.5 && cc.clips[0].text === 'Merhaba dünya' && cc.clips[1].text === 'İkinci satır\nüçüncü' && cc.clips[0].bg
      && vtt.startsWith('WEBVTT') && vtt.includes('00:00:01.000 --> 00:00:02.500\nMerhaba dünya') && vtt.includes('00:00:03.000 --> 00:00:04.000'),
    JSON.stringify({ cc, vtt: vtt.slice(0, 120) }));
  await page.evaluate((id) => { const { store } = window.veditor; store.removeTrack(id); store.clearSelection(); }, cc.id);

  // ---- curves and clip audio effects ----
  const curveCard = await page.evaluate(async () => {
    const { store, player, importFiles } = window.veditor;
    player.pause();
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
    const cg = cv.getContext('2d'); cg.fillStyle = '#404040'; cg.fillRect(0, 0, 160, 180); cg.fillStyle = '#c0c0c0'; cg.fillRect(160, 0, 160, 180);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const [m] = await importFiles([new File([blob], 'curvecard.png', { type: 'image/png' })]);
    await new Promise((r) => { const img = store.media.get(m.id).image; if (!img || img.complete) r(); else img.onload = r; });
    const free = store.projectDuration() + 1;
    const top = store.addTrack('video');
    store.project.tracks.splice(store.project.tracks.indexOf(top), 1); store.project.tracks.unshift(top);
    const c = store.addClip({ trackId: top.id, mediaId: m.id, name: 'curvecard', start: free, duration: 3 });
    player._syncNodes();
    const at = free + 1, g = player.canvas.getContext('2d');
    const px = (x) => { player.render(at); return [...g.getImageData(x, 540, 1, 1).data.slice(0, 3)]; };
    const curves = (cv2) => store.updateClip(c.id, { grade: { ...store.getClip(c.id).grade, curves: { luma: [[0, 0], [1, 1]], red: [[0, 0], [1, 1]], green: [[0, 0], [1, 1]], blue: [[0, 0], [1, 1]], ...cv2 } } }, { silent: true });
    const out = { dark: px(400), light: px(1500) };
    curves({ luma: [[0, 0], [0.25, 0.12], [0.75, 0.9], [1, 1]] }); out.sDark = px(400); out.sLight = px(1500);
    curves({ invert: 1, luma: [[0, 1], [1, 0]] }); out.inv = px(400);
    curves({}); out.back = px(400);
    store.selectClips([c.id]); player.seek(at);
    return { id: c.id, mediaId: m.id, trackId: top.id, at, ...out };
  });
  check('RGB curves: an S-curve deepens the darks and lifts the lights, a negative curve inverts',
    curveCard.sDark[0] < curveCard.dark[0] - 15 && curveCard.sLight[0] > curveCard.light[0] + 10 && curveCard.inv[0] > 170 && curveCard.back[0] === curveCard.dark[0],
    JSON.stringify(curveCard));

  // the curve editor: drag the red curve up in the middle, then one undo takes the whole drag back
  await page.waitForSelector('#curveEditor', { timeout: 5000 });
  // give the settings panel room for the whole graph, then bring it into view
  await page.evaluate(() => { window.veditor.dock?.api.getPanel('inspector')?.group.api.setSize({ height: 700 }); });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('[data-testid=curve-graph]').scrollIntoView({ block: 'center' }));
  await page.click('#curveEditor [data-curve=red]');
  const graph = await page.locator('[data-testid=curve-graph]').boundingBox();
  await page.mouse.move(graph.x + graph.width * 0.25, graph.y + graph.height * 0.75); await page.mouse.down();
  for (const k of [0.7, 0.62, 0.55, 0.5]) await page.mouse.move(graph.x + graph.width * 0.25, graph.y + graph.height * k);
  await page.mouse.up();
  const curveUi = await page.evaluate(({ id, at }) => {
    const { store, player } = window.veditor;
    const red = store.getClip(id).grade.curves.red;
    player.render(at);
    const p = [...player.canvas.getContext('2d').getImageData(400, 540, 1, 1).data.slice(0, 3)];
    store.undo();
    return { red, p, afterUndo: store.getClip(id).grade.curves.red.length, points: document.querySelectorAll('#curveEditor [data-point]').length };
  }, curveCard);
  check('the curve editor adds a point where the graph is dragged, the picture follows, and one undo removes it',
    curveUi.red.length === 3 && Math.abs(curveUi.red[1][0] - 0.25) < 0.03 && curveUi.red[1][1] > 0.45 && curveUi.p[0] > curveUi.p[1] + 40 && curveUi.afterUndo === 2,
    JSON.stringify(curveUi));
  await page.evaluate(({ id, mediaId, trackId }) => { const { store } = window.veditor; store.removeClips([id]); store.removeTrack(trackId); store.removeMedia(mediaId); store.clearSelection(); }, curveCard);
  await page.evaluate(() => window.veditor.dock?.reset());
  await page.waitForTimeout(300);

  // audio effects rendered offline: each one does what it says on a known signal
  const afx = await page.evaluate(async () => {
    const { build } = window.veditor.audioFx;
    const rms = (d, from = 0) => { let s = 0; for (let i = from; i < d.length; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, d.length - from)); };
    const render = async (fx, make, seconds = 1) => {
      const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100);
      const src = make(ctx);
      const chain = build(ctx, { highPass: 0, lowPass: 0, eqLow: 0, eqMid: 0, eqMidFreq: 1000, eqHigh: 0, compOn: false, compThreshold: -24, compRatio: 4, compAttack: 10, compRelease: 250, compMakeup: 0, delayTime: 0.3, delayFeedback: 0.35, delayMix: 0, reverbDecay: 2, reverbMix: 0, pan: 0, ...fx });
      src.connect(chain.input); chain.output.connect(ctx.destination);
      const buf = await ctx.startRendering();
      return [buf.getChannelData(0), buf.getChannelData(1)];
    };
    const sine = (f, a = 0.5) => (ctx) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = a; o.connect(g); o.start(); return g; };
    const click = (ctx) => { const b = ctx.createBuffer(1, 441, 44100); b.getChannelData(0).fill(0.8); const s = ctx.createBufferSource(); s.buffer = b; s.start(); return s; };
    const ratio = async (fx, src) => rms((await render(fx, src))[0], 4410) / rms((await render({}, src))[0], 4410);
    return {
      highPass: await ratio({ highPass: 1000 }, sine(100)),
      lowPass: await ratio({ lowPass: 500 }, sine(5000)),
      bass: await ratio({ eqLow: 12 }, sine(60)),
      comp: await ratio({ compOn: true, compThreshold: -30, compRatio: 10, compAttack: 1 }, sine(440, 0.9)),
      panRight: await (async () => { const [l, r] = await render({ pan: -1 }, sine(440)); return { l: rms(l), r: rms(r) }; })(),
      reverbTail: rms((await render({ reverbMix: 0.6, reverbDecay: 2 }, click))[0], 22050),
      dryTail: rms((await render({}, click))[0], 22050),
      echo: await (async () => { const [l] = await render({ delayMix: 0.8, delayTime: 0.25, delayFeedback: 0 }, click); let m = 0; for (let i = 11000; i < 11500; i++) m = Math.max(m, Math.abs(l[i])); return m; })(),
    };
  });
  check('clip audio effects: high/low-pass cut, the EQ boosts, the compressor tames, pan, echo and reverb work',
    afx.highPass < 0.1 && afx.lowPass < 0.1 && afx.bass > 2.5 && afx.comp < 0.7 && afx.panRight.r < 0.001 && afx.panRight.l > 0.3 && afx.reverbTail > 0.001 && afx.dryTail < 1e-6 && afx.echo > 0.3,
    JSON.stringify(afx));

  // in the player, a clip gets an effect chain only while it has an effect
  const routed = await page.evaluate(() => {
    const { store, player } = window.veditor;
    player.ensureAudio(); player._syncNodes();
    const c = store.project.clips.find((x) => player.nodes.get(x.id)?.src);
    if (!c) return { found: false };
    const n = player.nodes.get(c.id);
    store.updateClip(c.id, { audioFx: { ...c.audioFx, pan: 0.5 } }, { silent: true }); player._syncElements(player.currentTime);
    const on = !!n.fx;
    store.updateClip(c.id, { audioFx: { ...c.audioFx, pan: 0 } }, { silent: true }); player._syncElements(player.currentTime);
    return { found: true, on, off: !n.fx };
  });
  check('a clip is routed through its effect chain only while an effect is set', routed.found && routed.on && routed.off, JSON.stringify(routed));

  // ---- three-point editing: In / Out on the source, insert (,), overwrite (.), lift (;), extract (') ----
  const tpSetup = await page.evaluate(() => {
    const { store, player } = window.veditor;
    player.pause();
    const media = [...store.media.values()].find((m) => m.name === 'clipA.webm');
    const base = Math.ceil(store.projectDuration()) + 3;
    const tr = store.addTrack('video');
    const a = store.addClip({ trackId: tr.id, kind: 'text', text: 'A', start: base, duration: 2 });
    const b = store.addClip({ trackId: tr.id, kind: 'text', text: 'B', start: base + 2, duration: 2 });
    return { mediaId: media.id, base, tr: tr.id, a: a.id, b: b.id };
  });
  await page.click(`.media-card[data-id="${tpSetup.mediaId}"]`);
  await page.waitForSelector('#sourceMarks');
  const arm = () => page.evaluate(({ mediaId, base, tr }) => {
    const { store, player } = window.veditor;
    store.selectTrack(tr);
    store.setSourceMark(mediaId, 'in', 1); store.setSourceMark(mediaId, 'out', 2.5);
    player.seek(base + 1);
    document.activeElement?.blur?.();
  }, tpSetup);
  const onTrack = () => page.evaluate(({ tr, base }) => window.veditor.store.clipsOnTrack(tr).map((c) => ({ k: c.kind === 'text' ? c.text : 'M', s: Math.round((c.start - base) * 1000) / 1000, d: Math.round(c.duration * 1000) / 1000, o: c.kind === 'media' ? c.offset : undefined })), tpSetup);
  await arm();
  const marksUi = await page.evaluate(() => ({ in: document.getElementById('sourceMarks').dataset.in, out: document.getElementById('sourceMarks').dataset.out, range: document.getElementById('sourceMarkRange')?.textContent }));
  await page.keyboard.press(',');
  const inserted = await onTrack();
  await page.evaluate(() => window.veditor.store.undo());
  const undone = await onTrack();
  await arm();
  await page.click('#btnOverwriteEdit');
  const overwritten = await onTrack();
  await page.evaluate(() => window.veditor.store.undo());
  // the timeline's own In / Out: I and O at the playhead, then lift and extract
  const programMark = async (sec, key) => { await page.evaluate(({ base, sec }) => { const { store, player } = window.veditor; store.setActiveMonitor('program'); player.seek(base + sec); document.activeElement?.blur?.(); }, { base: tpSetup.base, sec }); await page.keyboard.press(key); };
  await programMark(0.5, 'i'); await programMark(1.5, 'o');
  const range = await page.evaluate(() => ({ ...window.veditor.store.programMarks, shown: !!document.querySelector('#tlRange:not([hidden])'), buttons: !!document.getElementById('btnLift') && !!document.getElementById('btnExtract') }));
  await page.keyboard.press(';');
  const lifted = await onTrack();
  await page.evaluate(() => window.veditor.store.undo());
  await programMark(0.5, 'i'); await programMark(1.5, 'o');
  await page.keyboard.press("'");
  const extracted = await onTrack();
  await page.evaluate(({ tr, mediaId }) => { const { store } = window.veditor; store.removeTrack(tr); store.clearMarks('source', mediaId); store.clearMarks('program'); store.clearSelection(); }, tpSetup);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  check('three-point insert: the marked source range goes in at the playhead and pushes the rest along; one undo',
    marksUi.in === '1' && marksUi.out === '2.5' && same(inserted, [{ k: 'A', s: 0, d: 1 }, { k: 'M', s: 1, d: 1.5, o: 1 }, { k: 'A', s: 2.5, d: 1 }, { k: 'B', s: 3.5, d: 2 }]) && same(undone, [{ k: 'A', s: 0, d: 2 }, { k: 'B', s: 2, d: 2 }]),
    JSON.stringify({ marksUi, inserted, undone }));
  check('three-point overwrite replaces what is under the range, without moving anything',
    same(overwritten, [{ k: 'A', s: 0, d: 1 }, { k: 'M', s: 1, d: 1.5, o: 1 }, { k: 'B', s: 2.5, d: 1.5 }]), JSON.stringify(overwritten));
  check('lift leaves a gap in the In–Out range, extract closes it',
    range.in != null && range.out != null && range.shown && range.buttons
      && same(lifted, [{ k: 'A', s: 0, d: 0.5 }, { k: 'A', s: 1.5, d: 0.5 }, { k: 'B', s: 2, d: 2 }])
      && same(extracted, [{ k: 'A', s: 0, d: 0.5 }, { k: 'A', s: 0.5, d: 0.5 }, { k: 'B', s: 1, d: 2 }]),
    JSON.stringify({ range, lifted, extracted }));

  // ---- auto-save: a tab that closes comes back from this browser's storage ----
  {
    const ctxA = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR' });
    const pa = await ctxA.newPage();
    await pa.goto(base + '/video-editor');
    await pa.waitForFunction(() => window.veditor && window.veditor.store);
    await pa.setInputFiles('#fileInput', join(fixtures, 'clipB.webm'));
    await pa.waitForFunction(() => [...window.veditor.store.media.values()].some((m) => !m.analyzing), null, { timeout: 30000 });
    await pa.evaluate(() => { const { store, addMediaToTimeline, addTextClip } = window.veditor; const m = [...store.media.values()][0]; addMediaToTimeline(m.id, { time: 0 }); addTextClip(1, 'KAYIT'); store.project.name = 'Otomatik Test'; store.changed('name'); });
    await pa.waitForSelector('#autosaveStatus[data-state=saved]', { timeout: 10000 });
    const savedLabel = await pa.textContent('#autosaveStatus');
    await pa.close();
    const pb = await ctxA.newPage();
    await pb.goto(base + '/video-editor');
    await pb.waitForSelector('#restoreBanner', { timeout: 10000 });
    const banner = await pb.textContent('#restoreBanner');
    await pb.click('#btnRestoreSession');
    await pb.waitForFunction(() => window.veditor.store.project.clips.length === 2 && [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 30000 });
    const back = await pb.evaluate(() => { const { store } = window.veditor; const media = [...store.media.values()]; return { name: store.project.name, clips: store.project.clips.map((c) => c.kind), linked: store.project.clips.filter((c) => c.kind === 'media').every((c) => store.media.has(c.mediaId)), media: media.map((m) => m.name), banner: !!document.getElementById('restoreBanner') }; });
    check('auto-save keeps the project and its media in the browser, and a new tab restores them',
      /Otomatik kaydedildi/.test(savedLabel) && /Otomatik Test/.test(banner) && back.name === 'Otomatik Test' && back.clips.includes('media') && back.clips.includes('text') && back.linked && back.media[0] === 'clipB.webm' && !back.banner,
      JSON.stringify({ savedLabel, banner, back }));
    await ctxA.close();
  }

  // ---- the playhead is a handle of its own, and a double click on a layer opens its properties ----
  const before = await page.evaluate(() => { const { store, player } = window.veditor; player.pause(); player.seek(1); store.clearSelection(); return { starts: store.project.clips.map((c) => c.start), sel: store.selection.clipIds.size }; });
  await page.waitForTimeout(200);
  const grip = await page.locator('#tlPlayheadHit').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 140); await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + 140, { steps: 6 }); await page.mouse.up();
  const afterGrip = await page.evaluate(() => { const { store, player } = window.veditor; return { t: player.currentTime, starts: store.project.clips.map((c) => c.start), sel: store.selection.clipIds.size }; });
  check('the playhead can be grabbed anywhere along it and dragged without moving clips',
    afterGrip.t > 1.5 && JSON.stringify(afterGrip.starts) === JSON.stringify(before.starts) && afterGrip.sel === 0,
    JSON.stringify({ t: afterGrip.t, moved: JSON.stringify(afterGrip.starts) !== JSON.stringify(before.starts), sel: afterGrip.sel }));
  const cv = await page.locator('#previewStage canvas').boundingBox();
  await page.mouse.dblclick(cv.x + cv.width / 2, cv.y + cv.height / 2);
  await page.waitForTimeout(400);
  const dbl = await page.evaluate(() => ({ sel: window.veditor.store.selectedClips().map((c) => c.kind), title: document.getElementById('inspectorTitle')?.textContent, playing: window.veditor.player.playing }));
  check('double-clicking a layer on the preview selects it and opens its properties', dbl.sel.length === 1 && dbl.title === 'Klip' && !dbl.playing, JSON.stringify(dbl));
  await page.evaluate(() => window.veditor.store.clearSelection());

  // ---- dockable panels ----
  const box = () => page.evaluate(() => {
    const rect = (id) => { const el = document.getElementById(id); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    const panels = {};
    for (const id of ['libraryPanel', 'previewPanel', 'inspectorPanel', 'sourcePanel', 'timelinePanel']) panels[id] = rect(id);
    return { docW: document.documentElement.scrollWidth, vw: window.innerWidth, vh: window.innerHeight, lang: document.documentElement.lang, title: document.getElementById('inspectorTitle').textContent, panels, tabs: [...document.querySelectorAll('.dv-tab')].map((t) => t.textContent.trim()) };
  });
  const layout = await box();
  const p = layout.panels;
  check('layout fits the viewport (every panel visible, no horizontal overflow)',
    layout.docW <= layout.vw && Object.values(p).every((b) => b && b.w > 60 && b.h > 60 && b.right <= layout.vw + 1 && b.bottom <= layout.vh + 1),
    JSON.stringify({ docW: layout.docW, vw: layout.vw, panels: p }));
  check('the default arrangement: settings top-left, the source player under it, the timeline across the bottom',
    layout.tabs.length === 6 && p.inspectorPanel.x < p.previewPanel.x && p.sourcePanel.x === p.inspectorPanel.x && p.sourcePanel.y >= p.inspectorPanel.bottom - 40
      && p.timelinePanel.y >= p.previewPanel.bottom - 40 && p.timelinePanel.w > layout.vw * 0.9 && p.libraryPanel.x > p.previewPanel.x,
    JSON.stringify({ tabs: layout.tabs, inspector: p.inspectorPanel, source: p.sourcePanel, timeline: p.timelinePanel }));

  // ---- source player: shows what is selected or dropped, and never plays over the timeline ----
  const clipAId = await page.evaluate(() => [...window.veditor.store.media.values()].find((m) => m.name === 'clipA.webm').id);
  await page.click(`.media-card[data-id="${clipAId}"]`);
  const sourcePlay = await page.evaluate(async () => {
    const v = document.getElementById('sourceVideo');
    if (!v) return { shown: false };
    await window.veditor.player.play();           // the timeline monitor is running…
    const timelineWas = window.veditor.player.playing;
    await v.play().catch(() => {});               // …and must stand down when the source plays
    await new Promise((r) => setTimeout(r, 800));
    const out = { shown: true, blob: v.currentSrc.startsWith('blob:'), t: v.currentTime, name: document.querySelector('#sourcePanel h2').textContent, timelineWas, timelineNow: window.veditor.player.playing };
    v.pause();
    return out;
  });
  check('the source player plays the selected clip and stops the timeline monitor',
    sourcePlay.shown && sourcePlay.blob && sourcePlay.t > 0.2 && sourcePlay.name === 'clipA.webm' && sourcePlay.timelineWas === true && sourcePlay.timelineNow === false,
    JSON.stringify(sourcePlay));

  const droppedOnSource = await page.evaluate(async (bytes) => {
    const stage = document.getElementById('sourceStage');
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(bytes)], 'dropped-clip.webm', { type: 'video/webm' }));
    stage.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    stage.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const shown = () => document.querySelector('#sourcePanel h2').textContent === 'dropped-clip.webm' && !!document.getElementById('sourceVideo')?.getAttribute('src')?.startsWith('blob:');
    for (let i = 0; i < 100 && !shown(); i++) await new Promise((r) => setTimeout(r, 100));
    return { name: document.querySelector('#sourcePanel h2').textContent, inLibrary: [...window.veditor.store.media.values()].some((m) => m.name === 'dropped-clip.webm'), src: !!document.getElementById('sourceVideo')?.getAttribute('src')?.startsWith('blob:') };
  }, [...readFileSync(join(fixtures, 'clipB.webm'))]);
  check('a file dropped on the source player is imported and shown there', droppedOnSource.name === 'dropped-clip.webm' && droppedOnSource.inLibrary && droppedOnSource.src === true, JSON.stringify(droppedOnSource));
  await page.evaluate(() => { const { store } = window.veditor; const m = [...store.media.values()].find((x) => x.name === 'dropped-clip.webm'); if (m) store.removeMedia(m.id); });

  // ---- panels can be hidden, brought back, rearranged and reset ----
  await page.click('#btnLayout');
  await page.click('#layoutMenu [data-panel="source"]');
  await page.waitForTimeout(250);
  const hidden = await page.evaluate(() => !!document.getElementById('sourcePanel'));
  await page.click('#layoutMenu [data-panel="source"]');
  await page.waitForTimeout(250);
  const restored = await page.evaluate(() => !!document.getElementById('sourcePanel'));
  await page.keyboard.press('Escape');
  check('the layout menu hides a panel and brings it back', hidden === false && restored === true, JSON.stringify({ hidden, restored }));

  // a panel closed with its own × button must lose its tick in the layout menu too
  await page.locator('.dv-tab').filter({ hasText: await page.evaluate(() => window.veditor.dock.api.getPanel('source').title) }).first().hover();
  await page.evaluate(() => { const tab = [...document.querySelectorAll('.dv-tab')].find((el) => el.textContent.includes(window.veditor.dock.api.getPanel('source').title)); tab.querySelector('.dv-default-tab-action').click(); });
  await page.waitForTimeout(250);
  await page.click('#btnLayout');
  await page.waitForSelector('#layoutMenu');
  const afterX = await page.evaluate(() => ({ panel: !!document.getElementById('sourcePanel'), state: document.querySelector('#layoutMenu [data-panel="source"]').getAttribute('data-state'), others: document.querySelector('#layoutMenu [data-panel="preview"]').getAttribute('data-state') }));
  await page.click('#layoutMenu [data-panel="source"]');
  await page.waitForTimeout(250);
  const backTick = await page.evaluate(() => ({ panel: !!document.getElementById('sourcePanel'), state: document.querySelector('#layoutMenu [data-panel="source"]').getAttribute('data-state') }));
  await page.keyboard.press('Escape');
  check('closing a panel with its × clears its tick in the layout menu',
    afterX.panel === false && afterX.state === 'unchecked' && afterX.others === 'checked' && backTick.panel && backTick.state === 'checked',
    JSON.stringify({ afterX, backTick }));

  // selecting a picture layer on the timeline brings a closed properties panel back
  await page.evaluate(() => { window.veditor.store.clearSelection(); window.veditor.dock.api.getPanel('inspector').api.close(); });
  await page.waitForTimeout(250);
  const closedFirst = await page.evaluate(() => !document.getElementById('inspectorPanel'));
  const videoClip = await page.evaluate(() => { const { store } = window.veditor; const c = store.project.clips.find((x) => store.getTrack(x.trackId)?.kind === 'video' && x.kind !== 'text'); return c.id; });
  await page.locator(`.clip[data-clip-id="${videoClip}"]`).click({ position: { x: 30, y: 30 } });
  await page.waitForTimeout(400);
  const reopened = await page.evaluate(() => ({ panel: !!document.getElementById('inspectorPanel'), title: document.getElementById('inspectorTitle')?.textContent, sel: window.veditor.store.selection.clipIds.size }));
  check('selecting a video clip on the timeline reopens the closed properties panel', closedFirst && reopened.panel && reopened.title === 'Klip' && reopened.sel === 1, JSON.stringify({ closedFirst, ...reopened }));

  // A real drag of a tab, the way a user rearranges the workspace. Playwright's drag support is
  // what drives it: hand-rolled mouse moves depend on the compositor starting a native drag within
  // a guessed delay, which a loaded CI machine does not do. What is asserted is the outcome a user
  // would see – the two panels end up in one group – rather than the indicator drawn on the way.
  const sourceTitle = await page.evaluate(() => window.veditor.dock.api.getPanel('source').title);
  const groupsBefore = await page.evaluate(() => window.veditor.dock.api.groups.length);
  await page.locator('.dv-tab').filter({ hasText: sourceTitle }).first().dragTo(page.locator('#previewPanel'));
  await page.waitForFunction((n) => window.veditor.dock.api.groups.length === n, groupsBefore - 1, { timeout: 15000 }).catch(() => {});
  const dragged = await page.evaluate(() => ({
    groups: window.veditor.dock.api.groups.length,
    group: window.veditor.dock.api.getPanel('source').group.panels.map((x) => x.id),
    saved: (localStorage.getItem('veditor.layout.v1') || '').includes('"source"'),
  }));
  check('a panel tab can be dragged onto another panel, and the arrangement is stored',
    dragged.groups === groupsBefore - 1 && dragged.group.includes('source') && dragged.group.includes('preview') && dragged.saved,
    JSON.stringify({ groupsBefore, ...dragged }));

  await page.evaluate(() => window.veditor.dock.reset());
  await page.waitForTimeout(600);
  const afterReset = await box();
  check('the default arrangement can be restored, with its original proportions',
    afterReset.panels.libraryPanel.x > afterReset.panels.previewPanel.x && afterReset.panels.sourcePanel.x === afterReset.panels.inspectorPanel.x && afterReset.tabs.length === 6
      && approx(afterReset.panels.inspectorPanel.w, p.inspectorPanel.w, 2) && approx(afterReset.panels.libraryPanel.w, p.libraryPanel.w, 2) && approx(afterReset.panels.sourcePanel.h, p.sourcePanel.h, 2),
    JSON.stringify(afterReset.panels));
  check('Turkish locale picks Turkish UI', layout.lang === 'tr' && /Özellikler|Klip|Kanal|Proje/.test(layout.title), layout.title);
  await page.screenshot({ path: join(outDir, 'editor.png') });

  // ---- UI-level checks: inspector, context menu, export dialog ----
  await page.click(`.clip[data-clip-id="${placed.b}"]`);
  const insp = await page.evaluate(() => ({ title: document.getElementById('inspectorTitle').textContent, ranges: document.querySelectorAll('#inspectorBody [data-slot=slider]').length, presets: document.querySelectorAll('#inspectorBody [data-testid=layout-presets] button').length }));
  check('inspector shows clip properties', /Klip/.test(insp.title) && insp.ranges >= 4 && insp.presets >= 7, JSON.stringify(insp));
  await page.click(`.clip[data-clip-id="${placed.b}"]`, { button: 'right' });
  await page.waitForSelector('#contextMenu', { timeout: 5000 }).catch(() => null);
  const menuItems = await page.evaluate(() => { const m = document.getElementById('contextMenu'); return m ? m.querySelectorAll('[data-slot=context-menu-item]').length : 0; });
  check('context menu opens on right-click', menuItems >= 6, `items=${menuItems}`);
  await page.keyboard.press('Escape');
  await page.click('#btnExport');
  await page.selectOption('#exFormat', { index: await page.evaluate(() => [...document.querySelectorAll('#exFormat option')].findIndex((o) => /VP8/.test(o.textContent))) });
  await page.keyboard.press('Escape'); await page.waitForSelector('#exportChooser', { state: 'detached' });
  await page.evaluate(() => { const { store } = window.veditor; store.pushHistory(); for (const c of store.project.clips) { if (c.start >= 2) { store.removeClips([c.id], { silent: true }); continue; } if (c.start + c.duration > 2) c.duration = 2 - c.start; } store.changed('trim-for-ui-test'); });
  const sizeBefore = await page.evaluate(() => [window.veditor.store.project.width, window.veditor.store.project.height]);
  // stopping it leaves no file behind
  let downloads = 0; page.on('download', () => downloads++);
  await page.evaluate(() => { const c = window.veditor.exporter, run = c.run; c.run = function (o, p) { c.run = run; return run.call(c, { ...o, realtime: true }, p); }; }); // slow enough to be stopped
  await page.click('#btnExport'); await page.click('#exportChooser [data-size="480"]'); await page.click('[data-testid=export-cancel]'); await page.waitForSelector('#exportDialog', { state: 'detached' });
  // the size is asked, and choosing it is the start: no other button, none to download
  await page.click('#btnExport');
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#exportChooser [data-size="480"]')]);
  await file.saveAs(join(outDir, 'one-press.webm'));
  await page.waitForSelector('#exportDialog', { state: 'detached' });
  const made = spawnSync(findFfmpeg(), ['-hide_banner', '-i', join(outDir, 'one-press.webm')], { encoding: 'utf8' }).stderr;
  const sizeAfter = await page.evaluate(() => [window.veditor.store.project.width, window.veditor.store.project.height]);
  check('Export asks for the size, and choosing one makes the video and downloads it', downloads === 1 && made.includes('x480') && /\.webm$/.test(file.suggestedFilename()) && /Video: vp8/.test(made) && !made.includes(`${sizeBefore.join('x')}`) && String(sizeBefore) === String(sizeAfter), JSON.stringify({ downloads, name: file.suggestedFilename(), video: made.match(/Video:.*/)?.[0]?.slice(0, 120), sizeBefore, sizeAfter }));
  await page.evaluate(() => { const { store } = window.veditor; store.undo(); });

  // ---- export (shorten the project first so the real-time export stays quick) ----
  const exp = await page.evaluate(async () => {
    const { store, exporter } = window.veditor;
    store.pushHistory();
    for (const c of store.project.clips) { if (c.start >= 3.5) { store.removeClips([c.id], { silent: true }); continue; } if (c.start + c.duration > 3.5) c.duration = 3.5 - c.start; }
    store.changed('trim-for-test');
    const formats = window.veditor.supportedFormats();
    const fmt = formats.find((f) => /vp8/.test(f.mime)) || formats.find((f) => f.ext === 'webm') || formats[0]; // VP8: decodable by the bundled ffmpeg
    const progress = [];
    const out = await exporter.run({ format: fmt, fps: 30, videoBitrate: 2500000, audioBitrate: 128000, muteMonitor: true }, (p) => progress.push(p.progress));
    const buf = new Uint8Array(await out.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { formats: formats.map((f) => f.mime), mime: fmt.mime, size: out.blob.size, duration: out.duration, progressSamples: progress.length, maxProgress: Math.max(...progress), b64: btoa(s), ext: out.ext };
  });
  check('export produced data', exp.size > 20000 && exp.progressSamples > 3 && exp.maxProgress > 0.9, `size=${exp.size} mime=${exp.mime} duration=${exp.duration.toFixed(2)} formats=${exp.formats.length}`);
  const outFile = join(outDir, 'export.' + exp.ext);
  writeFileSync(outFile, Buffer.from(exp.b64, 'base64'));
  const ffmpeg = findFfmpeg();
  const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', outFile], { encoding: 'utf8' }).stderr;
  const durMatch = probe.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  const probedDur = durMatch ? (+durMatch[1]) * 3600 + (+durMatch[2]) * 60 + (+durMatch[3]) : NaN;
  check('exported file has video + audio streams', /Video: vp[89]/.test(probe) && /Audio: opus/.test(probe), probe.split('\n').filter((l) => /Stream|Duration/.test(l)).join(' | ').trim());
  check('exported WebM carries duration metadata (patched)', isFinite(probedDur) && approx(probedDur, 3.5, 0.6), `probed=${probedDur}`);
  const decode = spawnSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', outFile, '-f', 'image2', '-frames:v', '3', join(outDir, 'frame%d.png')], { encoding: 'utf8' });
  check('exported file decodes without errors', decode.status === 0 && !decode.stderr.trim() && existsSync(join(outDir, 'frame3.png')), decode.stderr.trim().slice(0, 200));

  // ---- host-app menu navigation: leave the editor route and come back (unmount + remount) ----
  const beforeNav = await page.evaluate(() => { const { store, player } = window.veditor; player.seek(1.25); return { clips: store.project.clips.length, media: store.media.size, time: player.currentTime, pps: window.veditor.tl.pps }; });
  await page.evaluate(() => window.veditor.tl.zoomBy(1.7));
  await page.click('nav a[href="/about"]');
  await page.waitForFunction(() => !document.getElementById('previewPanel'));
  const hostLeft = await page.evaluate(() => ({ mediaHosts: document.querySelectorAll('.ve-media-host').length, videos: document.querySelectorAll('video').length }));
  check('editor unmounts cleanly when leaving the route', hostLeft.mediaHosts === 0 && hostLeft.videos === 0, JSON.stringify(hostLeft));
  await page.click('nav a[href="/video-editor"]');
  await page.waitForFunction(() => window.veditor && window.veditor.tl && document.getElementById('previewPanel'));
  const afterNav = await page.evaluate(() => { const { store, player, tl } = window.veditor; return { clips: store.project.clips.length, media: store.media.size, time: player.currentTime, cards: document.querySelectorAll('.media-card').length, clipEls: document.querySelectorAll('.clip').length, pps: tl.pps, timeUi: document.getElementById('timeCurrent').textContent }; });
  check('project survives leaving and returning to the route', afterNav.clips === beforeNav.clips && afterNav.media === beforeNav.media && afterNav.cards === beforeNav.media && afterNav.clipEls === beforeNav.clips && approx(afterNav.time, 1.25, 0.01) && afterNav.pps > beforeNav.pps * 1.5, JSON.stringify({ beforeNav, afterNav }));
  const remount = await page.evaluate(async () => {
    const { player } = window.veditor;
    await player.play();
    await new Promise((r) => setTimeout(r, 1200));
    const t = player.currentTime; const playing = player.playing; const ui = document.getElementById('timeCurrent').textContent;
    const px = player.canvas.getContext('2d').getImageData(player.canvas.width / 2, player.canvas.height / 2, 1, 1).data;
    const actives = [...player.nodes.values()].filter((n) => n.el && n.el.tagName !== 'IMG' && !n.el.paused).length;
    player.pause();
    return { t, playing, ui, px: [...px], actives };
  });
  check('playback works again after returning to the route', remount.playing && remount.t > 2.0 && remount.ui !== '00:00.000' && remount.px[2] > 100 && remount.actives >= 1, JSON.stringify(remount));

  check('no page errors', errors.length === 0, errors.join(' ; ').slice(0, 500));
} catch (e) {
  failures++; console.error('❌ test crashed:', e);
} finally {
  await browser.close();
}

// ---- real-user run: default autoplay policy, no fake flags, real mouse clicks on the buttons ----
{
  const b2 = await chromium.launch({ channel: 'chromium' });
  const p2 = await b2.newPage({ viewport: { width: 1600, height: 950 }, locale: 'tr-TR' });
  const errs2 = []; p2.on('pageerror', (e) => errs2.push('pageerror: ' + e.message)); p2.on('console', (m) => { if (m.type() === 'error') errs2.push('console: ' + m.text()); });
  try {
    await p2.goto(base + '/video-editor');
    await p2.waitForFunction(() => window.veditor && window.veditor.tl);
    // play on an empty timeline explains itself instead of silently doing nothing
    await p2.click('#btnPlay');
    const emptyToast = await p2.waitForFunction(() => [...document.querySelectorAll('[data-sonner-toast]')].map((x) => x.textContent).find((x) => /Zaman çizelgesi boş/.test(x)) || null, null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(() => null);
    check('Play on an empty timeline says why nothing happens', !!emptyToast, String(emptyToast).slice(0, 80));
    await p2.setInputFiles('#fileInput', [join(fixtures, 'clipA.webm')]);
    await p2.waitForFunction(() => document.querySelectorAll('.media-card').length === 1 && [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 30000 });
    await p2.hover('.media-card'); await p2.click('.media-card .actions button:first-child'); // "+" → add to timeline
    await p2.waitForFunction(() => window.veditor.store.project.clips.length === 1);
    const readPlay = async () => p2.evaluate(() => { const { player } = window.veditor; const px = player.canvas.getContext('2d').getImageData(player.canvas.width / 2, player.canvas.height / 2, 1, 1).data;
      return { t: player.currentTime, playing: player.playing, ui: document.getElementById('timeCurrent').textContent, audio: player.audio ? player.audio.state : 'none', px: [...px], actives: [...player.nodes.values()].filter((n) => n.el && n.el.tagName !== 'IMG' && !n.el.paused).length, btn: document.getElementById('btnPlay').querySelector('svg').getAttribute('class') }; });
    await p2.click('#btnPlay');
    await p2.waitForTimeout(1500);
    const r1 = await readPlay();
    check('real click on Play starts playback (default autoplay policy)', r1.playing && r1.t > 1.0 && r1.ui !== '00:00.000' && r1.audio === 'running' && r1.px[2] > 100 && r1.actives === 1 && /pause/.test(r1.btn), JSON.stringify(r1));
    await p2.click('#btnPlay'); // pause
    const paused = await readPlay();
    check('real click on Play again pauses', !paused.playing && paused.actives === 0 && /play/.test(paused.btn), JSON.stringify(paused));
    // a rearranged workspace must still be there after a trip through the host app's menu
    await p2.evaluate(() => { const { api } = window.veditor.dock; api.getPanel('inspector').api.moveTo({ group: api.getPanel('library').group, position: 'center' }); });
    await p2.waitForTimeout(700);
    const stacked = await p2.evaluate(() => window.veditor.dock.api.getPanel('inspector').group.panels.map((x) => x.id));
    await p2.click('nav a[href="/about"]');
    await p2.waitForFunction(() => !document.getElementById('previewPanel'));
    await p2.click('nav a[href="/video-editor"]');
    await p2.waitForFunction(() => window.veditor && window.veditor.tl && document.querySelectorAll('.clip').length === 1);
    await p2.waitForTimeout(500);
    const stackedAfter = await p2.evaluate(() => window.veditor.dock.api.getPanel('inspector').group.panels.map((x) => x.id));
    check('the panel arrangement survives a trip through the menu', stacked.length === 3 && stacked.includes('scopes') && stackedAfter.join() === stacked.join(), JSON.stringify({ stacked, stackedAfter }));
    await p2.evaluate(() => window.veditor.dock.reset());
    await p2.waitForTimeout(500);
    await p2.click('#btnPlay');
    await p2.waitForTimeout(1500);
    const r2 = await readPlay();
    check('project kept and Play works after switching menu pages', r2.playing && r2.t > paused.t + 1.0 && r2.px[2] > 100 && r2.actives === 1, JSON.stringify({ pausedAt: paused.t, r2 }));
    await p2.keyboard.press('Space');
    await p2.screenshot({ path: join(outDir, 'real-user.png') });
    // the audio-only picker: what a phone needs to reach the music and recordings stored on it
    const audioAccept = await p2.getAttribute('#audioFileInput', 'accept');
    const nBefore = await p2.evaluate(() => window.veditor.store.media.size);
    await p2.setInputFiles('#audioFileInput', [join(fixtures, 'tone.wav')]);
    await p2.waitForFunction((n) => window.veditor.store.media.size === n + 1, nBefore, { timeout: 20000 }).catch(() => {});
    const viaAudio = await p2.evaluate(() => [...window.veditor.store.media.values()].map((m) => m.kind));
    const titles = await p2.evaluate(() => [...document.querySelectorAll('.dv-tab')].map((x) => x.textContent.trim()));
    check('the Audio File button imports device audio through an audio-only picker',
      /audio\/\*/.test(audioAccept) && !/video|image/.test(audioAccept) && /\.mp3/.test(audioAccept) && viaAudio.includes('audio') && viaAudio.length === nBefore + 1,
      JSON.stringify({ audioAccept: audioAccept.slice(0, 40), viaAudio }));
    check('panels are named Composer / Editor, Import Player and Imported Media',
      titles.includes('Composer / Editör') && titles.includes('Import Oynatıcı') && titles.includes('İçe Aktarılan Medya'), JSON.stringify(titles));
    check('no page errors (real-user run)', errs2.length === 0, errs2.join(' ; ').slice(0, 500));
  } catch (e) {
    failures++; console.error('❌ real-user run crashed:', e);
  } finally {
    await b2.close();
  }
}
// ---- server-side conversion: when the host can run ffmpeg, the tab does not have to ----
// Serves the same dist/ through PHP (as SiteGround does) so public/api/convert.php is live, and
// checks the whole contract: the host converts, the editor prefers it, and when the host says no
// the import still succeeds in the browser.
{
  const phpBin = spawnSync('sh', ['-c', 'command -v php'], { encoding: 'utf8' }).stdout.trim();
  // A full ffmpeg is what a real host has; the Playwright build only demuxes WebM, so the source
  // given to the server is chosen to match whatever this machine can actually read.
  const systemFfmpeg = spawnSync('sh', ['-c', 'command -v ffmpeg'], { encoding: 'utf8' }).stdout.trim();
  const hostFfmpeg = systemFfmpeg || findFfmpeg();
  const demuxers = hostFfmpeg ? spawnSync(hostFfmpeg, ['-hide_banner', '-demuxers'], { encoding: 'utf8' }).stdout || '' : '';
  const readsMp4 = /mov,mp4|mp4,/.test(demuxers);
  const srcMp4 = join(outDir, 'phone-clip.mp4'); // the H.264 file the main run produced
  if (!phpBin || !hostFfmpeg || !existsSync(srcMp4)) {
    console.log(`⏭  server-side conversion not tested (php: ${phpBin || 'missing'}, ffmpeg: ${hostFfmpeg || 'missing'}, fixture: ${existsSync(srcMp4)})`);
  } else {
    const jobs = join(outDir, 'convert-jobs');
    rmSync(jobs, { recursive: true, force: true }); mkdirSync(jobs, { recursive: true });
    const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
    const phpBase = `http://127.0.0.1:${port}`;
    const php = spawn(phpBin, ['-d', 'upload_max_filesize=64M', '-d', 'post_max_size=64M', '-S', `127.0.0.1:${port}`, '-t', dist, join(root, 'test/php-router.php')], {
      env: { ...process.env, VEDITOR_FFMPEG: hostFfmpeg, VEDITOR_WORKDIR: jobs, VEDITOR_MAX_JOBS: '2', PHP_CLI_SERVER_WORKERS: '6' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const phpLog = [];
    php.stdout.on('data', (d) => phpLog.push(String(d)));
    php.stderr.on('data', (d) => phpLog.push(String(d)));
    let health = null;
    for (let i = 0; i < 60 && !health; i++) {
      try { const r = await fetch(`${phpBase}/api/convert.php?action=health`); if (r.ok) health = await r.json(); } catch { /* not up yet */ }
      if (!health) await new Promise((r) => setTimeout(r, 250));
    }
    // A host can list an encoder it cannot actually run – h264_v4l2m2m and the other hardware
    // encoders are compiled in but have no device behind them on shared hosting. Advertising one
    // would cost the browser a whole upload, so the endpoint has to try it first, and when the probe
    // itself cannot run on that build only software encoders may be believed.
    {
      const stubs = [
        { name: 'refuses', encoders: ['V..... h264_v4l2m2m V4L2 mem2mem H.264 encoder', 'A..... aac AAC'], fail: '', expect: null,
          what: 'an encoder the host lists but cannot run is not advertised' },
        { name: 'untested-hw', encoders: ['V..... h264_v4l2m2m V4L2 mem2mem H.264 encoder', 'A..... aac AAC'], fail: "Unknown input format: 'lavfi'", expect: null,
          what: 'a hardware encoder is not believed on a build where the probe cannot run' },
        { name: 'untested-sw', encoders: ['V..... libx264 libx264 H.264', 'A..... aac AAC'], fail: "Unknown input format: 'lavfi'", expect: { video: 'libx264', tested: false },
          what: 'a software encoder is believed on a build where the probe cannot run' },
      ];
      for (const stub of stubs) {
        const bin = join(outDir, `fake-ffmpeg-${stub.name}`);
        writeFileSync(bin, ['#!/bin/sh', 'case "$*" in', '  *-version*) echo "ffmpeg version 9.0 Copyright (c) 2000-2026"; exit 0 ;;',
          `  *-encoders*) printf 'Encoders:\\n ${stub.encoders.join("\\n ")}\\n'; exit 0 ;;`,
          'esac', stub.fail ? `echo "${stub.fail}" >&2` : ':', 'exit 1', ''].join('\n'), { mode: 0o755 });
        const jobs = join(outDir, `convert-jobs-${stub.name}`);
        rmSync(jobs, { recursive: true, force: true }); mkdirSync(jobs, { recursive: true });
        const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
        const php = spawn(phpBin, ['-S', `127.0.0.1:${port}`, '-t', dist, join(root, 'test/php-router.php')], {
          env: { ...process.env, VEDITOR_FFMPEG: bin, VEDITOR_WORKDIR: jobs }, stdio: 'ignore',
        });
        let health = null;
        for (let i = 0; i < 40 && !health; i++) {
          try { const r = await fetch(`http://127.0.0.1:${port}/api/convert.php?action=health`); if (r.ok) health = await r.json(); } catch { /* not up yet */ }
          if (!health) await new Promise((r) => setTimeout(r, 250));
        }
        const mp4 = health?.formats?.mp4;
        check(stub.what, stub.expect
          ? health?.ok === true && mp4?.video === stub.expect.video && mp4?.tested === stub.expect.tested
          : health?.ok === false && health.reason === 'no-encoder' && Object.keys(health.formats || {}).length === 0 && health.ffmpeg === '9.0',
          JSON.stringify(health));
        php.kill('SIGTERM');
      }
    }

    const b4 = await chromium.launch({ channel: 'chromium' });
    const p4 = await b4.newPage({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR' });
    const errs4 = [];
    p4.on('pageerror', (e) => errs4.push(e.message));
    try {
      // this ffmpeg is too small to generate the probe clip, so the encoder list is trusted and said to be untested
      check('the host advertises what it can encode', !!health?.ok && !!health.ffmpeg && !!health.formats?.webm?.video && health.formats.webm.tested === false && health.maxBytes > 1e6,
        JSON.stringify(health || { phpLog: phpLog.slice(-3) }));

      await p4.goto(phpBase + '/video-editor');
      await p4.waitForFunction(() => window.veditor && window.veditor.tl, null, { timeout: 30000 });
      const seen = await p4.evaluate(async () => { const h = await window.veditor.server.probeServer(); return { h, format: window.veditor.server.chooseFormat(h), playable: window.veditor.server.playableFormats() }; });
      check('the editor detects the service and picks a container both sides support',
        !!seen.h?.ok && seen.h.ffmpeg === health.ffmpeg && seen.format === 'webm' && seen.playable.includes('webm'), JSON.stringify(seen));

      // 1. the real thing: upload → convert on the host → download → import the result
      const source = readsMp4 ? srcMp4 : join(fixtures, 'clipA.webm'); // this ffmpeg build may only read WebM
      const real = await p4.evaluate(async ({ bytes, name, type }) => {
        const stages = [];
        const src = new File([new Uint8Array(bytes)], name, { type });
        const out = await window.veditor.server.transcodeOnServer(src, { onProgress: (p) => stages.push(`${p.stage}:${p.where}`) });
        const added = await window.veditor.importFiles([out]);
        const m = added[0];
        return { bytes: out.size, type: out.type, name: out.name, stages: [...new Set(stages)], kind: m?.kind, duration: +(m?.duration || 0).toFixed(2), w: m?.width || 0 };
      }, { bytes: [...readFileSync(source)], name: source.split('/').pop(), type: readsMp4 ? 'video/mp4' : 'video/webm' });
      check('the host converts a real upload and the result plays',
        real.bytes > 10000 && real.type === 'video/webm' && real.name.endsWith('.webm') && real.kind === 'video' && approx(real.duration, 6, 0.4) && real.w === 640
          && real.stages.includes('uploading:server') && real.stages.includes('converting:server'),
        JSON.stringify(real));
      await new Promise((r) => setTimeout(r, 1500)); // the client releases the job once it has the file
      // probe-* files are the cached encoder-capability answers, which are meant to outlive a job
      const leftovers = readdirSync(jobs).filter((f) => !f.startsWith('probe-'));
      check('the server keeps no leftovers once the file has been collected', leftovers.length === 0, leftovers.join(', '));
      await p4.evaluate(() => { const { store } = window.veditor; for (const m of [...store.media.values()]) store.removeMedia(m.id); window.veditor.server.resetServerProbe(); });

      // 2. the import path must prefer the host over ffmpeg.wasm for a file the browser cannot decode.
      // The host's own ffmpeg build may not read MP4 (Playwright's cannot), so the job protocol is
      // answered here with a real converted file – what the decision, upload and download code sees.
      const converted = readFileSync(join(fixtures, 'clipA.webm'));
      await p4.route('**/api/convert.php?action=start*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, job: 'a'.repeat(24) }) }));
      await p4.route('**/api/convert.php?action=status*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, state: 'done', progress: 1 }) }));
      await p4.route('**/api/convert.php?action=result*', (route) => route.fulfill({ status: 200, contentType: 'video/webm', body: converted }));
      await p4.route('**/api/convert.php?action=cancel*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
      await p4.setInputFiles('#fileInput', srcMp4);
      await p4.waitForFunction(() => window.veditor.store.media.size === 1, null, { timeout: 120000 });
      await p4.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 120000 });
      const onServer = await p4.evaluate(() => { const m = [...window.veditor.store.media.values()][0]; return { name: m.name, kind: m.kind, duration: +m.duration.toFixed(2), w: m.width, transcoded: !!m.transcoded, by: m.convertedBy, thumbs: m.thumbnails.length }; });
      check('a file the browser cannot decode goes to the host, not to the tab',
        onServer.by === 'server' && onServer.transcoded && onServer.name === 'phone-clip.mp4' && onServer.kind === 'video' && approx(onServer.duration, 6, 0.4) && onServer.w === 640 && onServer.thumbs >= 4,
        JSON.stringify(onServer));

      // 3. a host with ffmpeg but only an encoder this browser cannot play (what veditor.krea.tr has:
      //    ffmpeg without libvpx) must be skipped before the upload, not after it
      await p4.evaluate(() => { const { store } = window.veditor; for (const m of [...store.media.values()]) store.removeMedia(m.id); window.veditor.server.resetServerProbe(); });
      let uploads = 0;
      await p4.unroute('**/api/convert.php?action=start*');
      await p4.route('**/api/convert.php?action=health*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ffmpeg: '9.0', reason: null, formats: { mp4: { video: 'libx264', audio: 'aac' } }, maxBytes: 268435456, maxJobs: 2, tokenRequired: false }) }));
      await p4.route('**/api/convert.php?action=start*', (route) => { uploads++; route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"reason":"no-encoder"}' }); });
      await p4.setInputFiles('#fileInput', srcMp4);
      await p4.waitForFunction(() => window.veditor.store.media.size === 1, null, { timeout: 240000 });
      await p4.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 120000 });
      const unplayable = await p4.evaluate(() => { const m = [...window.veditor.store.media.values()][0]; return { by: m.convertedBy, w: m.width, format: window.veditor.server.chooseFormat({ ok: true, formats: { mp4: {} } }) }; });
      check('a host that can only write a format this browser cannot play is skipped before the upload',
        unplayable.by === 'browser' && unplayable.w === 640 && uploads === 0 && unplayable.format === null, JSON.stringify({ ...unplayable, uploads }));

      // 4. the host may also be down, busy or misconfigured: the import must still succeed in the tab
      await p4.evaluate(() => { const { store } = window.veditor; for (const m of [...store.media.values()]) store.removeMedia(m.id); window.veditor.server.resetServerProbe(); });
      await p4.unroute('**/api/convert.php?action=health*');
      await p4.unroute('**/api/convert.php?action=start*');
      await p4.route('**/api/convert.php?action=start*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'no ffmpeg', reason: 'ffmpeg-missing' }) }));
      await p4.setInputFiles('#fileInput', srcMp4);
      await p4.waitForFunction(() => window.veditor.store.media.size === 1, null, { timeout: 240000 });
      await p4.waitForFunction(() => [...window.veditor.store.media.values()].every((m) => !m.analyzing), null, { timeout: 120000 });
      const fellBack = await p4.evaluate(() => { const m = [...window.veditor.store.media.values()][0]; return { kind: m.kind, duration: +m.duration.toFixed(2), w: m.width, by: m.convertedBy }; });
      check('when the host refuses the job the browser converts it instead', fellBack.by === 'browser' && fellBack.kind === 'video' && approx(fellBack.duration, 6, 0.4) && fellBack.w === 640, JSON.stringify(fellBack));
      check('no page errors (server conversion run)', errs4.length === 0, errs4.join(' ; ').slice(0, 300));
    } catch (e) {
      failures++; console.error('❌ server conversion run crashed:', e, phpLog.slice(-5).join(''));
    } finally {
      await b4.close();
      php.kill('SIGTERM');
    }
  }
}
// ---- live TV: the iptv-org playlist, its filters, and recording what is on screen ----
// Driven against a stub playlist served from test/fixtures/iptv, so the checks are deterministic
// and no public stream is contacted.
{
  const b5 = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
  const p5 = await b5.newPage({ viewport: { width: 1500, height: 900 }, locale: 'tr-TR' });
  const errs5 = [];
  p5.on('pageerror', (e) => errs5.push(e.message));
  const tvUrl = `${base}/player?playlist=/iptv/index.m3u&api=/iptv/api`;
  const names = () => p5.evaluate(() => [...document.querySelectorAll('.channel-row')].map((r) => r.querySelector('span').textContent));
  // the bar owns this switch on a wide screen, the filter drawer on a narrow one – read whichever is up
  const hideLabel = (pg = p5) => pg.evaluate(() => {
    const sw = document.getElementById('hideUnplayable') || document.getElementById('hideUnplayableSm');
    return sw ? sw.closest('label').textContent.trim() : null;
  });
  try {
    await p5.goto(tvUrl);
    await p5.waitForSelector('#channelList .channel-row', { timeout: 60000 });

    const loaded = await p5.evaluate(() => ({
      count: document.getElementById('channelCount').textContent,
      report: document.getElementById('catalogReport').textContent,
      rows: [...document.querySelectorAll('.channel-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      groups: [...document.querySelectorAll('#filterGroup option')].map((o) => o.textContent),
      languages: [...document.querySelectorAll('#filterLanguage option')].map((o) => o.textContent),
      countries: [...document.querySelectorAll('#filterCountry option')].map((o) => o.textContent),
      countryGroups: [...document.querySelectorAll('#filterCountry optgroup')].map((g) => ({ label: g.label, options: [...g.children].map((o) => o.textContent) })),
      categories: [...document.querySelectorAll('#filterCategory option')].map((o) => o.textContent),
      firstRowMeta: document.querySelector('.channel-row')?.textContent.replace(/\s+/g, ' ').trim(),
    }));
    // 7 #EXTINF lines, one of them without a URL: 6 streams, 5 shown once adult content is hidden
    check('the playlist is parsed and its awkward entries survive',
      /6 yayın/.test(loaded.report) && loaded.count.startsWith('5')
        && loaded.groups.some((g) => g.startsWith('Haber, Politika'))   // a comma inside group-title
        && loaded.groups.some((g) => g.startsWith('News')),             // #EXTGRP, not group-title
      JSON.stringify({ count: loaded.count, report: loaded.report, groups: loaded.groups }));
    check('channel details are joined from the API (country, language, category)',
      loaded.rows[0].includes('Türkiye') && loaded.rows[0].includes('Turkish') && loaded.rows[0].includes('🇹🇷')
        && loaded.languages.some((l) => l.startsWith('Kurdish'))        // only on the main feed of that channel
        && loaded.countries.some((c) => c.includes('Germany')),
      JSON.stringify({ first: loaded.rows[0], languages: loaded.languages }));

    // The playlist writes `ChannelId@FeedId`; the API keys on the channel id alone. Joining on the
    // raw tvg-id silently loses every category and language, and turns the country into "TR@SD".
    check('a tvg-id carrying a feed suffix still joins to the API',
      loaded.categories.some((c) => c.startsWith('News')) && loaded.categories.some((c) => c.startsWith('Sports'))
        && loaded.languages.some((l) => l.startsWith('German'))
        && !loaded.countries.some((c) => c.includes('@')) && !loaded.rows.some((r) => r.includes('@'))
        && /^Haber 1\S*Haber, Politika · Türkiye · Turkish/.test(loaded.firstRowMeta),
      JSON.stringify({ categories: loaded.categories, countries: loaded.countries, firstRow: loaded.firstRowMeta }));

    check('the country list is one entry per country, code beside name, Türkiye first',
      loaded.countries[1] === '🇹🇷 TR · Türkiye (3)'
        && loaded.countryGroups.length === 2 && loaded.countryGroups[0].label === 'Öne çıkan'
        && loaded.countryGroups[0].options.join() === '🇹🇷 TR · Türkiye (3)'
        && loaded.countryGroups[1].label === 'Diğer ülkeler'
        && loaded.countryGroups[1].options.every((o) => /^\S+ [A-Z]{2} · /.test(o)),
      JSON.stringify({ countries: loaded.countries, groups: loaded.countryGroups }));

    await p5.selectOption('#filterCategory', 'sports');
    await p5.waitForTimeout(250);
    const sports = await names();
    await p5.selectOption('#filterCategory', 'news');
    await p5.waitForTimeout(250);
    const news = await names();
    await p5.selectOption('#filterCategory', '');
    await p5.waitForTimeout(250);
    check('the category filter narrows the list',
      sports.join() === 'Sport Eins' && news.join() === 'Haber 1,Haber 1 yedek,News 24',
      JSON.stringify({ sports, news }));

    await p5.selectOption('#filterCountry', 'TR');
    await p5.waitForTimeout(250);
    const turkish = await names();
    await p5.selectOption('#filterCountry', '');
    await p5.waitForTimeout(250);
    check('the country filter narrows the list', turkish.join() === 'Haber 1,Haber 1 yedek,Müzik 1', JSON.stringify(turkish));

    await p5.selectOption('#filterLanguage', 'deu');
    await p5.waitForTimeout(250);
    const german = await names();
    await p5.selectOption('#filterLanguage', '');
    check('the language filter narrows the list', german.length === 1 && german[0] === 'Sport Eins', JSON.stringify(german));

    await p5.click('#hideNsfw');
    await p5.waitForTimeout(250);
    const withAdult = await names();
    await p5.click('#hideNsfw');
    await p5.waitForTimeout(250);
    const withoutAdult = await names();
    check('adult channels are hidden by default and can be shown',
      withAdult.includes('Adult One') && !withoutAdult.includes('Adult One'), JSON.stringify({ withAdult: withAdult.length, withoutAdult: withoutAdult.length }));

    await p5.selectOption('#sortSelect', 'name-desc');
    await p5.waitForTimeout(250);
    const desc = await names();
    await p5.selectOption('#sortSelect', 'name');
    await p5.waitForTimeout(250);
    const asc = await names();
    check('sorting reverses the list', desc[0] === asc[asc.length - 1] && desc[desc.length - 1] === asc[0], JSON.stringify({ asc, desc }));

    await p5.fill('#channelSearch', 'müzik');
    await p5.waitForTimeout(400);
    const searched = await names();
    await p5.fill('#channelSearch', '');
    await p5.waitForTimeout(400);
    check('search matches the name and the metadata', searched.length === 1 && searched[0] === 'Müzik 1', JSON.stringify(searched));

    // favourites survive a reload, because they are the user's, not the catalogue's
    await p5.click('.channel-row[data-index="2"] .channel-fav');
    await p5.click('#favOnly');
    await p5.waitForTimeout(250);
    const favBefore = await names();
    await p5.reload();
    await p5.waitForSelector('#channelList .channel-row', { timeout: 60000 });
    const favAfter = await names();
    const starred = await p5.evaluate(() => document.querySelector('.channel-row .channel-fav')?.getAttribute('aria-pressed'));
    await p5.click('#favOnly');
    await p5.waitForTimeout(250);
    check('a favourite is kept and still filters after a reload',
      favBefore.length === 1 && favAfter.join() === favBefore.join() && starred === 'true', JSON.stringify({ favBefore, favAfter, starred }));

    // ---- playback ----
    await p5.click('.channel-row[data-index="0"]');
    await p5.waitForFunction(() => document.getElementById('playerStatus')?.dataset.status === 'playing', null, { timeout: 30000 });
    await p5.waitForTimeout(1200);
    const playing = await p5.evaluate(() => { const v = document.getElementById('playerVideo'); return { t: v.currentTime, w: v.videoWidth, title: document.getElementById('playerTitle').textContent }; });
    check('a channel plays', playing.t > 0.3 && playing.w === 640 && playing.title === 'Haber 1', JSON.stringify(playing));

    // the filter pull-downs are drawn dark with light text (they were white on white in the dark theme),
    // and switching channel introduces it with the "now playing" card
    const legible = await p5.evaluate(() => {
      const sel = document.querySelector('#filterBar select'); const opt = sel?.querySelector('option');
      const lum = (c) => { const m = /oklch\(([\d.]+)/.exec(c) || []; if (m[1]) return +m[1]; const r = /rgba?\((\d+), (\d+), (\d+)/.exec(c); return r ? (0.2126 * r[1] + 0.7152 * r[2] + 0.0722 * r[3]) / 255 : NaN; };
      const o = opt && getComputedStyle(opt);
      const card = document.getElementById('nowPlayingCard');
      return { scheme: sel && getComputedStyle(sel).colorScheme, bg: o && lum(o.backgroundColor), fg: o && lum(o.color), card: !!card && card.textContent.includes('Haber 1') };
    });
    check('filter pull-downs are legible in the dark theme, and a switched-to channel is introduced',
      legible.scheme === 'dark' && legible.bg < 0.4 && legible.fg > 0.8 && legible.card, JSON.stringify(legible));

    // ---- recording, then straight into the editor ----
    await p5.click('#btnRecord');
    await p5.waitForSelector('#recBadge', { timeout: 10000 });
    await p5.waitForTimeout(2500);
    await p5.click('#btnRecord');
    await p5.waitForSelector('#recResult', { timeout: 30000 });
    const recorded = (await p5.textContent('#recResult')).replace(/\s+/g, ' ').trim();
    await p5.click('#btnRecToEditor');
    await p5.waitForFunction(() => window.veditor && window.veditor.store, null, { timeout: 30000 });
    await p5.waitForFunction(() => [...(window.veditor?.store.media.values() ?? [])].some((m) => !m.analyzing), null, { timeout: 60000 }).catch(() => null);
    const inEditor = await p5.evaluate(() => [...window.veditor.store.media.values()].map((m) => ({ name: m.name, kind: m.kind, duration: +m.duration.toFixed(1), w: m.width })));
    check('a recording of the stream lands in the editor as a usable clip',
      /Haber 1\.mp4/.test(recorded) && p5.url().includes('/video-editor')
        && inEditor.length === 1 && inEditor[0].kind === 'video' && inEditor[0].duration >= 1.5 && inEditor[0].w === 640,
      JSON.stringify({ recorded: recorded.slice(0, 60), inEditor }));

    // ---- a stream the browser cannot reach explains itself ----
    await p5.goto(tvUrl);
    await p5.waitForSelector('#channelList .channel-row', { timeout: 60000 });
    await p5.click('.channel-row[data-index="3"]');          // an .m3u8 on a host that does not exist
    await p5.waitForSelector('#playerError', { timeout: 60000 });
    const failure = (await p5.textContent('#playerError')).replace(/\s+/g, ' ').trim();
    check('an unreachable stream is explained instead of failing silently',
      /açılamadı/.test(failure) && /(CORS|ulaşılamadı)/.test(failure) && failure.includes('Yeniden dene'), failure.slice(0, 120));

    // ---- stepping through the list, and leaving out what will not play ----
    // The click above just failed, so the bar under the player has something to remember.
    await p5.waitForTimeout(700);                 // the failure store is written coalesced, not per mark
    const remembered = await p5.evaluate(() => {
      const stage = document.getElementById('playerStage').getBoundingClientRect();
      const bar = document.getElementById('channelBar').getBoundingClientRect();
      return {
        underPlayer: bar.top >= stage.bottom && document.getElementById('playerColumn').contains(document.getElementById('channelBar')),
        pos: document.getElementById('channelPosition').textContent.trim(),
        badge: document.getElementById('channelFailBadge')?.textContent ?? null,
        dimmed: [...document.querySelectorAll('.channel-row[data-unplayable]')].map((r) => r.querySelector('span').textContent),
        stored: Object.keys(JSON.parse(localStorage.getItem('veditor.iptv.failed') || '{}')),
        count: document.getElementById('channelCount').textContent,
      };
    });
    remembered.label = await hideLabel();
    check('the bar under the player remembers a stream that would not open',
      remembered.underPlayer && remembered.pos === '4 / 5' && remembered.badge === 'Açılmıyor'
        && remembered.dimmed.join() === 'News 24' && remembered.label === 'Açılmayanları gizle (1)'
        && remembered.stored.length === 1 && remembered.stored[0].includes('News24.us') && remembered.count.startsWith('5'),
      JSON.stringify(remembered));

    await p5.click('#btnNextChannel');                       // Sport Eins – unreachable as well
    await p5.waitForSelector('#playerError', { timeout: 60000 });
    await p5.waitForTimeout(300);
    const movedOn = await p5.evaluate(() => ({
      count: document.getElementById('channelCount').textContent,
      rows: [...document.querySelectorAll('.channel-row')].map((r) => r.querySelector('span').textContent),
      pos: document.getElementById('channelPosition').textContent.trim(),
      title: document.getElementById('playerTitle').textContent,
    }));
    movedOn.label = await hideLabel();
    check('moving on drops the channel that failed out of the list',
      movedOn.count.startsWith('4') && !movedOn.rows.includes('News 24') && movedOn.rows.includes('Sport Eins')
        && movedOn.title === 'Sport Eins' && movedOn.pos === '4 / 4' && movedOn.label === 'Açılmayanları gizle (2)',
      JSON.stringify(movedOn));

    await p5.click('#btnNextChannel');                       // past the end, round to the top, and plays
    await p5.waitForFunction(() => document.getElementById('playerStatus')?.dataset.status === 'playing', null, { timeout: 30000 });
    await p5.waitForTimeout(200);
    const wrapped = await p5.evaluate(() => ({ pos: document.getElementById('channelPosition').textContent.trim(), title: document.getElementById('playerTitle').textContent, count: document.getElementById('channelCount').textContent }));
    await p5.keyboard.press('ArrowRight');
    await p5.waitForTimeout(500);
    const right = await p5.evaluate(() => ({ pos: document.getElementById('channelPosition').textContent.trim(), title: document.getElementById('playerTitle').textContent }));
    await p5.keyboard.press('ArrowLeft');
    await p5.waitForTimeout(500);
    const left = await p5.evaluate(() => ({ pos: document.getElementById('channelPosition').textContent.trim(), title: document.getElementById('playerTitle').textContent }));
    check('previous / next wrap round the list, and the arrow keys do the same',
      wrapped.count.startsWith('3') && wrapped.pos === '1 / 3' && wrapped.title === 'Haber 1'
        && right.pos === '2 / 3' && right.title === 'Haber 1 yedek' && left.pos === '1 / 3' && left.title === 'Haber 1',
      JSON.stringify({ wrapped, right, left }));

    await p5.click('#btnHideChannel');
    await p5.waitForTimeout(300);
    const hidden = await p5.evaluate(() => ({
      badge: document.getElementById('channelHiddenBadge')?.textContent ?? null,
      count: document.getElementById('channelCount').textContent,                 // the playing one stays
      stored: JSON.parse(localStorage.getItem('veditor.iptv.hidden') || '[]').length,
    }));
    hidden.label = await hideLabel();
    await p5.click('#btnClearHidden');
    await p5.waitForTimeout(300);
    const restored = await p5.evaluate(() => ({
      count: document.getElementById('channelCount').textContent,
      rows: [...document.querySelectorAll('.channel-row')].map((r) => r.querySelector('span').textContent),
      dimmed: document.querySelectorAll('.channel-row[data-unplayable]').length,
      clear: !!document.getElementById('btnClearHidden'),
      hasSwitch: !!document.getElementById('hideUnplayable'),      // nothing marked – nothing to switch
    }));
    check('a channel can be hidden by hand, and everything brought back again',
      hidden.badge === 'Gizlendi' && hidden.count.startsWith('3') && hidden.label === 'Açılmayanları gizle (3)' && hidden.stored === 1
        && restored.count.startsWith('5') && restored.rows.includes('News 24') && restored.rows.includes('Sport Eins')
        && restored.dimmed === 0 && !restored.clear && !restored.hasSwitch,
      JSON.stringify({ hidden, restored }));

    // ---- screen sharing: the picker is the browser's, so the capture itself is stubbed ----
    await p5.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 180;
      const ctx = canvas.getContext('2d');
      setInterval(() => { ctx.fillStyle = '#0a0'; ctx.fillRect(0, 0, 320, 180); ctx.fillStyle = '#fff'; ctx.fillText(String(Date.now()), 10, 90); }, 100);
      navigator.mediaDevices.getDisplayMedia = async () => canvas.captureStream(25);
    });
    await p5.click('#btnShare');
    await p5.waitForFunction(() => document.getElementById('playerStatus')?.dataset.sharing === 'true', null, { timeout: 15000 });
    await p5.waitForTimeout(800);
    const shared = await p5.evaluate(() => { const v = document.getElementById('playerVideo'); return { srcObject: !!v.srcObject, w: v.videoWidth, badge: document.getElementById('playerTitle').textContent }; });
    await p5.click('#btnRecord');
    await p5.waitForSelector('#recBadge', { timeout: 10000 });
    await p5.waitForTimeout(2000);
    await p5.click('#btnRecord');
    await p5.waitForSelector('#recResult', { timeout: 30000 });
    const sharedRec = (await p5.textContent('#recResult')).replace(/\s+/g, ' ').trim();
    await p5.click('#btnShare');                              // stop sharing
    await p5.waitForFunction(() => document.getElementById('playerStatus')?.dataset.sharing === 'false', null, { timeout: 10000 });
    check('the shared screen is shown and can be recorded',
      shared.srcObject && shared.w === 320 && /Ekran paylaşılıyor/.test(shared.badge) && /ekran\.mp4/.test(sharedRec),
      JSON.stringify({ shared, sharedRec: sharedRec.slice(0, 50) }));
    // ---- a phone: the list is what matters, so the filters fold away behind the menu button ----
    const phone = await b5.newPage({ ...devices['Pixel 7'], locale: 'tr-TR' });
    try {
      await phone.goto(tvUrl);
      await phone.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      await phone.click('#btnGlobe'); // the globe is taller than the picture it covers; this is about the player
      await phone.waitForTimeout(700);
      const box = (id) => phone.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }, id);
      const small = {
        viewport: phone.viewportSize(),
        list: await box('channelScroller'),
        panel: await box('channelPanel'),
        player: await box('playerPanel'),
        rows: await phone.evaluate(() => document.querySelectorAll('.channel-row').length),
        selects: await phone.evaluate(() => document.querySelectorAll('#filterBar select').length),
        searchVisible: await phone.isVisible('#channelSearch'),
        bar: await box('channelBar'),
        barUnderStage: await phone.evaluate(() => document.getElementById('channelBar').getBoundingClientRect().top >= document.getElementById('playerStage').getBoundingClientRect().bottom),
        overflowX: await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
      check('on a phone the channel list gets the room, with the filters folded away',
        small.selects === 0 && small.searchVisible && small.list.h > 300 && small.rows >= 5
          && small.player.y === 0 && small.panel.y >= small.player.h && small.overflowX === 0,
        JSON.stringify(small));
      await phone.click('#btnNextChannel');
      await phone.waitForFunction(() => document.getElementById('playerStatus')?.dataset.status === 'playing', null, { timeout: 30000 });
      const phoneStep = await phone.evaluate(() => ({ pos: document.getElementById('channelPosition').textContent.trim(), title: document.getElementById('playerTitle').textContent }));
      check('the channel bar sits under the picture on a phone and steps through the list',
        small.barUnderStage && small.bar.y < small.panel.y && small.bar.h > 30 && small.bar.w === small.player.w
          && phoneStep.pos === '1 / 5' && phoneStep.title === 'Haber 1',
        JSON.stringify({ bar: small.bar, phoneStep }));

      await phone.click('#btnFilters');
      await phone.waitForSelector('#filterBar[data-open="true"] select', { timeout: 10000 });
      await phone.selectOption('#filterLanguage', 'deu');
      await phone.waitForTimeout(300);
      await phone.click('#btnFilters');                      // an accordion: the filters close, the list opens
      await phone.waitForTimeout(500);
      const filtered = await phone.evaluate(() => [...document.querySelectorAll('.channel-row')].map((r) => r.querySelector('span').textContent));
      const folded = await phone.evaluate(() => ({ selects: document.querySelectorAll('#filterBar select').length, list: Math.round(document.getElementById('channelScroller').getBoundingClientRect().height) }));
      check('the menu button opens the filters on a phone and folds them away again',
        // the app menu is a bar along the bottom on a phone, so the list shares the height with it
        filtered.length === 1 && filtered[0] === 'Sport Eins' && folded.selects === 0 && folded.list > 260,
        JSON.stringify({ filtered, folded }));
      await phone.screenshot({ path: join(outDir, 'live-tv-phone.png') }).catch(() => {});
      // the editor on the same phone: preview on top, the other panels as tabs, nothing wider than the screen
      await phone.goto(base + '/video-editor');
      await phone.waitForSelector('#mobileTabs', { timeout: 30000 });
      const step1 = await phone.evaluate(() => ({ tab: document.querySelector('#mobileTabs [aria-selected=true]').dataset.tab, order: [...document.querySelectorAll('#mobileTabs [role=tab]')].map((b) => b.dataset.tab).join(), picture: document.getElementById('previewPanel').getBoundingClientRect().height, pick: !!document.getElementById('btnImportBig') }));
      await phone.setInputFiles('#fileInput', [join(fixtures, 'clipA.webm'), join(fixtures, 'clipB.webm')]);
      await phone.waitForSelector('#mobileTabs [data-tab=timeline][aria-selected=true]', { timeout: 30000 });
      const step2 = await phone.evaluate(() => { const c = window.veditor.store.project.clips; return { clips: c.length, inOrder: c.length === 2 && Math.abs(c[1].start - c[0].start - c[0].duration) < 0.01, timeline: document.getElementById('timelinePanel').getBoundingClientRect().height, picture: document.getElementById('previewPanel').getBoundingClientRect().height }; });
      await phone.click('#mobileTabs [data-tab=preview]');
      const step3 = await phone.evaluate(() => ({ picture: document.getElementById('previewPanel').getBoundingClientRect().height, vh: innerHeight }));
      check('a phone leads from importing to the timeline to the player',
        step1.tab === 'library' && step1.order.startsWith('library,timeline,preview') && step1.picture === 0 && step1.pick && step2.clips === 2 && step2.inOrder && step2.timeline > 200 && step2.picture > 150 && step3.picture > step3.vh * 0.6,
        JSON.stringify({ step1, step2, step3 }));
      await phone.click('#mobileTabs [data-tab=inspector]');
      await phone.waitForTimeout(300);
      const ed = await phone.evaluate(() => {
        const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return { y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
        return { preview: r('previewPanel'), inspector: r('inspectorPanel'), dock: !!document.querySelector('.dv-dockview'), overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, vw: innerWidth };
      });
      check('on a phone the editor shows the preview on top and the panels as tabs',
        !ed.dock && ed.overflowX === 0 && ed.preview && ed.preview.w === ed.vw && ed.preview.h > 150 && ed.inspector && ed.inspector.y > ed.preview.y + ed.preview.h && ed.inspector.h > 200,
        JSON.stringify(ed));
      await phone.screenshot({ path: join(outDir, 'editor-phone.png') }).catch(() => {});
    } finally {
      await phone.close();
    }

    // ---- a real HLS channel: recorded without a decoder, and the whole list swept for dead ones ----
    // test/fixtures/hls is a VP9 + Opus fragmented-MP4 stream, which is what this Chromium can play:
    // it ships no H.264 or AAC, exactly like a browser that refuses a stream for any other reason.
    const tv2 = await b5.newPage({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR' });
    const errs6 = [];
    tv2.on('pageerror', (e) => errs6.push(e.message));
    try {
      await tv2.goto(`${base}/player?playlist=/iptv/live.m3u&api=`);
      await tv2.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      await tv2.click('.channel-row >> text=HLS Kanal');
      await tv2.waitForFunction(() => document.getElementById('playerStatus')?.dataset.status === 'playing', null, { timeout: 30000 });

      await tv2.click('#btnRecord');
      await tv2.waitForSelector('#recBadge', { timeout: 10000 });
      await tv2.waitForTimeout(2500);
      await tv2.click('#btnRecord');
      await tv2.waitForSelector('#recResult', { timeout: 30000 });
      // The segments are the broadcaster's own bytes, so the file has to open as a real video: the
      // head must carry the initialisation segment, without which no player can read the fragments.
      const kept = await tv2.evaluate(async () => {
        const a = document.querySelector('#recResult a[download]');
        const buf = new Uint8Array(await (await fetch(a.href)).arrayBuffer());
        const probe = document.createElement('video');
        probe.src = a.href;
        probe.muted = true;
        const meta = await new Promise((res) => {
          probe.onloadedmetadata = () => res({ duration: probe.duration, w: probe.videoWidth, h: probe.videoHeight });
          probe.onerror = () => res(null);
          setTimeout(() => res(null), 10000);
        });
        return {
          name: a.getAttribute('download'),
          label: document.getElementById('recResult').textContent.replace(/\s+/g, ' ').trim(),
          bytes: buf.length,
          firstBox: String.fromCharCode(...buf.subarray(4, 8)),
          meta,
        };
      });
      check('an HLS channel is recorded from its own segments, and the file really opens',
        kept.name === 'HLS Kanal.mp4' && kept.firstBox === 'ftyp' && kept.bytes > 20000
          && /orijinal kalite/.test(kept.label) && !!kept.meta && kept.meta.w === 320
          && kept.meta.duration > 1 && kept.meta.duration < 7,
        JSON.stringify(kept));

      await tv2.click('#btnRecToEditor');
      await tv2.waitForFunction(() => window.veditor && window.veditor.store, null, { timeout: 30000 });
      await tv2.waitForFunction(() => [...(window.veditor?.store.media.values() ?? [])].some((m) => !m.analyzing), null, { timeout: 90000 }).catch(() => null);
      const imported = await tv2.evaluate(() => [...window.veditor.store.media.values()].map((m) => ({ name: m.name, kind: m.kind, duration: +m.duration.toFixed(1), w: m.width })));
      check('the lossless recording imports into the editor as a usable clip',
        imported.length === 1 && imported[0].kind === 'video' && imported[0].w === 320 && imported[0].duration > 1,
        JSON.stringify(imported));

      // ---- the scan: every channel asked, on its own thread, and the dead ones left out ----
      await tv2.goto(`${base}/player?playlist=/iptv/live.m3u&api=`);
      await tv2.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      await tv2.evaluate(() => { localStorage.removeItem('veditor.iptv.failed'); localStorage.removeItem('veditor.iptv.hidden'); });
      await tv2.reload();
      await tv2.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      const beforeScan = await tv2.textContent('#channelCount');
      await tv2.click('#btnScan');
      // three channels can be swept in a moment, so the progress line is read the instant it appears –
      // a separate read afterwards could find it already gone
      const running = await tv2.waitForFunction(() => document.getElementById('scanProgress')?.textContent.replace(/\s+/g, ' ').trim() || null, null, { timeout: 15000, polling: 'raf' }).then((h) => h.jsonValue());
      await tv2.waitForSelector('#channelCount', { timeout: 120000 });
      // the results are written a moment after the last channel answers; how long depends on the machine
      await tv2.waitForFunction(() => Object.keys(JSON.parse(localStorage.getItem('veditor.iptv.failed') || '{}')).length >= 2, null, { timeout: 15000 }).catch(() => null);
      await tv2.waitForTimeout(600);
      const swept = await tv2.evaluate(() => ({
        count: document.getElementById('channelCount').textContent,
        rows: [...document.querySelectorAll('.channel-row')].map((r) => r.querySelector('span').textContent),
        reasons: Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('veditor.iptv.failed') || '{}')).map(([k, v]) => [k.split('|')[0], v.reason])),
        hideOn: JSON.parse(localStorage.getItem('veditor.iptv.settings') || '{}').hideUnplayable,
      }));
      check('the scan asks every channel and leaves out the ones that will not open',
        /^3 kanal/.test(beforeScan) && /Taranıyor/.test(running)
          && swept.rows.join() === 'HLS Kanal' && /^1 kanal/.test(swept.count) && swept.hideOn === true
          && swept.reasons['Olu1.tr'] === 'errCors'          // a host that refuses the browser
          && swept.reasons['Sayfa1.tr'] === 'errMedia'       // answered, but with a page, not a stream
          && !swept.reasons['Hls1.tr@HD'],                   // the one that works is left alone
        JSON.stringify(swept));

      check('no page errors (recording and scan run)', errs6.length === 0, errs6.join(' ; ').slice(0, 300));
    } finally {
      await tv2.screenshot({ path: join(outDir, 'live-tv-scan.png') }).catch(() => {});
      await tv2.close();
    }

    // ---- timeshift: a live HLS channel can be paused and rewound, and shows the broadcast moving on ----
    const tv3 = await b5.newPage({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR' });
    const errs7 = [];
    tv3.on('pageerror', (e) => errs7.push(e.message));
    try {
      await tv3.goto(`${base}/player?playlist=/iptv/dvr.m3u&api=`);
      await tv3.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      await tv3.click('.channel-row >> text=Canli DVR');
      await tv3.waitForSelector('#timeshiftBar[data-live="true"]', { timeout: 30000 });
      await tv3.waitForTimeout(4500);                      // let the whole window get published
      const bar = () => tv3.evaluate(() => { const b = document.getElementById('timeshiftBar'); const v = document.getElementById('playerVideo');
        return { live: b.dataset.live, atLive: b.dataset.atLive, paused: b.dataset.paused, behind: +b.dataset.behind, range: +b.dataset.range, t: +v.currentTime.toFixed(2),
          ahead: !!document.getElementById('timeshiftAhead'), moving: !!document.querySelector('#timeshiftAhead.ts-ahead-moving'), label: document.getElementById('tsBehind')?.textContent ?? '', badge: !!document.getElementById('tsLiveBadge') }; });
      const playing = await bar();
      await tv3.click('#btnTsPlay');                       // pause
      await tv3.waitForTimeout(600);
      const paused1 = await bar();
      await tv3.waitForTimeout(4000);
      const paused2 = await bar();
      check('a paused live channel shows the broadcast moving on without the viewer',
        playing.live === 'true' && paused1.paused === 'true' && paused2.behind > paused1.behind + 2.5 && paused2.atLive === 'false' && paused2.ahead && paused2.moving && /Duraklatıldı/.test(paused2.label),
        JSON.stringify({ playing, paused1, paused2 }));
      await tv3.click('#btnTsBack');                       // rewind within what is buffered
      await tv3.waitForTimeout(400);
      const rewound = await bar();
      await tv3.click('#btnGoLive');
      await tv3.waitForTimeout(1200);
      const back = await bar();
      check('a live channel can be rewound, and "go live" catches up again',
        rewound.t < paused2.t - 0.3 && back.paused === 'false' && back.atLive === 'true' && back.badge,
        JSON.stringify({ rewound, back }));

      // a channel that will not play gets a third way out: the address in a frame on this page
      await tv3.click('.channel-row >> text=Web Oynatici');
      await tv3.waitForFunction(() => document.getElementById('playerTitle')?.textContent === 'Web Oynatici' && !!document.querySelector('#playerError #btnFrame'), null, { timeout: 30000 });
      const offered = await tv3.evaluate(() => ({ buttons: document.querySelectorAll('#playerError button, #playerError a').length, disabled: document.getElementById('btnFrame')?.disabled }));
      await tv3.click('#btnFrame');
      await tv3.waitForSelector('#playerFrame', { timeout: 10000 });
      await tv3.waitForTimeout(2000);
      const frame = tv3.frames().find((f) => f.url().endsWith('/iptv/webplayer.html'));
      const inFrame = frame ? await frame.evaluate(() => { const v = document.getElementById('v'); return { t: +v.currentTime.toFixed(1), w: v.videoWidth }; }) : null;
      await tv3.click('#btnFrameClose');
      const closed = await tv3.evaluate(() => ({ frame: !!document.getElementById('playerFrame'), error: !!document.getElementById('playerError') }));
      // an HLS address in a browser without native HLS cannot be framed, and says why
      await tv3.click('.channel-row >> text=Kapali HLS');
      // the previous channel's error panel is still up for a moment: wait for this channel's own
      const hlsFrame = await (await tv3.waitForFunction(() => {
        const btn = document.querySelector('#playerError #btnFrame');
        // read in the same moment the panel is seen: it can be redrawn right after
        return btn && document.getElementById('playerTitle')?.textContent === 'Kapali HLS' && { native: !!document.createElement('video').canPlayType('application/vnd.apple.mpegurl'), disabled: btn.disabled, note: document.getElementById('frameUnavailable')?.textContent ?? '' };
      }, null, { timeout: 30000 })).jsonValue();
      check('a failed channel can be tried in a frame on the page, which plays a web-player page',
        offered.buttons === 3 && offered.disabled === false && !!inFrame && inFrame.t > 0.5 && inFrame.w === 640 && !closed.frame && closed.error
          && (hlsFrame.native ? hlsFrame.disabled === false : hlsFrame.disabled === true && /HLS/.test(hlsFrame.note)),
        JSON.stringify({ offered, inFrame, closed, hlsFrame }));
      check('no page errors (timeshift run)', errs7.length === 0, errs7.join(' ; ').slice(0, 300));
    } finally {
      await tv3.screenshot({ path: join(outDir, 'live-tv-timeshift.png') }).catch(() => {});
      await tv3.close();
    }

    // ---- the timeshift bar on a phone: inside the picture, every control reachable, nothing off-screen ----
    const tvm = await b5.newPage({ ...devices['Pixel 7'], locale: 'tr-TR' });
    try {
      await tvm.goto(`${base}/player?playlist=/iptv/dvr.m3u&api=`);
      await tvm.waitForSelector('#channelList .channel-row', { timeout: 60000 });
      await tvm.click('.channel-row >> text=Canli DVR');
      await tvm.waitForSelector('#timeshiftBar[data-live="true"]', { timeout: 30000 });
      await tvm.waitForTimeout(1500);
      await tvm.tap('#btnTsPlay');
      await tvm.waitForTimeout(4500);
      const m = await tvm.evaluate(() => {
        const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right) }; };
        const stage = r(document.getElementById('playerStage')), bar = r(document.getElementById('timeshiftBar'));
        const controls = ['btnTsPlay', 'btnTsBack', 'btnTsFwd', 'timeshiftTrack', 'btnGoLive'].map((id) => ({ id, ...r(document.getElementById(id)) }));
        return { vw: innerWidth, stage, bar, controls, paused: document.getElementById('timeshiftBar').dataset.paused, label: document.getElementById('tsBehind')?.textContent ?? '', overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      const inside = m.controls.every((c) => c.w > 0 && c.x >= 0 && c.r <= m.vw && c.y >= m.stage.y && c.y + c.h <= m.stage.y + m.stage.h);
      const track = m.controls.find((c) => c.id === 'timeshiftTrack');
      check('on a phone the timeshift bar fits the picture, with every control reachable',
        m.paused === 'true' && inside && track.w > 150 && m.bar.y + m.bar.h <= m.stage.y + m.stage.h && m.overflowX === 0 && /Duraklatıldı/.test(m.label),
        JSON.stringify(m));
      await tvm.screenshot({ path: join(outDir, 'live-tv-timeshift-phone.png') }).catch(() => {});
    } finally {
      await tvm.close();
    }

    check('no page errors (live TV run)', errs5.length === 0, errs5.join(' ; ').slice(0, 300));
  } catch (e) {
    failures++; console.error('❌ live TV run crashed:', e);
  } finally {
    await p5.screenshot({ path: join(outDir, 'live-tv.png') }).catch(() => {});
    await b5.close();
  }
}
// ---- a restrictive Content-Security-Policy must be reported, not mistaken for broken files ----
{
  const cspServer = http.createServer((req, res) => {
    let p = join(dist, decodeURIComponent(req.url.split('?')[0]));
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(dist, 'index.html');
    res.writeHead(200, {
      'content-type': MIME[extname(p)] || 'application/octet-stream',
      'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'", // what hosting panels install by default
    });
    res.end(readFileSync(p));
  }).listen(0);
  const cspBase = `http://127.0.0.1:${cspServer.address().port}`;
  const b3 = await chromium.launch({ channel: 'chromium' });
  const p3 = await b3.newPage({ viewport: { width: 1400, height: 900 }, locale: 'tr-TR' });
  try {
    await p3.goto(cspBase + '/video-editor');
    await p3.waitForFunction(() => window.veditor && window.veditor.tl, null, { timeout: 30000 });
    await p3.setInputFiles('#fileInput', join(fixtures, 'clipA.webm'));
    await p3.waitForFunction(() => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => /CSP/i.test(t.textContent)), null, { timeout: 30000 }).catch(() => null);
    const state = await p3.evaluate(() => ({ media: window.veditor.store.media.size, toasts: [...document.querySelectorAll('[data-sonner-toast]')].map((t) => t.textContent) }));
    const cspToasts = state.toasts.filter((t) => /CSP/i.test(t));
    check('a blocking Content-Security-Policy is explained instead of looking like a broken file',
      state.media === 0 && cspToasts.length >= 1 && cspToasts.some((t) => /blob:/.test(t)),
      JSON.stringify({ media: state.media, toast: (cspToasts[0] || state.toasts[0] || '').slice(0, 110) }));
  } catch (e) {
    failures++; console.error('❌ CSP run crashed:', e);
  } finally {
    await b3.close(); cspServer.close();
  }
}

server.close();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exit(failures ? 1 : 0);
