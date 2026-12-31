import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Field, RangeField, SectionTitle } from './Field';
import { useEditor, useI18n } from '../hooks/useEditor';
import { defaultChroma, defaultMask, defaultVfx } from '../engine/state';
import { MASK_TYPES, VIDEO_EFFECTS } from '../engine/pixelfx';
import { SPEED_CURVES, SPEED_MAX, SPEED_MIN } from '../engine/speed';
import { TEXT_ANIM_IN, TEXT_ANIM_LOOP, TEXT_ANIM_OUT, TEXT_STYLES } from '../engine/textanim';
import { ensureFont } from '../engine/fonts';
import type { CanvasFill, Clip, MaskType, SpeedCurveKey, VideoEffect } from '../engine/types';

type Upd = (patch: Partial<Clip>, silent?: boolean) => void;
interface Edit { clip: Clip; upd: Upd; live: (p: Partial<Clip>) => void; commit: () => void }

function Select<T extends string>({ id, value, options, label, onChange }: { id: string; value: T; options: readonly T[]; label: (v: T) => string; onChange: (v: T) => void }) {
  return (
    <NativeSelect id={id} size="sm" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => <NativeSelectOption key={o} value={o}>{label(o)}</NativeSelectOption>)}
    </NativeSelect>
  );
}
const Pick = ({ on, id, onClick, children }: { on: boolean; id?: string; onClick: () => void; children: ReactNode }) => (
  <Button id={id} size="xs" variant={on ? 'default' : 'outline'} aria-pressed={on} onClick={onClick}>{children}</Button>
);

/** Speed, speed curve, pitch, reverse and freeze frame. */
export function SpeedSection({ clip: c, upd, onReverse, onFreeze }: { clip: Clip; upd: Upd; onReverse: () => void; onFreeze: () => void }) {
  const { store } = useEditor();
  const { t } = useI18n();
  // the slider is logarithmic: 1× sits in the middle and half as far each way feels the same
  const toLog = (v: number) => Math.log10(v), fromLog = (v: number) => Math.round(10 ** v * 100) / 100;
  const kind = store.clipKind(c);
  return (
    <div id="speedSection" className="flex flex-col gap-2.5">
      <SectionTitle>{t('speed.section')}</SectionTitle>
      <Field label={`${t('speed.speed')} · ${c.speed.toFixed(2)}×`}>
        <input id="speedSlider" type="range" aria-label={t('speed.speed')} className="w-full accent-current" min={toLog(SPEED_MIN)} max={toLog(SPEED_MAX)} step={0.01} key={c.speed} defaultValue={toLog(c.speed)}
          onPointerUp={(e) => store.setSpeed(c.id, fromLog(Number(e.currentTarget.value)))} onKeyUp={(e) => store.setSpeed(c.id, fromLog(Number(e.currentTarget.value)))} />
      </Field>
      <div className="flex flex-wrap gap-1.5" data-testid="speed-presets">
        {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => <Pick key={v} on={c.speed === v} onClick={() => store.setSpeed(c.id, v)}>{v}×</Pick>)}
      </div>
      <Field label={t('speed.curve')}>
        <Select<SpeedCurveKey> id="speedCurve" value={c.speedCurve} options={['none', ...SPEED_CURVES]} label={(k) => t('speed.curve.' + k)} onChange={(k) => store.setSpeed(c.id, c.speed, k)} />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        <Pick id="btnKeepPitch" on={c.keepPitch} onClick={() => upd({ keepPitch: !c.keepPitch })}>♪ {t('speed.keepPitch')}</Pick>
        <Pick id="btnReverse" on={!!c.reversedFrom} onClick={onReverse}>⏪ {t('speed.reverse')}</Pick>
        {kind === 'video' && <Button id="btnFreeze" size="xs" variant="outline" title={t('freeze.hint')} onClick={onFreeze}>❄ {t('freeze.action')}</Button>}
      </div>
      <p className="text-muted-foreground text-xs leading-relaxed">{t('speed.hint')}</p>
    </div>
  );
}

