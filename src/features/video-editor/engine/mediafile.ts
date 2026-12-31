// ===================== Reading pictures and sound straight from a file =====================
// Media elements can only play. Here a file is opened as a container and decoded piece by piece, as
// fast as the device manages and without ever holding all of it in memory. Loaded on demand.
import {
  BlobSource, Input,
  ADTS, FLAC, MATROSKA, MP3, MP4, MPEG_TS, OGG, QTFF, WAVE, WEBM,
} from 'mediabunny';

export type Picture = HTMLCanvasElement | OffscreenCanvas;
export const openFile = (file: Blob) => new Input({ source: new BlobSource(file, { handleUnhandledError: () => {} }), formats: [MP4, QTFF, MATROSKA, WEBM, MP3, WAVE, OGG, ADTS, FLAC, MPEG_TS] });

/** Lets the page breathe. Unlike a timer it is not slowed down in a background tab. */
const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
export const breathe = () => new Promise<void>((res) => { if (!channel) { setTimeout(res, 0); return; } channel.port1.addEventListener('message', () => res(), { once: true }); channel.port1.start(); channel.port2.postMessage(0); });
