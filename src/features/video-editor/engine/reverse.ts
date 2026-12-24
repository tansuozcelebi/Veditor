// ===================== Reversed playback =====================
// Browsers cannot play a video backwards, so the stretch a clip uses is written out reversed with the
// bundled ffmpeg.wasm and played as media of its own. ffmpeg has to hold every frame of the stretch
// in memory to do that, so longer stretches are written smaller, and very long ones are refused.
import { runFFmpeg, type TranscodeProgress } from './transcode';
import type { MediaItem } from './types';

const BUDGET = 450e6; // bytes of raw frames
const FPS = 30;

/** Width a stretch of `seconds` can be reversed at, or 0 when it is too long. */
export function reverseWidth(seconds: number, width: number, height: number): number {
  const ratio = height / Math.max(1, width);
  const fits = Math.sqrt(BUDGET / (seconds * FPS * 1.5 * ratio));
  const w = Math.floor(Math.min(width, 1280, fits) / 2) * 2;
  return w >= Math.min(320, width - 1) ? w : 0;
}

export async function reverseMedia(m: MediaItem, offset: number, length: number, opts: { onProgress?: (p: TranscodeProgress) => void; signal?: AbortSignal } = {}): Promise<File> {
  const range = `start=${offset.toFixed(3)}:end=${(offset + length).toFixed(3)}`;
  const audio = ['-af', `atrim=${range},asetpts=PTS-STARTPTS,areverse`, '-c:a', 'libvorbis', '-b:a', '160k'];
  const args = m.kind === 'audio' ? ['-vn', ...audio] : [
    '-vf', `trim=${range},setpts=PTS-STARTPTS,fps=${FPS},scale=${reverseWidth(length, m.width, m.height)}:-2,reverse`,
    '-c:v', 'libvpx', '-b:v', '4M', '-crf', '18', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p',
    ...(m.hasAudio === false ? ['-an'] : audio),
  ];
  const out = await runFFmpeg(m.file, args, 'reversed.webm', { ...opts, type: m.kind === 'audio' ? 'audio/webm' : 'video/webm' });
  return new File([out], `${m.name.replace(/\.[^.]+$/, '')}-reversed.webm`, { type: out.type });
}