/** What is behind a picture that does not fill the frame. */
export function CanvasSection({ clip: c, upd, live, commit }: Edit) {
  const { store } = useEditor();
  const { t } = useI18n();
  const all = () => {
    store.pushHistory();
    for (const x of store.project.clips) if (x.kind === 'media' && store.getTrack(x.trackId)?.kind === 'video') store.updateClip(x.id, { canvasFill: c.canvasFill, canvasColor: c.canvasColor }, { silent: true });
    store.changed('canvas');
  };
  return (
    <div id="canvasSection" className="flex flex-col gap-2.5">
      <SectionTitle>{t('canvas.section')}</SectionTitle>
      <div className="flex flex-wrap items-center gap-1.5">
        {(['none', 'blur', 'color'] as CanvasFill[]).map((k) => <Pick key={k} id={'btnFill-' + k} on={c.canvasFill === k} onClick={() => upd({ canvasFill: k })}>{t('canvas.' + k)}</Pick>)}
        {c.canvasFill === 'color' && <Input type="color" aria-label={t('canvas.color')} className="h-7 w-12 p-1" value={c.canvasColor} onChange={(e) => live({ canvasColor: e.target.value })} onBlur={commit} />}
        <Button size="xs" variant="ghost" onClick={all}>{t('canvas.all')}</Button>
      </div>
    </div>
  );
}

/** Moving effects, green screen and masks. */
export function PixelFxSection({ clip: c, upd, live, commit }: Edit) {
  const { t } = useI18n();
  const { vfx: v, chroma: k, mask: m } = c;
  const mask = (key: 'x' | 'y' | 'width' | 'height' | 'rotation' | 'feather', min: number, max: number) => (
    <RangeField testId={'mask-' + key} label={t('mask.' + key)} value={m[key]} min={min} max={max} step={1} unit="" onChange={(n) => live({ mask: { ...c.mask, [key]: n } })} onCommit={commit} />
  );
  const key = (n: 'similarity' | 'smooth' | 'spill') => (
    <RangeField testId={'chroma-' + n} label={t('chroma.' + n)} value={k[n]} min={0} max={100} step={1} unit="" onChange={(x) => live({ chroma: { ...c.chroma, [n]: x } })} onCommit={commit} />
  );
  return (
    <div id="pixelFxSection" className="flex flex-col gap-2.5">
      <SectionTitle>{t('vfx.section')}</SectionTitle>
      <Select<VideoEffect> id="vfxType" value={v.type} options={VIDEO_EFFECTS} label={(x) => t('vfx.' + x)} onChange={(type) => upd({ vfx: defaultVfx({ ...v, type }) })} />
      {v.type !== 'none' && (
        <div className="grid grid-cols-2 gap-2.5">
          <RangeField testId="vfx-intensity" label={t('vfx.intensity')} value={v.intensity} min={0} max={100} step={1} unit="" onChange={(n) => live({ vfx: { ...c.vfx, intensity: n } })} onCommit={commit} />
          <RangeField testId="vfx-speed" label={t('vfx.speed')} value={v.speed} min={0} max={4} step={0.05} unit="×" onChange={(n) => live({ vfx: { ...c.vfx, speed: n } })} onCommit={commit} />
        </div>
      )}
      <SectionTitle>{t('chroma.section')}</SectionTitle>
      <div className="flex flex-wrap items-center gap-1.5">
        <Pick id="btnChroma" on={k.on} onClick={() => upd({ chroma: defaultChroma({ ...k, on: !k.on }) })}>{k.on ? t('grade.on') : t('grade.off')}</Pick>
        {k.on && <Input id="chromaColor" type="color" aria-label={t('chroma.color')} className="h-7 w-12 p-1" value={k.color} onChange={(e) => live({ chroma: { ...c.chroma, color: e.target.value } })} onBlur={commit} />}
        {k.on && ['#00d000', '#0047bb'].map((col) => <button key={col} type="button" aria-label={col} className="size-6 rounded-sm border border-white/20" style={{ background: col }} onClick={() => upd({ chroma: { ...k, color: col } })} />)}
      </div>
      {k.on && <div className="grid grid-cols-2 gap-2.5">{key('similarity')}{key('smooth')}{key('spill')}</div>}
      <SectionTitle>{t('mask.section')}</SectionTitle>
      <div className="flex gap-1.5">
        <Select<MaskType> id="maskType" value={m.type} options={MASK_TYPES} label={(x) => t('mask.' + x)} onChange={(type) => upd({ mask: defaultMask({ ...m, type }) })} />
        {m.type !== 'none' && <Pick id="btnMaskInvert" on={m.invert} onClick={() => upd({ mask: { ...m, invert: !m.invert } })}>{t('mask.invert')}</Pick>}
      </div>
      {m.type !== 'none' && (
        <div className="grid grid-cols-2 gap-2.5">
          {mask('x', -50, 50)}{mask('y', -50, 50)}
          {m.type !== 'linear' && m.type !== 'mirror' && mask('width', 1, 150)}{m.type !== 'linear' && mask('height', 1, 150)}
          {mask('rotation', -180, 180)}{mask('feather', 0, 100)}
        </div>
      )}
    </div>
  );
}

