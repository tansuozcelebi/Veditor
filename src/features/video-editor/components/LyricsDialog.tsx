import { useEffect, useRef, useState } from 'react';
import { FileUp, Pause, Play, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { Field } from './Field';
import { CaptionProgressBar, defaultModel, LanguageField, LookField, ModelField } from './captionFields';
import { useEditor, useI18n } from '../hooks/useEditor';
import { transcribeClips, type CaptionLine, type CaptionModel, type CaptionProgress } from '../engine/autocaptions';
import { addCaptionTrack, type Look } from '../engine/captionlook';
import { alignLyrics, parseLyrics, placeLines, tappedLines } from '../engine/lyrics';
import { clipsOfMedia, soundMedia } from '../engine/sound';
import { sourceAt } from '../engine/speed';
import { formatTime } from '../engine/state';
import type { Clip } from '../engine/types';

type Method = 'file' | 'auto' | 'tap';

/** Lyrics onto the timeline, in time with the song: by the file's own times, by listening, or by tapping along. */
export function LyricsDialog({ file, onOpenChange, addToTimeline }: { file?: File | null; onOpenChange: (o: boolean) => void; addToTimeline: (mediaId: string) => Clip | null }) {
  const { store, player } = useEditor();
  const { t, lang } = useI18n();
  const songs = soundMedia(store);
  const [songId, setSong] = useState(() => (store.selectedClips().map((c) => songs.find((m) => m.id === c.mediaId)).find(Boolean) ?? songs.find((m) => m.kind === 'audio') ?? songs[0])?.id ?? '');
  const song = songs.find((m) => m.id === songId);
  const [text, setText] = useState('');
  const [picked, setMethod] = useState<Method | null>(null);
  const [look, setLook] = useState<Look>('karaoke');
  const [language, setLanguage] = useState<string>(lang);
  const [pickedModel, setModel] = useState<CaptionModel | null>(null);
  const model = pickedModel ?? defaultModel(language);
  const [progress, setProgress] = useState<CaptionProgress | null>(null);
  const [tapping, setTapping] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const lyrics = parseLyrics(text);
  const method: Method = (picked === 'file' && !lyrics.timed ? null : picked) ?? (lyrics.timed ? 'file' : 'auto');

  const read = async (f?: File) => { if (f) setText((await f.text()).replace(/^\uFEFF/, '')); };
  useEffect(() => { void read(file ?? undefined); }, [file]);
  useEffect(() => () => abort.current?.abort(), []);

  const finish = (lines: CaptionLine[]) => {
    if (!lines.length) { toast.error(t('lyrics.outside')); return; }
    addCaptionTrack(store, lines, look, t('lyrics.track'));
    toast.success(t('cc.imported', { n: lines.length }));
    onOpenChange(false);
  };
  const clips = () => (song ? clipsOfMedia(store, song.id, addToTimeline) : []);
  const run = async () => {
    if (!lyrics.lines.length) { toast.error(t('lyrics.empty')); return; }
    if (method === 'file') { finish(song ? placeLines(lyrics.timed!, clips()) : lyrics.timed!); return; }
    if (!song) { toast.error(t('lyrics.noSong')); return; }
    if (method === 'tap') { player.pause(); setTapping(true); return; }
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress({ stage: 'audio', ratio: 0 });
    try {
      const { lines, matched } = alignLyrics(lyrics.lines, await transcribeClips(clips(), store.media, { model, language, signal: ctl.signal, onProgress: setProgress }));
      // with next to nothing recognised the times would be made up
      if (matched < 0.15) { toast.error(t('lyrics.notHeard'), { duration: 12000 }); setMethod('tap'); return; }
      finish(lines);
      if (matched < 0.5) toast.warning(t('lyrics.partly', { pct: Math.round(matched * 100) }), { duration: 12000 });
    } catch (e) {
      if (!ctl.signal.aborted) { console.error('[veditor] lyrics could not be timed', e); toast.error(t(navigator.onLine === false ? 'autocc.offline' : 'autocc.failed')); }
    } finally { abort.current = null; setProgress(null); }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent id="lyricsDialog" className="dark bg-background text-foreground max-h-[92dvh] overflow-y-auto" onInteractOutside={(e) => { if (progress || tapping || text) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>{t('lyrics.title')}</DialogTitle><DialogDescription>{t(tapping ? 'lyrics.tapHint' : 'lyrics.desc')}</DialogDescription></DialogHeader>
        {tapping && song ? (
          <TapAlong url={song.url} from={Math.min(...clips().map((c) => c.offset))} to={Math.max(...clips().map((c) => sourceAt(c, c.duration)))} lines={lyrics.lines} onBack={() => setTapping(false)} onDone={(taps) => finish(placeLines(tappedLines(lyrics.lines, taps), clips()))} />
        ) : (
          <>
            <fieldset disabled={!!progress} className="flex min-w-0 flex-col gap-3">
              <Field label={t('lyrics.song')}>
                <NativeSelect id="lyricsSong" size="sm" value={songId} onChange={(e) => setSong(e.target.value)}>
                  {!songs.length && <NativeSelectOption value="">{t('lyrics.noSongOption')}</NativeSelectOption>}
                  {songs.map((m) => <NativeSelectOption key={m.id} value={m.id}>{m.name}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-xs">{lyrics.lines.length ? t(lyrics.timed ? 'lyrics.countTimed' : 'lyrics.count', { n: lyrics.lines.length }) : t('lyrics.text')}</span>
                  <Button id="btnLyricsFile" size="xs" variant="outline" onClick={() => input.current?.click()}><FileUp /> {t('lyrics.file')}</Button>
                </div>
                {/* no filter: phones grey out files whose extension they do not know, .lrc among them */}
                <input ref={input} id="lyricsFileInput" type="file" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
                <Textarea id="lyricsText" className="h-40 resize-none overflow-y-auto max-[480px]:h-24" value={text} placeholder={t('lyrics.placeholder')} onChange={(e) => setText(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
                <Field label={t('lyrics.sync')}>
                  <NativeSelect id="lyricsMethod" size="sm" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
                    {lyrics.timed && <NativeSelectOption value="file">{t('lyrics.sync.file')}</NativeSelectOption>}
                    <NativeSelectOption value="auto">{t('lyrics.sync.auto')}</NativeSelectOption>
                    <NativeSelectOption value="tap">{t('lyrics.sync.tap')}</NativeSelectOption>
                  </NativeSelect>
                </Field>
                <LookField value={look} onChange={setLook} />
                {method === 'auto' && <><LanguageField value={language} onChange={setLanguage} /><ModelField value={model} onChange={setModel} /></>}
              </div>
            </fieldset>
            {progress && <CaptionProgressBar progress={progress} />}
            {method === 'auto' && <p className="text-muted-foreground text-xs leading-relaxed">{t('lyrics.autoNote')}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => (progress ? abort.current?.abort() : onOpenChange(false))}>{t('library.cancel')}</Button>
              <Button id="btnRunLyrics" disabled={!!progress} onClick={() => void run()}>{t(method === 'tap' ? 'lyrics.startTap' : 'lyrics.run')}</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The song plays; each tap says that the next line starts now. */
function TapAlong({ url, from, to, lines, onBack, onDone }: { url: string; from: number; to: number; lines: string[]; onBack: () => void; onDone: (taps: number[]) => void }) {
  const { t } = useI18n();
  const audio = useRef<HTMLAudioElement>(null);
  const [taps, setTaps] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(from);
  const next = taps.length, done = next >= lines.length;

  const toggle = () => { const a = audio.current!; if (a.paused) void a.play().catch(() => toast.error(t('lyrics.playFailed'))); else a.pause(); };
  const tap = () => {
    const a = audio.current!;
    if (a.paused) { toggle(); return; }
    if (!done) setTaps([...taps, Math.max(a.currentTime, (taps.at(-1) ?? -1) + 0.05)]);
  };
  /** Takes the last tap back and plays from a little before it. */
  const undo = () => {
    if (!taps.length) return;
    audio.current!.currentTime = Math.max(from, taps.at(-1)! - 2);
    setTaps(taps.slice(0, -1));
  };
  // Space and Enter tap wherever the focus is; the button under it must not be pressed as well
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Backspace') { e.preventDefault(); undo(); return; }
      if (e.code !== 'Space') return;
      e.preventDefault(); e.stopPropagation();
      if (e.type === 'keydown' && !e.repeat) tap();
    };
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); };
  });

  return (
    <div id="tapAlong" data-taps={taps.length} className="flex flex-col gap-3">
      <audio ref={audio} src={url} preload="auto"
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = from; }}
        onTimeUpdate={(e) => { setTime(e.currentTarget.currentTime); if (e.currentTarget.currentTime >= to) e.currentTarget.pause(); }}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <div className="bg-muted/40 flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-lg border p-3 text-center" aria-live="polite">
        <p className="text-muted-foreground min-h-5 text-sm">{next > 0 ? lines[next - 1] : ''}</p>
        <p className="text-xl font-semibold text-balance text-yellow-300">{done ? t('lyrics.allDone') : lines[next]}</p>
        <p className="text-muted-foreground min-h-5 text-sm">{lines[next + 1] ?? ''}</p>
      </div>
      <Button id="btnTap" className="h-16 touch-manipulation text-base" disabled={done} onPointerDown={(e) => { if (e.button === 0) tap(); }}>{t(playing ? 'lyrics.tap' : 'lyrics.play')}</Button>
      <div className="flex items-center gap-2">
        <Button size="icon-sm" variant="outline" aria-label={t(playing ? 'lyrics.pause' : 'lyrics.play')} title={t(playing ? 'lyrics.pause' : 'lyrics.play')} onClick={toggle}>{playing ? <Pause /> : <Play />}</Button>
        <Button id="btnTapUndo" size="sm" variant="outline" disabled={!taps.length} onClick={undo}><Undo2 /> {t('lyrics.undo')}</Button>
        <span className="text-muted-foreground ml-auto text-xs tabular-nums">{next} / {lines.length} · {formatTime(time, { ms: false })}</span>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onBack}>{t('lyrics.back')}</Button>
        <Button id="btnTapDone" disabled={!taps.length} onClick={() => onDone(taps)}>{t('lyrics.addLines', { n: taps.length })}</Button>
      </DialogFooter>
    </div>
  );
}
