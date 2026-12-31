// Speech recognition (OpenAI's Whisper, run by transformers.js on WebAssembly) in its own thread, so
// the editor stays usable. The model is downloaded from Hugging Face once and kept in the browser's
// cache; the sound itself never leaves the device.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

export interface WhisperRequest { type: 'load'; model: string; ort: string }
export interface WhisperSegment { type: 'segment'; id: number; samples: Float32Array; language: string }
export type WhisperReply =
  | { type: 'download'; loaded: number; total: number } | { type: 'ready' }
  | { type: 'words'; id: number; words: { text: string; start: number; end: number }[] }
  | { type: 'error'; message: string };

const post = (m: WhisperReply) => (self as unknown as { postMessage: (m: WhisperReply) => void }).postMessage(m);
let asr: AutomaticSpeechRecognitionPipeline | null = null;

self.onmessage = async ({ data }: MessageEvent<WhisperRequest | WhisperSegment>) => {
  try {
    if (data.type === 'load') {
      env.allowLocalModels = false;
      const wasm = env.backends.onnx.wasm!;
      wasm.wasmPaths = { mjs: `${data.ort}ort-wasm-simd-threaded.jsep.mjs`, wasm: `${data.ort}ort-wasm-simd-threaded.jsep.wasm` };
      wasm.numThreads = 1; // more would need cross-origin isolation, which the rest of the site cannot have
      const files = new Map<string, { loaded: number; total: number }>();
      const create = pipeline as unknown as (task: string, model: string, o: object) => Promise<AutomaticSpeechRecognitionPipeline>;
      asr = await create('automatic-speech-recognition', data.model, {
        dtype: 'q8', device: 'wasm',
        progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
          if (p.status !== 'progress' || !p.file || !p.file.endsWith('.onnx')) return;
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
          let loaded = 0, total = 0;
          for (const f of files.values()) { loaded += f.loaded; total += f.total; }
          post({ type: 'download', loaded, total });
        },
      });
      post({ type: 'ready' });
      return;
    }
    if (!asr) throw new Error('the speech model is not loaded');
    const out = await asr(data.samples, { language: data.language, task: 'transcribe', return_timestamps: 'word' } as object) as { chunks?: { text: string; timestamp: [number, number | null] }[] };
    const words = (out.chunks ?? []).map((c) => ({ text: c.text, start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] + 0.3 }));
    post({ type: 'words', id: data.id, words });
  } catch (e) { post({ type: 'error', message: String((e as Error)?.message ?? e) }); }
};
