// ===================== Motion for the live-TV page (GSAP) =====================
// Small, quick animations that say what just happened: the list re-sorted, a channel was switched
// to, a favourite was set. Everything here is skipped for viewers who ask for reduced motion, and
// every tween clears what it set, so the layout is exactly as it was once it ends.
import gsap from 'gsap';

export { gsap };

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The page comes in: the channel panel from the side, the player from below. */
export function introPage(root: HTMLElement) {
  if (reducedMotion()) return () => {};
  const ctx = gsap.context(() => {
    gsap.from('#channelPanel', { x: -28, opacity: 0, duration: 0.5, ease: 'power3.out', clearProps: 'transform,opacity' });
    // opacity only: the player's place on the page is measured (and relied on) from the first frame
    gsap.from('#playerColumn', { opacity: 0, duration: 0.55, delay: 0.08, ease: 'power2.out', clearProps: 'opacity' });
  }, root);
  return () => ctx.revert();
}

/** The rows on screen cascade in after a new filter or sort order. */
export function cascadeRows(box: HTMLElement, cards = false) {
  if (reducedMotion()) return;
  const rows = [...box.querySelectorAll<HTMLElement>('.channel-row')].slice(0, 24);
  if (!rows.length) return;
  gsap.killTweensOf(rows);
  if (cards) { gsap.from(rows, { y: 22, scale: 0.86, opacity: 0, duration: 0.42, ease: 'back.out(1.5)', stagger: 0.02, clearProps: 'transform,opacity' }); return; }
  gsap.from(rows, { x: -14, opacity: 0, duration: 0.32, ease: 'power2.out', stagger: 0.022, clearProps: 'transform,opacity' });
}

/** The marker on the playing row grows in. */
export function markSelected(marker: Element | null) {
  if (!marker || reducedMotion()) return;
  gsap.fromTo(marker, { scaleY: 0 }, { scaleY: 1, duration: 0.35, ease: 'back.out(2.5)', clearProps: 'transform' });
}

/** A star that was just set (or cleared) pops. */
export function popStar(star: Element | null, on: boolean) {
  if (!star || reducedMotion()) return;
  gsap.fromTo(star,
    { scale: on ? 1.7 : 0.6, rotate: on ? -40 : 20 },
    { scale: 1, rotate: 0, duration: on ? 0.5 : 0.3, ease: on ? 'back.out(3)' : 'power2.out', clearProps: 'transform' });
}

/** The filter drawer's controls drop in one after another. */
export function revealFilters(panel: HTMLElement | null) {
  if (!panel || reducedMotion()) return;
  const items = panel.querySelectorAll(':scope > .grid > *, :scope > :not(.grid)');
  gsap.from(items, { y: -8, opacity: 0, duration: 0.25, ease: 'power2.out', stagger: 0.035, clearProps: 'transform,opacity' });
}

/**
 * Switching channel: the picture slides in from the side it came from, and a "now playing" card
 * shows the channel for a moment. `direction` is -1 for previous, +1 for next, 0 for a pick from the list.
 */
export function switchChannel(video: HTMLElement | null, card: HTMLElement | null, direction: number) {
  if (reducedMotion()) {
    if (card) gsap.set(card, { autoAlpha: 0 });
    return () => {};
  }
  const tl = gsap.timeline();
  if (video) tl.fromTo(video, { xPercent: direction * 8, opacity: 0.15, scale: direction ? 1 : 0.97 }, { xPercent: 0, opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' }, 0);
  if (card) {
    tl.fromTo(card, { autoAlpha: 0, x: -30 }, { autoAlpha: 1, x: 0, duration: 0.4, ease: 'power3.out' }, 0.1)
      .fromTo(card.querySelectorAll('[data-anim]'), { y: 8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, stagger: 0.06, ease: 'power2.out' }, 0.2)
      .to(card, { autoAlpha: 0, x: -16, duration: 0.4, ease: 'power2.in' }, '+=2.4');
  }
  return () => tl.kill();
}

/** A little press feedback for a button. */
export function nudge(el: Element | null, direction: number) {
  if (!el || reducedMotion()) return;
  gsap.fromTo(el, { x: direction * 4 }, { x: 0, duration: 0.35, ease: 'elastic.out(1, 0.4)', clearProps: 'transform' });
}

/** "Connecting": the letters ride a wave, rings spread from the logo, until the returned function is called. */
export function connecting(root: HTMLElement | null) {
  if (!root || reducedMotion()) return () => {};
  const ctx = gsap.context(() => {
    gsap.from(root, { autoAlpha: 0, y: 14, scale: 0.94, duration: 0.35, ease: 'back.out(1.8)' });
    gsap.to('[data-letter]', { y: -5, color: '#7dd3fc', duration: 0.38, ease: 'sine.inOut', stagger: { each: 0.06, repeat: -1, yoyo: true, repeatDelay: 0.25 } });
    gsap.fromTo('[data-ring]', { scale: 0.55, opacity: 0.8 }, { scale: 1.9, opacity: 0, duration: 1.8, ease: 'power1.out', stagger: { each: 0.6, repeat: -1 } });
    gsap.to('[data-beam]', { rotate: 360, transformOrigin: '50% 50%', duration: 1.6, ease: 'none', repeat: -1 });
  }, root);
  return () => ctx.revert();
}

/** The globe comes in over the player, or gives way to the picture. */
export function toggleLayer(layer: HTMLElement | null, open: boolean) {
  if (!layer) return;
  gsap.killTweensOf(layer);
  layer.style.pointerEvents = open ? '' : 'none';
  if (reducedMotion()) { gsap.set(layer, { display: open ? 'block' : 'none', autoAlpha: 1 }); return; }
  if (open) { gsap.set(layer, { display: 'block' }); gsap.to(layer, { autoAlpha: 1, scale: 1, duration: 0.5, ease: 'power2.out' }); }
  else gsap.to(layer, { autoAlpha: 0, scale: 1.12, duration: 0.55, ease: 'power2.in', onComplete: () => { gsap.set(layer, { display: 'none', scale: 1 }); } });
}

/** Bars for a radio station. Decoration: a page may not listen in on a stream from another host. */
export function equalizer(root: HTMLElement | null, on: boolean) {
  if (!root || !on || reducedMotion()) return () => {};
  const ctx = gsap.context(() => {
    for (const bar of root.querySelectorAll('[data-bar]')) {
      const next = () => { gsap.to(bar, { scaleY: gsap.utils.random(0.12, 1), duration: gsap.utils.random(0.14, 0.4), ease: 'sine.inOut', onComplete: next }); };
      next();
    }
  }, root);
  return () => { gsap.killTweensOf(root.querySelectorAll('[data-bar]')); ctx.revert(); };
}

/** Something small arriving: a chip, a tool row. */
export function dropIn(el: Element | null) {
  if (!el || reducedMotion()) return;
  gsap.from(el, { y: -12, autoAlpha: 0, duration: 0.4, ease: 'back.out(1.8)', clearProps: 'all' });
}

/** An accordion section opening: its content is uncovered from the top down. */
export function unfold(el: HTMLElement | null) {
  if (!el || reducedMotion()) return;
  gsap.killTweensOf(el);
  gsap.fromTo(el, { clipPath: 'inset(0 0 100% 0)', opacity: 0.3 }, { clipPath: 'inset(0 0 0% 0)', opacity: 1, duration: 0.38, ease: 'power3.out', clearProps: 'clipPath,opacity' });
}
