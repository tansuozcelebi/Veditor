import { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, Circle, Copy, ExternalLink, Globe2, Library, Maximize2, MonitorUp, PictureInPicture2, RotateCw, Square, Volume2, VolumeX, X } from 'lucide-react';
import Hls from 'hls.js';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Badge } from '@/components/ui/badge';
import { formatBytes, formatTime } from '@/features/video-editor';
import { cn } from '@/lib/utils';
import type { Channel } from '../engine/catalog';
import { t as tt, useI18n } from '../engine/i18n';
import { canRecord, captureFrom, isMp4, startRecording, startSegmentRecording, toMp4, type Recording } from '../engine/recorder';
import { useFullscreen } from '../engine/fullscreen';
import { switchChannel, toggleLayer } from '../engine/motion';
import { prefs } from '../engine/prefs';
import { onRecordings, savedRecordings, saveRecording, type SavedRecording } from '../engine/recordings';
import { Connecting } from './Connecting';
import { FullscreenControls } from './FullscreenControls';
import { RadioStage } from './RadioStage';
import { RecordingsDialog } from './RecordingsDialog';
import { TimeshiftBar } from './TimeshiftBar';

type Status = 'idle' | 'loading' | 'playing' | 'error';
/** `errPolicy` is this page's own CSP, so it says nothing about the channel itself. */
export type ErrorKind = 'errCors' | 'errNetwork' | 'errMedia' | 'errPolicy';

const isHls = (url: string) => /\.m3u8(\?|$)/i.test(url);

/**
 * Whether a channel can be tried in a frame on this page. A frame loads the address as its own
 * document, so the broadcaster's CORS policy no longer matters: a web-player page or a plain video
 * file plays there, and so does an HLS playlist in a browser that decodes HLS itself (Safari, Chrome
 * on Android). Two things a frame cannot get round: an http:// address on an https:// page (mixed
 * content is blocked outright), and HLS in a browser that cannot play it natively – the frame would
 * only offer the playlist as a download.
 */
function frameSupport(url: string): { ok: true } | { ok: false; reason: 'insecure' | 'noHls' } {
  if (typeof location !== 'undefined' && location.protocol === 'https:' && /^http:/i.test(url)) return { ok: false, reason: 'insecure' };
  if (isHls(url) && typeof document !== 'undefined' && !document.createElement('video').canPlayType('application/vnd.apple.mpegurl')) return { ok: false, reason: 'noHls' };
  return { ok: true };
}

/**
 * Plays one channel, shares the screen, and records either of them.
 *
 * Most public streams are HLS, which no browser but Safari decodes on its own, so hls.js feeds the
 * segments through Media Source Extensions. That also makes the picture same-origin, which is what
 * lets the recorder capture it at all.
 */
