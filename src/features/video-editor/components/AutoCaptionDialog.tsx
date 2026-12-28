import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Field } from './Field';
import { useEditor, useI18n } from '../hooks/useEditor';
import { CAPTION_LANGUAGES, CAPTION_MODELS, transcribeClips, wordsToLines, type CaptionModel, type CaptionProgress } from '../engine/autocaptions';
import { ensureFont } from '../engine/fonts';
import { TEXT_STYLES } from '../engine/textanim';
import type { Clip } from '../engine/types';

type Look = 'classic' | 'social' | 'karaoke';
const LOOKS: Look[] = ['karaoke', 'social', 'classic'];
const styleOf = (k: string) => TEXT_STYLES.find((s) => s.key === k)!.style;
const LOOK: Record<Look, Partial<Clip>> = {
  classic: { fontFamily: 'Arial', fontSize: 5, bold: false, shadow: false, bgEnabled: true, bgColor: '#000000', bgOpacity: 0.6 },
  social: { ...styleOf('social'), fontSize: 6, animInDur: 0.2 },
  karaoke: { ...styleOf('karaoke'), fontSize: 6 },
};

/** Captions written from what is said: pick the clip, the language and a look, and wait. */
export function AutoCaptionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { store } = useEditor();
  const { t, lang } = useI18n();
  const [language, setLanguage] = useState<string>(lang);
  // English is easy for the middle model; other languages gain a lot from the large one, which a phone may not have the memory for
  const [picked, setModel] = useState<CaptionModel | null>(null);
  const model = picked ?? (language === 'en' || window.matchMedia('(max-width: 900px)').matches ? 'base' : 'small');
  const [look, setLook] = useState<Look>('karaoke');
  const [scope, setScope] = useState<'all' | 'selected'>('all');
  const [progress, setProgress] = useState<CaptionProgress | null>(null);
  const abort = useRef<AbortController | null>(null);
  const audible = (c: Clip) => { const m = c.mediaId ? store.media.get(c.mediaId) : null; return !!m && m.kind !== 'image' && m.hasAudio !== false && !c.muted && c.volume > 0 && !store.getTrack(c.trackId)?.muted; };
  const selected = store.selectedClips().filter(audible);
  const all = store.project.clips.filter(audible);
  const clips = scope === 'selected' && selected.length ? selected : all;

  const run = async () => {
    if (!clips.length) { toast.error(t('autocc.noSound')); return; }
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress({ stage: 'audio', ratio: 0 });
    try {
      const lines = wordsToLines(await transcribeClips(clips, store.media, { model, language, signal: ctl.signal, onProgress: setProgress }));
      if (!lines.length) { toast.error(t('autocc.nothing')); return; }
      const style = LOOK[look];
      if (look !== 'classic') void ensureFont(style.fontFamily!);
      store.pushHistory();
      const track = store.addTrack('video', t('autocc.track'), { silent: true });
      const tall = store.project.height > store.project.width;
      for (const l of lines) {
        store.addClip({
          ...style, kind: 'text', trackId: track.id, name: l.text, text: l.text, start: l.start, duration: l.end - l.start, wordTimes: l.wordTimes,
          // sizes are in % of the height: a tall frame needs smaller letters for the same width, and room for the app's buttons below
          fontSize: (style.fontSize ?? 6) * (tall ? 0.62 : 1), y: tall ? 24 : 38, transIn: { type: 'none', duration: 0.2 }, transOut: { type: 'none', duration: 0.2 },
        }, { silent: true });
      }
      store.changed('captions');
      store.selectTrack(track.id);
      toast.success(t('cc.imported', { n: lines.length }));
      onOpenChange(false);
    } catch (e) {
      if (!ctl.signal.aborted) { console.error('[veditor] automatic captions failed', e); toast.error(t(navigator.onLine === false ? 'autocc.offline' : 'autocc.failed')); }
    } finally { abort.current = null; setProgress(null); }
  };
  const close = (o: boolean) => { if (!o) abort.current?.abort(); onOpenChange(o); };
  const share = { audio: 0, download: 0.1, listening: 0.4 }, width = { audio: 0.1, download: 0.3, listening: 0.6 };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent id="autoCaptionDialog" className="dark bg-background text-foreground" onInteractOutside={(e) => { if (progress) e.preventDefault(); }}>
        <DialogHeader><DialogTitle>{t('autocc.title')}</DialogTitle><DialogDescription>{t('autocc.desc')}</DialogDescription></DialogHeader>
        <fieldset disabled={!!progress} className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
          <Field label={t('autocc.language')}>
            <NativeSelect id="ccLanguage" size="sm" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {CAPTION_LANGUAGES.map(([c, n]) => <NativeSelectOption key={c} value={c}>{n}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label={t('autocc.model')}>
            <NativeSelect id="ccModel" size="sm" value={model} onChange={(e) => setModel(e.target.value as CaptionModel)}>
              {(Object.keys(CAPTION_MODELS) as CaptionModel[]).map((m) => <NativeSelectOption key={m} value={m}>{t('autocc.model.' + m)} ({CAPTION_MODELS[m]} MB)</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label={t('autocc.look')}>
            <NativeSelect id="ccLook" size="sm" value={look} onChange={(e) => setLook(e.target.value as Look)}>
              {LOOKS.map((l) => <NativeSelectOption key={l} value={l}>{t('autocc.look.' + l)}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field label={t('autocc.scope')}>
            <NativeSelect id="ccScope" size="sm" value={selected.length ? scope : 'all'} onChange={(e) => setScope(e.target.value as 'all' | 'selected')}>
              <NativeSelectOption value="all">{t('autocc.scope.all', { n: all.length })}</NativeSelectOption>
              {selected.length > 0 && <NativeSelectOption value="selected">{t('autocc.scope.selected', { n: selected.length })}</NativeSelectOption>}
            </NativeSelect>
          </Field>
        </fieldset>
        {progress && (
          <div id="ccProgress" data-stage={progress.stage} role="status" className="flex flex-col gap-1.5">
            <div className="bg-muted h-2 overflow-hidden rounded"><div className="h-full bg-sky-500 transition-[width]" style={{ width: `${Math.round((share[progress.stage] + width[progress.stage] * progress.ratio) * 100)}%` }} /></div>
            <span className="text-muted-foreground text-xs">{t('autocc.stage.' + progress.stage, { pct: Math.round(progress.ratio * 100) })}</span>
          </div>
        )}
        <p className="text-muted-foreground text-xs leading-relaxed">{t('autocc.note')}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => (progress ? abort.current?.abort() : close(false))}>{t('library.cancel')}</Button>
          <Button id="btnRunCaptions" disabled={!!progress} onClick={() => void run()}>{t('autocc.run')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
