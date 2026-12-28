import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Field } from './Field';
import { useI18n } from '../hooks/useEditor';
import { CAPTION_LANGUAGES, CAPTION_MODELS, type CaptionModel, type CaptionProgress } from '../engine/autocaptions';
import { LOOKS, type Look } from '../engine/captionlook';

/** English is easy for the middle model; other languages gain a lot from the large one, which a phone may not have the memory for. */
// eslint-disable-next-line react-refresh/only-export-components
export const defaultModel = (language: string): CaptionModel => (language === 'en' || window.matchMedia('(max-width: 900px)').matches ? 'base' : 'small');

export function LanguageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return (
    <Field label={t('autocc.language')}>
      <NativeSelect id="ccLanguage" size="sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {CAPTION_LANGUAGES.map(([c, n]) => <NativeSelectOption key={c} value={c}>{n}</NativeSelectOption>)}
      </NativeSelect>
    </Field>
  );
}
export function ModelField({ value, onChange }: { value: CaptionModel; onChange: (v: CaptionModel) => void }) {
  const { t } = useI18n();
  return (
    <Field label={t('autocc.model')}>
      <NativeSelect id="ccModel" size="sm" value={value} onChange={(e) => onChange(e.target.value as CaptionModel)}>
        {(Object.keys(CAPTION_MODELS) as CaptionModel[]).map((m) => <NativeSelectOption key={m} value={m}>{t('autocc.model.' + m)} ({CAPTION_MODELS[m]} MB)</NativeSelectOption>)}
      </NativeSelect>
    </Field>
  );
}
export function LookField({ value, onChange }: { value: Look; onChange: (v: Look) => void }) {
  const { t } = useI18n();
  return (
    <Field label={t('autocc.look')}>
      <NativeSelect id="ccLook" size="sm" value={value} onChange={(e) => onChange(e.target.value as Look)}>
        {LOOKS.map((l) => <NativeSelectOption key={l} value={l}>{t('autocc.look.' + l)}</NativeSelectOption>)}
      </NativeSelect>
    </Field>
  );
}

const SHARE = { audio: 0, download: 0.1, listening: 0.4 }, WIDTH = { audio: 0.1, download: 0.3, listening: 0.6 };
export function CaptionProgressBar({ progress }: { progress: CaptionProgress }) {
  const { t } = useI18n();
  return (
    <div id="ccProgress" data-stage={progress.stage} role="status" className="flex flex-col gap-1.5">
      <div className="bg-muted h-2 overflow-hidden rounded"><div className="h-full bg-sky-500 transition-[width]" style={{ width: `${Math.round((SHARE[progress.stage] + WIDTH[progress.stage] * progress.ratio) * 100)}%` }} /></div>
      <span className="text-muted-foreground text-xs">{t('autocc.stage.' + progress.stage, { pct: Math.round(progress.ratio * 100) })}</span>
    </div>
  );
}
