import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Film, ImagePlus, Music, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useEditor, useI18n, useStoreEvents } from '../hooks/useEditor';
import { useImportFiles } from '../hooks/useImportFiles';
import { AUDIO_ACCEPT_ATTRIBUTE } from '../engine/media';
import { formatDurationShort } from '../engine/state';
import { TEMPLATE_CATEGORIES, TEMPLATES, buildTemplate, ratioLabel, templateSeconds, type Fill, type Template } from '../engine/templates';
import { templatePreview } from '../engine/template-preview';
import { ensureFonts } from '../engine/fonts';
import { cn } from '@/lib/utils';

/** Pick a template, put pictures and videos in its shots, change its texts, and get a finished cut. */
export function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const ix = lang === 'tr' ? 0 : 1;
  const [picked, setPicked] = useState<Template | null>(null);
  const [category, setCategory] = useState<string>('all');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(lang);
    return TEMPLATES.filter((x) => (category === 'all' || x.category === category) && (!q || `${x.name[ix]} ${x.about[ix]} ${ratioLabel(x.ratio)}`.toLocaleLowerCase(lang).includes(q)));
  }, [category, query, lang, ix]);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent id="templatesDialog" className="dark bg-background text-foreground flex h-[88dvh] max-w-[min(1100px,calc(100vw-1rem))] flex-col gap-3 p-4 sm:max-w-[min(1100px,calc(100vw-2rem))]">
        {picked ? <Editor key={picked.id} tpl={picked} ix={ix} onBack={() => setPicked(null)} onDone={onClose} /> : (
          <>
            <div className="pr-8">
              <DialogTitle>{t('tpl.title')}</DialogTitle>
              <DialogDescription>{t('tpl.desc', { n: TEMPLATES.length })}</DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {['all', ...TEMPLATE_CATEGORIES].map((c) => <Button key={c} size="xs" variant={category === c ? 'default' : 'outline'} aria-pressed={category === c} data-category={c} onClick={() => setCategory(c)}>{t('tpl.cat.' + c)}</Button>)}
              <Input id="templateSearch" className="ml-auto h-8 w-44 max-[600px]:ml-0 max-[600px]:w-full" placeholder={t('tpl.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div id="templateGrid" className="grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 overflow-y-auto pr-1">
              {shown.map((x) => <Card key={x.id} tpl={x} ix={ix} onPick={() => setPicked(x)} />)}
              {!shown.length && <p className="text-muted-foreground col-span-full py-8 text-center text-sm">{t('tpl.none')}</p>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// posters are drawn one after another on the one preview canvas, and only once a card is near the screen
let queue: Promise<unknown> = Promise.resolve();
function Card({ tpl, ix, onPick }: { tpl: Template; ix: 0 | 1; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      queue = queue.then(async () => { if (!alive) return; const url = await templatePreview().poster(tpl, ix); if (alive) setSrc(url); await new Promise((r) => setTimeout(r)); }).catch((e) => console.warn('[veditor] template poster failed', tpl.id, e));
    }, { rootMargin: '200px' });
    io.observe(ref.current!);
    return () => { alive = false; io.disconnect(); };
  }, [tpl, ix]);
  return (
    <button ref={ref} type="button" data-template={tpl.id} onClick={onPick} className="group flex flex-col gap-1.5 rounded-lg border p-1.5 text-left transition-colors hover:border-white/50 focus-visible:ring-2">
      <span className="grid h-44 w-full place-items-center overflow-hidden rounded bg-neutral-900">
        {src && <img src={src} alt="" className="max-h-full max-w-full object-contain" draggable={false} />}
      </span>
      <span className="text-xs leading-tight font-medium">{tpl.name[ix]}</span>
      <span className="text-muted-foreground flex gap-1.5 text-[10px]"><span>{ratioLabel(tpl.ratio)}</span><span>{Math.round(templateSeconds(tpl))} s</span><span className="flex items-center gap-0.5"><Film className="size-2.5" />{tpl.shots.length}</span></span>
    </button>
  );
}

function Editor({ tpl, ix, onBack, onDone }: { tpl: Template; ix: 0 | 1; onBack: () => void; onDone: () => void }) {
  const { store, player } = useEditor();
  const { t } = useI18n();
  useStoreEvents(['media']);
  const importFiles = useImportFiles();
  const [fills, setFills] = useState<(Fill | null)[]>(() => tpl.shots.map(() => null));
  const [texts, setTexts] = useState(() => tpl.texts.map((x) => x.text[ix]));
  const [music, setMusic] = useState<string | null>(null);
  const files = useRef<HTMLInputElement>(null), one = useRef<HTMLInputElement>(null), sound = useRef<HTMLInputElement>(null);
  const slot = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const visual = [...store.media.values()].filter((m) => m.kind !== 'audio');
  const filled = fills.filter((f) => f && store.media.has(f.mediaId)).length;

  // the live preview: the template running in a loop with what is in it so far
  const own = fills.map((f) => (f ? store.media.get(f.mediaId) ?? null : null));
  const ownKey = own.map((m) => (m ? `${m.id}${m.poster ? 1 : 0}${m.thumbnails.length}` : '-')).join();
  const ownRef = useRef(own); ownRef.current = own;
  const shownTexts = useDebounced(texts, 250);
  useEffect(() => {
    const pv = templatePreview(), box = stage.current!;
    pv.canvas.className = 'absolute inset-2 size-[calc(100%-1rem)] object-contain';
    box.appendChild(pv.canvas);
    let raf = 0, alive = true;
    // after any poster still being drawn on the same canvas
    queue = queue.then(async () => {
      if (!alive) return;
      const total = await pv.show(tpl, shownTexts, ownRef.current, 640), from = performance.now();
      const step = () => { if (!alive) return; pv.render(((performance.now() - from) / 1000) % Math.max(0.1, total)); raf = requestAnimationFrame(step); };
      step();
    }).catch((e) => console.warn('[veditor] template preview failed', e));
    return () => { alive = false; cancelAnimationFrame(raf); pv.canvas.remove(); };
  }, [tpl, shownTexts, ownKey]);

  const place = (ids: string[], from?: number) => setFills((old) => {
    const next = [...old];
    let i = from ?? 0;
    for (const mediaId of ids) {
      if (from === undefined) { while (i < next.length && next[i]) i++; }
      if (i >= next.length) break;
      next[i++] = { mediaId, from: 0 };
    }
    return next;
  });
  const add = async (list: FileList | null, from?: number) => { const got = (await importFiles([...(list ?? [])])).filter((m) => m.kind !== 'audio'); place(got.map((m) => m.id), from); };
  const create = () => {
    if (!filled) { toast.error(t('tpl.needMedia')); return; }
    player.pause();
    const m = music ? store.media.get(music) : null;
    const project = buildTemplate(tpl, fills, store.media, texts, tpl.name[ix], m ? { media: m } : null);
    void ensureFonts(project.clips.filter((c) => c.kind === 'text').map((c) => c.fontFamily));
    store.replaceProject(project);
    player.seek(0);
    toast.success(t('tpl.done'));
    onDone();
  };

  return (
    <>
      <div className="flex items-center gap-2 pr-8">
        <Button id="btnTemplateBack" size="icon-sm" variant="ghost" aria-label={t('tpl.back')} onClick={onBack}><ArrowLeft /></Button>
        <div className="min-w-0"><DialogTitle className="truncate">{tpl.name[ix]}</DialogTitle><DialogDescription className="truncate">{tpl.about[ix]} · {ratioLabel(tpl.ratio)}</DialogDescription></div>
      </div>
      <div className="flex min-h-0 flex-1 gap-4 max-[760px]:flex-col max-[760px]:overflow-y-auto">
        <div ref={stage} id="templateStage" className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-black/60 max-[760px]:h-[34dvh] max-[760px]:flex-none" />
        <div className="flex w-[400px] shrink-0 flex-col gap-3 overflow-y-auto pr-1 max-[760px]:w-full max-[760px]:overflow-visible">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button id="btnTemplateFiles" size="sm" onClick={() => files.current?.click()}><ImagePlus /> {t('tpl.addFiles')}</Button>
            {visual.length > 0 && <Button id="btnTemplateLibrary" size="sm" variant="outline" onClick={() => place(visual.map((m) => m.id))}>{t('tpl.fromLibrary')}</Button>}
            <span className="text-muted-foreground text-xs" id="templateFilled">{t('tpl.filled', { n: filled, m: tpl.shots.length })}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {tpl.shots.map((shot, i) => {
              const m = own[i], spare = m?.kind === 'video' ? m.duration - shot.seconds : 0;
              return (
                <div key={i} className="flex flex-col gap-1">
                  <div className={cn('relative aspect-square overflow-hidden rounded border', !m && 'border-dashed')}>
                    <button type="button" data-slot-index={i} className="grid size-full place-items-center bg-neutral-900" aria-label={t('tpl.shot', { n: i + 1 })} onClick={() => { slot.current = i; one.current?.click(); }}>
                      {m ? <img src={m.kind === 'image' ? m.url : m.poster ?? m.thumbnails[0]?.url} alt={m.name} className="size-full object-cover" /> : <ImagePlus className="text-muted-foreground size-5" />}
                    </button>
                    <span className="pointer-events-none absolute bottom-0.5 left-0.5 rounded bg-black/70 px-1 text-[10px] text-white">{i + 1} · {shot.seconds}s</span>
                    {m && <button type="button" aria-label={t('tpl.clear')} className="absolute top-0.5 right-0.5 rounded bg-black/70 p-0.5 text-white" onClick={() => setFills((o) => o.map((f, j) => (j === i ? null : f)))}><X className="size-3" /></button>}
                  </div>
                  {spare > 0.2 && <input type="range" aria-label={t('tpl.from')} title={`${t('tpl.from')} ${formatDurationShort(fills[i]!.from)}`} className="w-full accent-current" min={0} max={spare} step={0.1} value={fills[i]!.from} onChange={(e) => { const from = Number(e.target.value); setFills((o) => o.map((f, j) => (j === i && f ? { ...f, from } : f))); }} />}
                </div>
              );
            })}
          </div>
          {tpl.texts.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-muted-foreground text-xs font-medium">{t('tpl.texts')}</span>
              {tpl.texts.map((x, i) => (
                <label key={i} className="flex items-start gap-2 text-xs">
                  <span className="text-muted-foreground w-9 shrink-0 pt-2 tabular-nums">{x.from + 1}{x.to > x.from ? `–${x.to + 1}` : ''}</span>
                  <Textarea data-template-text={i} rows={1} className="min-h-8 py-1.5 text-sm" value={texts[i]} onChange={(e) => setTexts((o) => o.map((v, j) => (j === i ? e.target.value : v)))} />
                </label>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Button id="btnTemplateMusic" size="sm" variant="outline" className="min-w-0" onClick={() => sound.current?.click()}><Music /> <span className="truncate">{music ? store.media.get(music)?.name : t('tpl.music')}</span></Button>
            {music && <Button size="icon-sm" variant="ghost" aria-label={t('tpl.clear')} onClick={() => setMusic(null)}><X /></Button>}
          </div>
        </div>
      </div>
      <input ref={files} id="templateFilesInput" type="file" hidden multiple accept="image/*,video/*" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
      <input ref={one} id="templateSlotInput" type="file" hidden accept="image/*,video/*" onChange={(e) => { void add(e.target.files, slot.current); e.target.value = ''; }} />
      <input ref={sound} type="file" hidden accept={AUDIO_ACCEPT_ATTRIBUTE} onChange={async (e) => { const [m] = await importFiles([...(e.target.files ?? [])].slice(0, 1)); e.target.value = ''; if (m) setMusic(m.id); }} />
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
        <span className="text-muted-foreground mr-auto text-xs">{store.project.clips.length ? t('tpl.replaces') : filled && filled < tpl.shots.length ? t('tpl.repeats') : ''}</span>
        <Button id="btnTemplateCreate" disabled={!filled} onClick={create}>{t('tpl.create')}</Button>
      </div>
    </>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, set] = useState(value);
  useEffect(() => { const id = setTimeout(() => set(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}
