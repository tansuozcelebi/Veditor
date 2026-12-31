// Looks through an imported file – pictures for the timeline, the shape of its sound – on a thread of its
// own, so the editor stays smooth meanwhile. One file per worker.
import { AudioSampleSink, CanvasSink, EncodedPacketSink, type Input } from 'mediabunny';
import { openFile } from './mediafile';

export interface AnalysisJob { file: Blob; duration: number; pictures: number; height: number; perSecond: number }
/** `sound`: the loudest sample of every 1/perSecond s; false: there is none; null: it cannot be read this way. */
export type AnalysisNews = { picture: { time: number; url: string } } | { pictures: boolean } | { sound: Float32Array | false | null };

const say = (m: AnalysisNews) => postMessage(m);
let held = false, go = () => {};
/** Waits while the editor plays or exports. */
const rest = async () => { while (held) await new Promise<void>((r) => { go = r; }); };

const dataUrl = async (c: OffscreenCanvas) => {
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.7 })).arrayBuffer());
  return `data:image/jpeg;base64,${btoa(String.fromCharCode(...bytes))}`;
};

/** Key frames where there are enough of them: each takes one decoded frame, where an exact time can take hundreds. */
async function pictures(input: Input, { pictures: count, height }: AnalysisJob): Promise<boolean> {
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) return false;
  const packets = new EncodedPacketSink(track), sink = new CanvasSink(track, { height, poolSize: 1 });
  const first = await track.getFirstTimestamp(), length = await track.computeDuration() - first;
  const wanted = Array.from({ length: count }, (_, i) => first + (i + 0.5) * (length / count)), keys = new Set<number>();
  for (const t of wanted) { const p = await packets.getKeyPacket(t, { verifyKeyPackets: true }); if (p) keys.add(p.timestamp); }
  // files made for the web may have a key frame only every ten seconds: too few to show what happens
  const times = keys.size >= count * 0.75 ? [...keys] : wanted;
  let shown = 0;
  for await (const got of sink.canvasesAtTimestamps(times)) {
    if (got) { say({ picture: { time: got.timestamp, url: await dataUrl(got.canvas as OffscreenCanvas) } }); shown++; }
    await rest();
  }
  return shown > 0;
}

async function sound(input: Input, { duration, perSecond }: AnalysisJob): Promise<Float32Array | false | null> {
  const track = await input.getPrimaryAudioTrack();
  if (!track) return (await input.getPrimaryVideoTrack()) ? false : null;
  if (!(await track.canDecode())) return null;
  const peaks = new Float32Array(Math.ceil(duration * perSecond));
  let d = new Float32Array(0);
  for await (const s of new AudioSampleSink(track).samples()) {
    if (d.length < s.numberOfFrames) d = new Float32Array(s.numberOfFrames);
    s.copyTo(d, { planeIndex: 0, format: 'f32-planar' });
    const k = perSecond / s.sampleRate, at = s.timestamp * perSecond;
    for (let i = 0; i < s.numberOfFrames; i += 4) { const n = Math.floor(at + i * k), v = Math.abs(d[i]); if (v > peaks[n]) peaks[n] = v; }
    s.close();
    if (held) await rest();
  }
  return peaks;
}

onmessage = async ({ data }: MessageEvent<AnalysisJob | { hold: boolean }>) => {
  if ('hold' in data) { held = data.hold; if (!held) go(); return; }
  const input = openFile(data.file);
  const attempt = async <T>(what: () => Promise<T>, otherwise: T) => { try { return await what(); } catch (e) { console.warn('[veditor] the file could not be read directly:', e); return otherwise; } };
  if (data.pictures) say({ pictures: await attempt(() => pictures(input, data), false) });
  say({ sound: await attempt(() => sound(input, data), null) });
  input.dispose();
};