export function StreamPlayer({ channel, direction = 0, onSendToEditor, onFailed, onPlaying, onDismiss, globe, globeOpen = false, onGlobe, onStep, canStep = false, fullRef, fill = false, className }: {
  channel: Channel | null;
  /** Which way the switch went (-1 previous, +1 next, 0 picked from the list) – the picture slides in from there. */
  direction?: number;
  /** Hands a finished recording to the host (the editor page) – hidden when not provided. */
  onSendToEditor?: (file: File) => void | Promise<void>;
  /** The stream was refused, unreachable or undecodable; never fired for the page's own CSP. */
  onFailed?: (channel: Channel, reason: Exclude<ErrorKind, 'errPolicy'>) => void;
  /** A picture arrived – whatever was remembered about this channel is out of date. */
  onPlaying?: (channel: Channel) => void;
  /** Closes a channel that would not open. */
  onDismiss?: () => void;
  /** Lies over the picture while `globeOpen`; what plays then goes on in the corner. */
  globe?: React.ReactNode;
  globeOpen?: boolean;
  onGlobe?: (open: boolean) => void;
  /** Previous (-1) and next (+1) channel, for the buttons in full screen. */
  onStep?: (delta: number) => void;
  canStep?: boolean;
  /** Receives the function that opens full screen; to be called from a click, or the browser refuses. */
  fullRef?: React.RefObject<((landscape: boolean) => void) | null>;
  /** On a phone: takes all the height there is, the menu below being folded. */
  fill?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const directionRef = useRef(direction); directionRef.current = direction;
  // a new channel slides in and is introduced by a short "now playing" card
  // keyed on the channel's identity: the object itself is rebuilt whenever preferences are written
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (channel) return switchChannel(videoRef.current, cardRef.current, directionRef.current); }, [channel?.key]);
  const hlsRef = useRef<Hls | null>(null);
  const shareRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<ReturnType<typeof startRecording> | null>(null);

  const [status, setStatus] = useState<Status>('idle');
  const [errorKind, setErrorKind] = useState<ErrorKind>('errNetwork');
  const [sharing, setSharing] = useState(false);
  const [recordingMs, setRecordingMs] = useState<number | null>(null);
  const [result, setResult] = useState<Recording | null>(null);
  /** Progress of the conversion to MP4, while one runs. */
  const [converting, setConverting] = useState<number | null>(null);
  const [muted, setMuted] = useState(() => prefs.settings().muted);
  const [volume, setVolume] = useState(() => prefs.settings().volume);
  // remembered for the next visit, but not on every step of a drag; sharing mutes for its own reasons
  const sharingRef = useRef(false); sharingRef.current = sharing;
  useEffect(() => {
    const id = setTimeout(() => { const s = prefs.settings(); if (!sharingRef.current && (s.volume !== volume || s.muted !== muted)) prefs.update({ volume, muted }); }, 400);
    return () => clearTimeout(id);
  }, [volume, muted]);
  const [saved, setSaved] = useState<SavedRecording[]>([]);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    const read = () => void savedRecordings().then((l) => { if (alive) setSaved(l); });
    read();
    const off = onRecordings(read);
    return () => { alive = false; off(); };
  }, []);
  const layerRef = useRef<HTMLDivElement>(null);
  const shown = !!globe && globeOpen;
  useEffect(() => { toggleLayer(layerRef.current, shown); }, [shown]);
  const [attempt, setAttempt] = useState(0);
  /** The channel is shown in a frame instead of the player (the third way out of a failed stream). */
  const [framed, setFramed] = useState(false);
  useEffect(() => { setFramed(false); }, [channel?.key]);

  // Kept in a ref so a caller that passes fresh closures cannot restart the stream: the channel
  // effect only registers listeners, which read the ref long after this has run.
  const reportRef = useRef({ onFailed, onPlaying });
  useEffect(() => { reportRef.current = { onFailed, onPlaying }; });

  const teardown = useCallback(() => {
    hlsRef.current?.destroy();
    hlsRef.current = null;
    const video = videoRef.current;
    if (video) { video.removeAttribute('src'); video.srcObject = null; video.load(); }
  }, []);

  // ---------- play the selected channel ----------
  useEffect(() => {
    if (!channel || sharing) return;
    const video = videoRef.current!;
    teardown();
    setStatus('loading');
    let blocked = false;
    const onViolation = (e: SecurityPolicyViolationEvent) => { if (/media|connect|worker/.test(e.effectiveDirective)) blocked = true; };
    document.addEventListener('securitypolicyviolation', onViolation);
    const fail = (kind: ErrorKind) => {
      clearTimeout(patience);
      const final = blocked ? 'errPolicy' : kind;
      setErrorKind(final);
      setStatus('error');
      // a blocked request is this page's policy, not the channel's – it must not mark the channel
      if (final !== 'errPolicy') reportRef.current.onFailed?.(channel, final);
    };

    if (isHls(channel.url) && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true, backBufferLength: 300, // keeps five minutes of what was played, so a live channel can be rewound into it
 manifestLoadingMaxRetry: 2, fragLoadingMaxRetry: 3, levelLoadingMaxRetry: 2 });
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => { void video.play().catch(() => {}); });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          // a blocked cross-origin request surfaces as a response-less network error
          fail(data.response && data.response.code ? 'errNetwork' : 'errCors');
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          fail('errMedia');
        } else {
          fail('errNetwork');
        }
        hls.destroy();
        if (hlsRef.current === hls) hlsRef.current = null;
      });
      hls.loadSource(channel.url);
      hls.attachMedia(video);
    } else {
      // Safari plays HLS natively; everything else here is a plain file or an MPEG-TS stream
      video.src = channel.url;
      void video.play().catch(() => {});
    }

    // a host that accepts the connection and then says nothing would leave it connecting for ever
    const patience = setTimeout(() => { if (video.readyState < 2) fail('errNetwork'); }, 25000);
    const onPlaying = () => { clearTimeout(patience); setStatus('playing'); reportRef.current.onPlaying?.(channel); };
    const onError = () => fail(video.error?.code === 4 ? 'errMedia' : 'errNetwork');
    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onError);
    return () => {
      clearTimeout(patience);
      document.removeEventListener('securitypolicyviolation', onViolation);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', onError);
      teardown();
    };
  }, [channel, sharing, attempt, teardown]);

  useEffect(() => { const v = videoRef.current; if (v) { v.muted = muted; v.volume = volume; } }, [muted, volume]);

  // The captured screen is attached here rather than in the click handler: flipping `sharing` also
  // re-runs the channel effect, whose cleanup clears the element – this effect is declared after it,
  // so React applies them in that order and the picture survives.
  useEffect(() => {
    const stream = shareRef.current;
    const video = videoRef.current;
    if (!sharing || !stream || !video) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
    return () => { video.srcObject = null; };
  }, [sharing]);

  // ---------- screen sharing ----------
  const stopSharing = useCallback(() => {
    shareRef.current?.getTracks().forEach((track) => track.stop());
    shareRef.current = null;
    setSharing(false);
    setStatus(channel ? 'loading' : 'idle');
  }, [channel]);

  const startSharing = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) { toast.error(t('share.unsupported')); return; }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      shareRef.current = stream;
      setMuted(true);                           // never echo the machine's own audio back at it
      setSharing(true);                         // the effect below puts it on screen, after the
      setStatus('playing');                     // channel effect has torn the previous source down
      stream.getVideoTracks()[0]?.addEventListener('ended', stopSharing); // the browser's own "stop sharing"
    } catch (e) {
      const name = (e as DOMException)?.name ?? '';
      if (name === 'AbortError') return;                       // the picker was dismissed – not an error
      toast.error(name === 'NotAllowedError' ? t('share.denied') : t('share.failed', { e: name || String(e) }));
    }
  }, [t, stopSharing]);

  // ---------- recording ----------
  // Two ways, and the better one first. An HLS channel is already arriving as finished segments, so
  // they are simply kept: original quality, no decoder, and nothing the browser can refuse. Only a
  // shared screen or a natively played stream needs MediaRecorder, which can have no more than the
  // page is allowed to look at – and a cross-origin video is not that.
  const beginRecording = useCallback(() => {
    const name = sharing ? 'ekran' : (channel?.sortName || 'yayin');
    const begin = (start: () => ReturnType<typeof startRecording>) => {
      try {
        recorderRef.current = start();
        setRecordingMs(0);
        setResult(null);
      } catch (e) {
        toast.error(t('rec.failed', { e: String((e as Error)?.message ?? e) }));
      }
    };

    const hls = hlsRef.current;
    if (!sharing && hls && status === 'playing') {
      begin(() => startSegmentRecording(hls, name, setRecordingMs));
      toast.success(t('rec.lossless'), { duration: 6000 });
      return;
    }

    if (!canRecord()) { toast.error(t('rec.unsupported')); return; }
    if (status !== 'playing' && !sharing) { toast.error(t('rec.noStream'), { duration: 8000 }); return; }
    const { stream, blocked } = sharing ? { stream: shareRef.current, blocked: false } : captureFrom(videoRef.current!);
    if (!stream || !stream.getTracks().length) {
      toast.error(blocked ? t('rec.tainted') : t('rec.noStream'), { duration: 10000 });
      return;
    }
    begin(() => startRecording(stream, name, setRecordingMs));
  }, [channel, sharing, status, t]);

  const endRecording = useCallback(async () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    setRecordingMs(null);
    if (!rec) return;
    let done: Recording;
    try {
      done = await rec.stop();
    } catch (e) {
      toast.error(t('rec.failed', { e: String((e as Error)?.message ?? e) }));
      return;
    }
    // stored before anything else happens to it: whatever goes wrong from here on, it is not lost
    const id = await saveRecording(done).catch((e) => { toast.error(t('recs.failed', { e: String((e as Error)?.message ?? e) }), { duration: 15000 }); return null; });
    // every recording is offered as .mp4; a TS or WebM one is converted here, in the browser
    if (!isMp4(done)) {
      setConverting(0);
      try {
        done = await toMp4(done, (r) => setConverting(r));
        if (id) await saveRecording(done, id).catch(() => { /* the original is still there */ });
      } catch (e) {
        const ext = done.fileName.split('.').pop() ?? '';
        toast.warning(t('rec.convertFailed', { ext, e: String((e as Error)?.message ?? e).split('\n')[0] }), { duration: 10000 });
      } finally {
        setConverting(null);
      }
    }
    setResult(done);
    toast.success(t('rec.done', { size: formatBytes(done.blob.size) }));
  }, [t]);

  // closing the tab would take a running recording with it: the browser asks first
  useEffect(() => {
    if (recordingMs === null && converting === null) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [recordingMs === null, converting === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop everything when the page goes away, so no capture keeps running in the background. What was
  // being recorded is finished and stored, not thrown away: going to another menu page is no cancel.
  useEffect(() => () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    void rec?.stop().then((r) => saveRecording(r)).then(() => toast.success(tt('recs.kept')), (e) => toast.error(tt('recs.failed', { e: String((e as Error)?.message ?? e) })));
    shareRef.current?.getTracks().forEach((track) => track.stop());
    hlsRef.current?.destroy();
  }, []);

  const fs = useFullscreen(stageRef, { hold: status !== 'playing' || shown });
  useEffect(() => { if (!fullRef) return; fullRef.current = (landscape) => void fs.enter(landscape); return () => { fullRef.current = null; }; }, [fullRef, fs.enter]); // eslint-disable-line react-hooks/exhaustive-deps
  // in full screen a tap first brings the buttons back; only the next one pauses
  const wasHidden = useRef(false);

  const label = sharing ? t('share.on') : channel?.sortName ?? '';

  return (
    <section className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)} id="playerPanel">
      {/* on a phone the picture is a 16:9 band at the top, so the channel list keeps the rest */}
      <div
        ref={stageRef} id="playerStage" data-full={fs.full}
        className={cn('flex min-h-0 flex-1 items-center justify-center bg-black', fs.covering ? 'fixed inset-0 z-50 h-dvh w-screen' : cn('relative', !fs.full && !fill && 'max-[900px]:flex-none', !fs.full && !fill && (shown ? 'max-[900px]:h-[36dvh]' : 'max-[900px]:aspect-video')))}
        onPointerDownCapture={(e) => { wasHidden.current = fs.full && !fs.controls && e.pointerType !== 'mouse'; fs.wake(); }}
        onPointerMove={(e) => { if (fs.full && e.pointerType === 'mouse') fs.wake(); }}
      >
        <video
          ref={videoRef}
          id="playerVideo"
          className={cn('max-h-full max-w-full', fs.full && !shown && 'size-full object-contain', shown && (status === 'playing' ? 'absolute right-14 bottom-3 z-20 aspect-video w-56 cursor-pointer rounded-lg bg-black shadow-2xl ring-1 ring-white/25 max-[900px]:w-32' : 'invisible'))}
          playsInline
          autoPlay
          controls={false}
          onClick={() => { const v = videoRef.current!; if (wasHidden.current) return; if (shown) onGlobe?.(false); else if (v.paused) void v.play().catch(() => {}); else v.pause(); }}
        />
        {channel?.kind === 'radio' && !sharing && !shown && status !== 'error' && <RadioStage channel={channel} playing={status === 'playing'} />}
        {globe && <div ref={layerRef} className="absolute inset-0 z-10" id="globeLayer">{globe}</div>}
        {status === 'idle' && !sharing && !shown && <p className="text-muted-foreground absolute text-sm" id="playerIdle">{t('player.idle')}</p>}
        {status === 'loading' && channel && <Connecting channel={channel} />}
        {status === 'error' && !framed && (
          <div className={cn('absolute z-30 max-w-md rounded-xl bg-black/85 max-[900px]:max-h-full max-[900px]:overflow-y-auto', fs.full && 'mx-[4.75rem]')}>
          {onDismiss && <Button id="btnErrorClose" size="icon-sm" variant="ghost" className="absolute top-1.5 right-1.5" aria-label={t('player.dismiss')} title={t('player.dismiss')} onClick={() => { fs.exit(); onDismiss(); }}><X /></Button>}
          <div className="p-6 text-center max-[900px]:p-3" id="playerError">
            <p className="mb-1 font-semibold text-red-400">{t('player.error')}</p>
            <p className="mb-3 text-sm text-white/80">{t(`player.${errorKind}`)}</p>
            <div className={cn('flex justify-center gap-2', fs.full && 'flex-wrap')}>
              <Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}><RotateCw /> {t('player.retry')}</Button>
              {channel && <Button size="sm" variant="outline" asChild><a href={channel.url} target="_blank" rel="noreferrer"><ExternalLink /> {t('player.open')}</a></Button>}
              {channel && (() => {
                const frame = frameSupport(channel.url);
                return (
                  <Button id="btnFrame" size="sm" variant="outline" disabled={!frame.ok} title={frame.ok ? t('frame.hint') : t('frame.no.' + frame.reason)} onClick={() => setFramed(true)}>
                    <AppWindow /> {t('frame.try')}
                  </Button>
                );
              })()}
            </div>
            {channel && !frameSupport(channel.url).ok && <p className="mt-2 text-[11px] text-white/50" id="frameUnavailable">{t('frame.no.' + (frameSupport(channel.url) as { reason: string }).reason)}</p>}
          </div>
          </div>
        )}
        {channel && !sharing && (
          <div ref={cardRef} id="nowPlayingCard" aria-hidden className="pointer-events-none absolute top-4 left-4 z-20 flex max-w-[70%] items-center gap-3 rounded-lg border border-white/10 bg-black/70 px-3 py-2 text-white shadow-xl backdrop-blur-sm" style={{ visibility: 'hidden', opacity: 0 }}>
            {channel.logo && <img data-anim src={channel.logo} alt="" className="size-9 shrink-0 rounded bg-white/10 object-contain" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
            <div className="min-w-0">
              <div data-anim className="text-[10px] font-semibold tracking-widest text-red-400 uppercase">● {t('player.nowPlaying')}</div>
              <div data-anim className="truncate text-base font-semibold">{channel.sortName}</div>
              <div data-anim className="truncate text-xs text-white/70">{[channel.group, channel.countryName || channel.country, channel.quality].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        )}
        {framed && channel && (
          <div className="absolute inset-0 z-20 flex flex-col bg-black" id="playerFramed">
            <div className="flex items-center gap-2 bg-black/80 px-3 py-1.5 text-[11px] text-white/80">
              <AppWindow className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t('frame.on')}</span>
              <Button id="btnFrameClose" size="xs" variant="secondary" onClick={() => setFramed(false)}>{t('frame.close')}</Button>
            </div>
            {/* sandboxed: the channel's page may run its player, but not navigate this page away or start downloads */}
            <iframe
              id="playerFrame" title={channel.sortName} src={channel.url} className="min-h-0 w-full flex-1 border-0 bg-black"
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
            />
          </div>
        )}
        <TimeshiftBar videoRef={videoRef} hlsRef={hlsRef} enabled={status === 'playing' && !sharing && !shown && channel?.kind !== 'radio'} />
        {fs.full && !framed && (
          <FullscreenControls
            visible={fs.controls} canStep={canStep && !sharing} onStep={(d) => { fs.wake(); onStep?.(d); }} muted={muted} onMute={() => setMuted((m) => !m)}
            globe={!!globe} globeOpen={shown} onGlobe={() => onGlobe?.(!shown)} onExit={fs.exit}
          />
        )}
        {sharing && <Badge className="absolute top-3 left-3 z-20 bg-blue-600 text-white">{t('share.on')}</Badge>}
        {recordingMs !== null && (
          <Badge className={cn('absolute z-20 gap-1.5 bg-red-600 text-white', fs.full ? 'top-16 right-3' : 'top-3 right-3')} id="recBadge">
            <Circle className="size-2 animate-pulse fill-current" /> {t('rec.on', { time: formatTime(recordingMs / 1000, { ms: false }) })}
          </Badge>
        )}
      </div>

      <div className="bg-card flex flex-wrap items-center gap-2 border-t px-3 py-2 max-[900px]:gap-1 max-[900px]:px-2">
        <div className="mr-auto flex min-w-0 items-center gap-2">
          {channel?.logo && !sharing && <img src={channel.logo} alt="" className="size-6 shrink-0 object-contain" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />}
          <span className="truncate text-sm font-medium" id="playerTitle">{label}</span>
          {channel?.quality && !sharing && <Badge variant="secondary" className="shrink-0 text-[10px]">{channel.quality}</Badge>}
        </div>

        {globe && <Button id="btnGlobe" variant={shown ? 'secondary' : 'ghost'} size="sm" aria-pressed={shown} title={t(shown ? 'globe.hide' : 'globe.show')} onClick={() => onGlobe?.(!shown)}><Globe2 /> <span className="max-[900px]:hidden">{t('globe.button')}</span></Button>}
        <Button id="btnMute" variant="ghost" size="icon-sm" title={t('player.mute')} onClick={() => setMuted((m) => !m)}>{muted ? <VolumeX /> : <Volume2 />}</Button>
        <Slider id="playerVolume" className="w-24 max-[900px]:hidden" min={0} max={1} step={0.01} value={[volume]} onValueChange={(v) => { setVolume(v[0]); setMuted(v[0] === 0); }} aria-label={t('player.volume')} />
        <Button id="btnPip" variant="ghost" size="icon-sm" title={t('player.pip')} onClick={() => { const v = videoRef.current!; if (document.pictureInPictureElement) void document.exitPictureInPicture(); else void v.requestPictureInPicture?.().catch(() => {}); }}><PictureInPicture2 /></Button>
        <Button id="btnFull" variant="ghost" size="icon-sm" title={t('player.fullscreen')} onClick={() => void fs.enter(!shown && channel?.kind !== 'radio')}><Maximize2 /></Button>
        {channel && (
          <Button id="btnCopyUrl" variant="ghost" size="icon-sm" title={t('player.copy')} onClick={() => { void navigator.clipboard?.writeText(channel.url).then(() => toast.success(t('player.copied')), () => {}); }}><Copy /></Button>
        )}
        <Button id="btnShare" size="sm" variant={sharing ? 'default' : 'outline'} onClick={() => (sharing ? stopSharing() : void startSharing())}>
          <MonitorUp /> <span className="max-[520px]:sr-only">{sharing ? t('share.stop') : t('share.start')}</span>
        </Button>
        <Button id="btnRecord" size="sm" variant={recordingMs !== null ? 'destructive' : 'outline'} onClick={() => (recordingMs !== null ? void endRecording() : beginRecording())}>
          {recordingMs !== null ? <Square /> : <Circle />} {recordingMs !== null ? t('rec.stop') : t('rec.start')}
        </Button>
        {saved.length > 0 && <Button id="btnRecordings" size="sm" variant="ghost" title={t('recs.title')} aria-label={t('recs.title')} onClick={() => setListOpen(true)}><Library /> <span className="tabular-nums">{saved.length}</span></Button>}
      </div>

      {listOpen && <RecordingsDialog list={saved} onClose={() => setListOpen(false)} onSendToEditor={onSendToEditor && ((f) => void onSendToEditor(f))} />}
      {converting !== null && (
        <div className="flex items-center gap-2 border-t bg-sky-950/40 px-3 py-2 text-sm" id="recConverting">
          <span className="size-3 animate-spin rounded-full border-2 border-sky-300 border-t-transparent" />
          {t('rec.converting', { pct: converting > 0 ? Math.round(converting * 100) + '%' : '' })}
        </div>
      )}
      {result && (
        <div className="flex flex-wrap items-center gap-2 border-t bg-emerald-950/40 px-3 py-2 text-sm" id="recResult">
          <span className="mr-auto truncate">
            {result.fileName} · {formatBytes(result.blob.size)} · {formatTime(result.durationMs / 1000, { ms: false })}
            {result.lossless && <span className="text-emerald-300"> · {t('rec.original')}</span>}
          </span>
          <Button size="xs" asChild><a id="recDownload" href={result.url} download={result.fileName}>{isMp4(result) ? t('rec.downloadMp4') : t('rec.download')}</a></Button>
          {result.original && (
            <Button size="xs" variant="outline" asChild>
              <a id="recDownloadOriginal" href={result.original.url} download={result.original.fileName}>{t('rec.downloadOriginal', { ext: result.original.fileName.split('.').pop() ?? '' })}</a>
            </Button>
          )}
          {onSendToEditor && (
            <Button id="btnRecToEditor" size="xs" variant="secondary" onClick={() => void onSendToEditor(new File([result.blob], result.fileName, { type: result.blob.type }))}>
              {t('rec.toEditor')}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => { URL.revokeObjectURL(result.url); if (result.original) URL.revokeObjectURL(result.original.url); setResult(null); }}>{t('rec.dismiss')}</Button>
        </div>
      )}
      <span hidden id="playerStatus" data-status={status} data-sharing={sharing} data-recording={recordingMs !== null} className={cn()} />
    </section>
  );
}
