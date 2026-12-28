import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect, NativeSelectGroup, NativeSelectOption } from '@/components/ui/native-select';
import { Field } from './Field';
import { CaptionProgressBar, defaultModel, LanguageField, LookField, ModelField } from './captionFields';
import { useEditor, useI18n } from '../hooks/useEditor';
import { transcribeClips, wordsToLines, type CaptionModel, type CaptionProgress } from '../engine/autocaptions';
import { addCaptionTrack, type Look } from '../engine/captionlook';
import { clipsOfMedia, soundMedia } from '../engine/sound';
import type { Clip } from '../engine/types';

/** Captions written from what is said: pick what to listen to, the language and a look, and wait. */
export function AutoCaptionDialog({ mediaId, onOpenChange, addToTimeline }: { /** The file to listen to, when opened for one. */ mediaId?: string | null; onOpenChange: (o: boolean) => void; addToTimeline: (mediaId: string) => Clip | null }) {
  const { store } = useEditor();
  const { t, lang } = useI18n();
  const [language, setLanguage] = useState<string>(lang);
  const [picked, setModel] = useState<CaptionModel | null>(null);
  const model = picked ?? defaultModel(language);
  const [look, setLook] = useState<Look>('karaoke');
  const [progress, setProgress] = useState<CaptionProgress | null>(null);
  const abort = useRef<AbortController | null>(null);
  const audible = (c: Clip) => { const m = c.mediaId ? store.media.get(c.mediaId) : null; return !!m && m.kind !== 'image' && m.hasAudio !== false && !c.muted && c.volume > 0 && !store.getTrack(c.trackId)?.muted; };
  const selected = store.selectedClips().filter(audible);
  const all = store.project.clips.filter(audible);
  const sounds = soundMedia(store);
  // 'all', 'selected', or the id of one file – which need not be on the timeline yet
  const [scope, setScope] = useState<string>(() => mediaId ?? (all.length ? (selected.length === 1 && store.media.get(selected[0].mediaId!)?.kind === 'audio' ? 'selected' : 'all') : (sounds.find((m) => m.kind === 'audio') ?? sounds[0])?.id ?? 'all'));

  const run = async () => {
    const clips = scope === 'all' ? all : scope === 'selected' ? selected : clipsOfMedia(store, scope, addToTimeline);
    if (!clips.length) { toast.error(t('autocc.noSound')); return; }
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress({ stage: 'audio', ratio: 0 });
    try {
      const lines = wordsToLines(await transcribeClips(clips, store.media, { model, language, signal: ctl.signal, onProgress: setProgress }));
      if (!lines.length) { toast.error(t('autocc.nothing')); return; }
      addCaptionTrack(store, lines, look, t('autocc.track'));
      toast.success(t('cc.imported', { n: lines.length }));
      onOpenChange(false);
    } catch (e) {
      if (!ctl.signal.aborted) { console.error('[veditor] automatic captions failed', e); toast.error(t(navigator.onLine === false ? 'autocc.offline' : 'autocc.failed')); }
    } finally { abort.current = null; setProgress(null); }
  };
  const close = (o: boolean) => { if (!o) abort.current?.abort(); onOpenChange(o); };

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent id="autoCaptionDialog" className="dark bg-background text-foreground" onInteractOutside={(e) => { if (progress) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>{t('autocc.title')}</DialogTitle><DialogDescription>{t('autocc.desc')}</DialogDescription></DialogHeader>
        <fieldset disabled={!!progress} className="grid min-w-0 grid-cols-2 gap-3 max-[480px]:grid-cols-1">
          <Field label={t('autocc.scope')}>
            <NativeSelect id="ccScope" size="sm" value={scope} onChange={(e) => setScope(e.target.value)}>
              <NativeSelectOption value="all">{t('autocc.scope.all', { n: all.length })}</NativeSelectOption>
              {selected.length > 0 && <NativeSelectOption value="selected">{t('autocc.scope.selected', { n: selected.length })}</NativeSelectOption>}
              {sounds.length > 0 && <NativeSelectGroup label={t('autocc.scope.files')}>{sounds.map((m) => <NativeSelectOption key={m.id} value={m.id}>{(m.kind === 'audio' ? '🎵 ' : '🎬 ') + m.name}</NativeSelectOption>)}</NativeSelectGroup>}
            </NativeSelect>
          </Field>
          <LanguageField value={language} onChange={setLanguage} />
          <LookField value={look} onChange={setLook} />
          <ModelField value={model} onChange={setModel} />
        </fieldset>
        {progress && <CaptionProgressBar progress={progress} />}
        <p className="text-muted-foreground text-xs leading-relaxed">{t('autocc.note')}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => (progress ? abort.current?.abort() : close(false))}>{t('library.cancel')}</Button>
          <Button id="btnRunCaptions" disabled={!!progress} onClick={() => void run()}>{t('autocc.run')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