/** Ready-made text looks, and how the text comes in, moves and goes out. */
export function TextAnimSection({ clip: c, upd, live, commit }: Edit) {
  const { t } = useI18n();
  const secs = (key: 'animInDur' | 'animOutDur') => (
    <RangeField testId={key} label={t('tanim.duration')} value={c[key]} min={0.1} max={Math.max(0.2, Math.min(5, c.duration))} step={0.1} unit="s" onChange={(v) => live({ [key]: v } as Partial<Clip>)} onCommit={commit} />
  );
  return (
    <div id="textAnimSection" className="flex flex-col gap-2.5">
      <SectionTitle>{t('tanim.styles')}</SectionTitle>
      <div className="grid grid-cols-4 gap-1.5" data-testid="text-styles">
        {TEXT_STYLES.map((s) => (
          <button key={s.key} type="button" data-style={s.key} title={t('tanim.style.' + s.key)} aria-label={t('tanim.style.' + s.key)} className="grid h-10 place-items-center overflow-hidden rounded border bg-neutral-800 text-sm font-bold hover:border-white/50"
            onClick={() => { void ensureFont(s.style.fontFamily!); upd(s.style); }}>
            <span className="rounded-sm px-1" style={{ ...s.css, fontFamily: `"${s.style.fontFamily}", sans-serif` }}>Aa</span>
          </button>
        ))}
      </div>
      <SectionTitle>{t('tanim.section')}</SectionTitle>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t('tanim.in')}><Select id="animIn" value={c.animIn} options={TEXT_ANIM_IN} label={(v) => t('tanim.' + v)} onChange={(v) => upd({ animIn: v })} /></Field>
        {c.animIn !== 'none' ? secs('animInDur') : <div />}
        <Field label={t('tanim.out')}><Select id="animOut" value={c.animOut} options={TEXT_ANIM_OUT} label={(v) => t('tanim.' + v)} onChange={(v) => upd({ animOut: v })} /></Field>
        {c.animOut !== 'none' ? secs('animOutDur') : <div />}
        <Field label={t('tanim.loop')}><Select id="animLoop" value={c.animLoop} options={TEXT_ANIM_LOOP} label={(v) => t('tanim.' + v)} onChange={(v) => upd({ animLoop: v })} /></Field>
        {c.animLoop === 'karaoke' && <Field label={t('tanim.highlight')}><Input type="color" className="h-8 p-1" value={c.highlightColor} onChange={(e) => live({ highlightColor: e.target.value })} onBlur={commit} /></Field>}
      </div>
    </div>
  );
}
