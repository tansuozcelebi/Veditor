import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

interface Lockable { lock?: (o: string) => Promise<void>; unlock?: () => void }
const orientation = () => (typeof screen !== 'undefined' ? (screen.orientation as unknown as Lockable | undefined) : undefined);

/**
 * Full screen for an element. The iPhone gives it to nothing but a bare <video>, whose player would
 * hide our own buttons, and any browser may refuse; the element then covers the page instead
 * (`covering`), which its owner does with a class. Also keeps track of whether the controls are showing.
 */
export function useFullscreen(ref: RefObject<HTMLElement | null>, { hold }: { /** Keeps the controls up. */ hold: boolean }) {
  const [native, setNative] = useState(false);
  const [covering, setCovering] = useState(false);
  const [controls, setControls] = useState(true);
  const full = native || covering;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const wake = useCallback(() => {
    setControls(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setControls(false), 3500);
  }, []);
  useEffect(() => { if (full) wake(); return () => clearTimeout(timer.current); }, [full, wake]);

  useEffect(() => {
    const onChange = () => setNative(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [ref]);

  const enter = useCallback(async (landscape: boolean) => {
    const el = ref.current;
    if (!el || document.fullscreenElement === el) return;
    try {
      if (!el.requestFullscreen) throw new Error('unsupported');
      await el.requestFullscreen({ navigationUI: 'hide' });
    } catch { setCovering(true); return; }
    // a phone held upright turns the picture on its side, where it fills the screen
    if (landscape) await orientation()?.lock?.('landscape').catch(() => { /* a computer, or not allowed */ });
  }, [ref]);
  const exit = useCallback(() => {
    setCovering(false);
    try { orientation()?.unlock?.(); } catch { /* was not locked */ }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    if (!covering) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCovering(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [covering]);

  return { full, covering, enter, exit, wake, controls: controls || hold };
}
