// ===================== Timeline: tracks, clips, drag / trim / snap, ruler, playhead =====================
import { clamp, formatDurationShort, type Store } from './state';
import { PEAKS_PER_SECOND } from './media';
import { t } from './i18n';
import { afterCut, localAt, sourceAt } from './speed';
import type { Player } from './player';
import type { Clip, Marker, MediaItem, Track } from './types';

export interface TimelineElements {
  body: HTMLElement; rulerWrap: HTMLElement; ruler: HTMLCanvasElement; headers: HTMLElement;
  lanes: HTMLElement; lanesInner: HTMLElement; playhead: HTMLElement;
}
export interface TimelineHooks {
  onDropMedia?: (mediaId: string, trackId: string, time: number) => void;
  onDropFiles?: (files: File[], trackId: string, time: number) => void;
  onMessage?: (msg: string) => void;
  onZoom?: (sliderValue: number) => void;
  onClipLiveChange?: (clip: Clip) => void;
  /** The marker between two touching clips was clicked: `clipId` is the one that follows. */
  onJunction?: (clipId: string) => void;
}
interface DragState { mode: 'move' | 'trimL' | 'trimR'; clipId: string; startX: number; startY: number; moved: boolean; orig: Clip; snapshot: string; maxDur: number }

const MIN_CLIP = 0.05;
const SNAP_PX = 8;
const HEADER_W = 190;
const LANE_H: Record<'video' | 'audio', number> = { video: 68, audio: 56 };
const PPS_MIN = 2, PPS_MAX = 400;

export class Timeline {
  store: Store; player: Player; els: TimelineElements; hooks: TimelineHooks;
  pps = 40;
  snap = true;
  clipEls = new Map<string, HTMLElement>();
  headerEls = new Map<string, HTMLElement>();
  laneEls = new Map<string, HTMLElement>();
  private _dragMediaKind: string | null = null;
  private _snapLine: HTMLElement | null = null;
  private _ro: ResizeObserver;
  private _unsub: (() => void)[] = [];
  constructor(store: Store, player: Player, els: TimelineElements, hooks: TimelineHooks = {}) {
    this.store = store; this.player = player; this.els = els; this.hooks = hooks;
    this._bind();
    this._unsub.push(
      store.on('change', () => this.render()),
      store.on('selection', () => { this._applySelection(); this._drawRuler(); }),
      store.on('marks', () => { this._drawRuler(); this._drawRange(); }),
      store.on('media', () => this._refreshClipContents()),
      player.on('time', (tm: number) => this._positionPlayhead(tm, true)),
    );
    this._ro = new ResizeObserver(() => this.render());
    this._ro.observe(els.body);
    this.render();
  }
  destroy() {
    this._unsub.forEach((u) => u());
    this._ro.disconnect();
    for (const el of this.clipEls.values()) el.remove();
    for (const el of this.headerEls.values()) el.remove();
    for (const el of this.laneEls.values()) el.remove();
    this.clipEls.clear(); this.headerEls.clear(); this.laneEls.clear();
  }

  // ---------- geometry ----------
  timeToX(tm: number) { return tm * this.pps; }
  xToTime(x: number) { return Math.max(0, x / this.pps); }
  contentWidth() {
    const dur = this.store.projectDuration();
    return Math.max(this.els.body.clientWidth - this.headerW(), this.timeToX(dur) + 600);
  }
  /** Timeline time from a client X coordinate. */
  timeFromClientX(cx: number) {
    const r = this.els.lanes.getBoundingClientRect();
    return this.xToTime(cx - r.left);
  }
  trackFromClientY(cy: number): Track | null {
    for (const [id, lane] of this.laneEls) {
      const r = lane.getBoundingClientRect();
      if (cy >= r.top && cy < r.bottom) return this.store.getTrack(id);
    }
    return null;
  }
  setZoomSlider(v: number) { // 0..100 → log scale
    this.pps = PPS_MIN * Math.pow(PPS_MAX / PPS_MIN, clamp(v, 0, 100) / 100);
    this.render();
  }
  zoomSliderValue() { return 100 * Math.log(this.pps / PPS_MIN) / Math.log(PPS_MAX / PPS_MIN); }
  zoomBy(f: number, anchorTime?: number | null) {
    const old = this.pps;
    this.pps = clamp(this.pps * f, PPS_MIN, PPS_MAX);
    if (anchorTime != null) {
      const body = this.els.body;
      body.scrollLeft += this.timeToX(anchorTime) - anchorTime * old;
    }
    this.render();
    this.hooks.onZoom && this.hooks.onZoom(this.zoomSliderValue());
  }
  /** Zoom and scroll as they were left. */
  setView(pps: number, scrollLeft: number) {
    this.pps = clamp(pps, PPS_MIN, PPS_MAX);
    this.render();
    this.els.body.scrollLeft = scrollLeft;
    this.hooks.onZoom?.(this.zoomSliderValue());
  }
  zoomFit() {
    const dur = this.store.projectDuration() || 10;
    this.pps = clamp((this.els.body.clientWidth - this.headerW() - 60) / dur, PPS_MIN, PPS_MAX);
    this.els.body.scrollLeft = 0;
    this.render();
    this.hooks.onZoom && this.hooks.onZoom(this.zoomSliderValue());
  }

  // ---------- rendering ----------
  render() {
    const { store, els } = this;
    const width = this.contentWidth();
    els.lanesInner.style.width = width + 'px';
    els.rulerWrap.style.width = width + 'px';
    // tracks
    const seenT = new Set();
    store.project.tracks.forEach((tr, i) => {
      seenT.add(tr.id);
      let h = this.headerEls.get(tr.id), lane = this.laneEls.get(tr.id);
      if (!h) { h = this._makeHeader(tr); this.headerEls.set(tr.id, h); }
      if (!lane) { lane = this._makeLane(tr); this.laneEls.set(tr.id, lane); }
      this._updateHeader(h, tr);
      lane.className = `lane ${tr.kind}${tr.locked ? ' locked' : ''}`;
      if (els.headers.children[i] !== h) els.headers.insertBefore(h, els.headers.children[i] || null);
      if (els.lanesInner.children[i] !== lane) els.lanesInner.insertBefore(lane, els.lanesInner.children[i] || null);
    });
    for (const [id, h] of this.headerEls) if (!seenT.has(id)) { h.remove(); this.headerEls.delete(id); }
    for (const [id, l] of this.laneEls) if (!seenT.has(id)) { l.remove(); this.laneEls.delete(id); }
    // clips
    const seenC = new Set();
    for (const c of store.project.clips) {
      seenC.add(c.id);
      const lane = c.trackId ? this.laneEls.get(c.trackId) : undefined; if (!lane) continue;
      let el = this.clipEls.get(c.id);
      if (!el) { el = this._makeClipEl(c); this.clipEls.set(c.id, el); }
      if (el.parentElement !== lane) lane.appendChild(el);
      this._updateClipEl(el, c);
    }
    for (const [id, el] of this.clipEls) if (!seenC.has(id)) { el.remove(); this.clipEls.delete(id); }
    this._applySelection();
    this._drawRuler();
    this._drawRange();
    this._positionPlayhead(this.player.currentTime, false);
  }

  _makeHeader(tr: Track) {
    const h = document.createElement('div');
    h.innerHTML = `<div class="th-name"><span></span></div><div class="th-btns">
      <button data-act="muted" class="mute" title="Mute">M</button>
      <button data-act="solo" class="solo" title="Solo">S</button>
      <button data-act="locked" title="Lock">🔒</button>
      <button data-act="hidden" title="Hide" ${tr.kind === 'audio' ? 'hidden' : ''}>👁</button></div>`;
    h.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b) { const act = b.dataset.act as 'muted' | 'solo' | 'locked' | 'hidden'; this.store.updateTrack(tr.id, { [act]: !this.store.getTrack(tr.id)![act] }); return; }
      this.store.selectTrack(tr.id);
    });
    h.querySelector('.th-name')!.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const span = h.querySelector('.th-name span')!;
      const input = document.createElement('input'); input.value = this.store.getTrack(tr.id)!.name;
      span.replaceWith(input); input.focus(); input.select();
      const done = () => { const v = input.value.trim(); if (v) this.store.updateTrack(tr.id, { name: v }); this.render(); };
      input.addEventListener('blur', done);
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') input.blur(); if (ev.key === 'Escape') { input.value = this.store.getTrack(tr.id)!.name; input.blur(); } ev.stopPropagation(); });
    });
    return h;
  }
  _updateHeader(h: HTMLElement, tr: Track) {
    h.className = `track-header ${tr.kind}${this.store.selection.trackId === tr.id ? ' selected' : ''}`;
    const span = h.querySelector('.th-name span'); if (span) span.textContent = tr.name;
    for (const b of h.querySelectorAll('button')) b.classList.toggle('on', !!tr[b.dataset.act as keyof Track]);
  }
  _makeLane(tr: Track) {
    const lane = document.createElement('div');
    lane.dataset.trackId = tr.id;
    lane.addEventListener('pointerdown', (e) => {
      if (e.target !== lane || e.button !== 0) return;
      this.store.clearSelection();
      this._scrubStart(e);
    });
    lane.addEventListener('dragover', (e) => {
      const kind = this._dragKind(e);
      if (!kind) return;
      e.preventDefault();
      const track = this.store.getTrack(tr.id)!;
      const ok = kind === 'files' || (this.store.canPlaceKind(kind as any, track.kind) && !track.locked);
      lane.classList.toggle('drop-ok', ok); lane.classList.toggle('drop-bad', !ok);
      e.dataTransfer!.dropEffect = ok ? 'copy' : 'none';
    });
    lane.addEventListener('dragleave', () => lane.classList.remove('drop-ok', 'drop-bad'));
    lane.addEventListener('drop', (e) => {
      lane.classList.remove('drop-ok', 'drop-bad');
      const time = this.timeFromClientX(e.clientX);
      const mediaId = e.dataTransfer!.getData('application/x-veditor-media');
      if (mediaId) { e.preventDefault(); this.hooks.onDropMedia && this.hooks.onDropMedia(mediaId, tr.id, this.snap ? this._snapTime(time, []) : time); return; }
      if (e.dataTransfer!.files && e.dataTransfer!.files.length) { e.preventDefault(); this.hooks.onDropFiles && this.hooks.onDropFiles([...e.dataTransfer!.files], tr.id, time); }
    });
    return lane;
  }
  _dragKind(e: DragEvent): string | null {
    const types = [...(e.dataTransfer?.types || [])];
    if (types.includes('application/x-veditor-media')) return this._dragMediaKind || 'video';
    if (types.includes('Files')) return 'files';
    return null;
  }
  setDraggingMediaKind(kind: string) { this._dragMediaKind = kind; }
  /** Width of the track-header column: narrower on a phone (set in CSS), so read it rather than assume it. */
  headerW() { return this.els.headers.offsetWidth || HEADER_W; }

  _makeClipEl(c: Clip) {
    const el = document.createElement('div');
    el.dataset.clipId = c.id;
    el.innerHTML = `<div class="thumbs"></div><canvas class="wave"></canvas><div class="fade in"></div><div class="fade out"></div><div class="trans in" title="">⟋</div><div class="trans out" title="">⟍</div><div class="clip-label"></div><div class="clip-kfs"></div><div class="handle l"></div><div class="handle r"></div><button type="button" class="junction" hidden></button>`;
    el.addEventListener('pointerdown', (e) => this._clipPointerDown(e, c.id));
    const junction = el.querySelector('.junction') as HTMLButtonElement;
    junction.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    junction.addEventListener('click', (e) => { e.stopPropagation(); this.store.selectClips([c.id]); this.hooks.onJunction?.(c.id); });
    // the context menu is handled by the host UI (React ContextMenu on the timeline body)
    return el;
  }
  _updateClipEl(el: HTMLElement, c: Clip) {
    const m = c.mediaId ? this.store.media.get(c.mediaId) ?? null : null;
    const track = this.store.getTrack(c.trackId);
    const isText = c.kind === 'text';
    const kind = c.kind !== 'media' ? c.kind : (m ? m.kind : 'video');
    const visualKind = track && track.kind === 'audio' ? 'audio' : kind;
    el.className = `clip ${visualKind}${c.muted ? ' muted' : ''}`;
    el.style.left = this.timeToX(c.start) + 'px';
    el.style.width = Math.max(2, this.timeToX(c.duration)) + 'px';
    el.querySelector('.clip-label')!.textContent = isText ? 'T  ' + (c.text || '').split('\n')[0] : c.kind === 'magnifier' ? '🔍  ' + (c.name || t('mag.name')) : (c.speed !== 1 || c.speedCurve !== 'none' ? `${Math.round(c.speed * 100) / 100}×${c.speedCurve !== 'none' ? '∿' : ''}  ` : '') + (c.reversedFrom ? '⏪ ' : '') + (c.name || (m ? m.name : '?'));
    // keyframes show as small diamonds along the clip
    const kfs = el.querySelector('.clip-kfs') as HTMLElement;
    const kfKey = c.keyframes.map((k) => k.t.toFixed(3)).join(',') + '|' + c.duration + '|' + this.pps;
    if (kfs.dataset.key !== kfKey) {
      kfs.dataset.key = kfKey;
      kfs.innerHTML = '';
      for (const k of c.keyframes) {
        if (k.t < -1e-3 || k.t > c.duration + 1e-3) continue;
        const d = document.createElement('i');
        d.className = 'kf';
        d.style.left = this.timeToX(k.t) + 'px';
        kfs.appendChild(d);
      }
    }
    (el.querySelector('.fade.in') as HTMLElement).style.width = this.timeToX(c.fadeIn) + 'px';
    (el.querySelector('.fade.out') as HTMLElement).style.width = this.timeToX(c.fadeOut) + 'px';
    const tIn = el.querySelector('.trans.in') as HTMLElement, tOut = el.querySelector('.trans.out') as HTMLElement;
    const showT = track && track.kind === 'video';
    tIn.hidden = !(showT && c.transIn && c.transIn.type !== 'none');
    tOut.hidden = !(showT && c.transOut && c.transOut.type !== 'none');
    if (!tIn.hidden) { tIn.style.width = Math.max(10, this.timeToX(c.transIn.duration)) + 'px'; tIn.title = t('trans.' + c.transIn.type) + ' · ' + c.transIn.duration + ' s'; }
    // a cut between two touching clips gets a marker that opens its transition
    const junction = el.querySelector('.junction') as HTMLButtonElement;
    const prev = showT ? this.store.adjacentPrev(c) : null;
    junction.hidden = !prev;
    if (prev) {
      const has = c.transIn && c.transIn.type !== 'none';
      junction.classList.toggle('set', !!has);
      junction.textContent = has ? '⧓' : '+';
      junction.title = has ? t('trans.junction', { name: t('trans.' + c.transIn.type) }) : t('trans.junctionAdd');
    }
    if (!tOut.hidden) { tOut.style.width = Math.max(10, this.timeToX(c.transOut.duration)) + 'px'; tOut.title = t('trans.' + c.transOut.type) + ' · ' + c.transOut.duration + ' s'; }
    this._renderClipContent(el, c, m, track);
  }
  _renderClipContent(el: HTMLElement, c: Clip, m: MediaItem | null, track: Track | null) {
    if (!track) return;
    if (!m) { (el.querySelector('.thumbs') as HTMLElement).hidden = true; (el.querySelector('.wave') as HTMLElement).hidden = true; return; }
    const w = Math.max(2, this.timeToX(c.duration));
    const thumbsEl = el.querySelector('.thumbs') as HTMLElement, wave = el.querySelector('.wave') as HTMLCanvasElement;
    const showThumbs = track.kind === 'video' && (m.kind === 'video' || m.kind === 'image');
    const showWave = !!m.peaks && (track.kind === 'audio' || m.kind === 'audio');
    thumbsEl.hidden = !showThumbs; wave.hidden = !showWave;
    if (showThumbs) {
      const key = `${Math.round(w)}|${c.offset.toFixed(3)}|${c.mediaId}|${c.speed}|${c.speedCurve}|${c.curveFrom.toFixed(3)}|${m.thumbnails.length}|${m.kind}`;
      if (thumbsEl.dataset.key !== key) {
        thumbsEl.dataset.key = key;
        thumbsEl.innerHTML = '';
        const h = LANE_H.video - 10;
        const tw = Math.max(24, Math.round(h * ((m.width / m.height) || 16 / 9)));
        const count = Math.min(400, Math.ceil(w / tw));
        for (let i = 0; i < count; i++) {
          const img = document.createElement('img');
          img.style.width = tw + 'px';
          img.draggable = false;
          if (m.kind === 'image') img.src = m.url;
          else if (m.thumbnails.length) {
            const st = sourceAt(c, (i * tw) / this.pps);
            let best = m.thumbnails[0];
            for (const th of m.thumbnails) if (Math.abs(th.time - st) < Math.abs(best.time - st)) best = th;
            img.src = best.url;
          }
          thumbsEl.appendChild(img);
        }
      }
    }
    if (showWave) {
      const key = `${Math.round(w)}|${c.offset.toFixed(3)}|${c.mediaId}|${c.speed}|${c.speedCurve}|${c.curveFrom.toFixed(3)}|${c.duration.toFixed(3)}`;
      if (wave.dataset.key !== key) { wave.dataset.key = key; this._drawWave(wave, c, m, w, LANE_H[track.kind] - 10); }
    }
  }
  _drawWave(canvas: HTMLCanvasElement, c: Clip, m: MediaItem, w: number, h: number) {
    const cw = Math.min(4000, Math.ceil(w));
    canvas.width = cw; canvas.height = h;
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, cw, h);
    const peaks = m.peaks; if (!peaks) return;
    // through the clip's speed: a slowed stretch spreads its waveform out, a fast one packs it
    const at = (x: number) => sourceAt(c, (x / cw) * c.duration) * PEAKS_PER_SECOND;
    g.fillStyle = 'rgba(255,255,255,.75)';
    const mid = h / 2;
    for (let x = 0; x < cw; x++) {
      const a = Math.floor(at(x)), b = Math.max(a + 1, Math.floor(at(x + 1)));
      let p = 0;
      for (let i = a; i < b && i < peaks.length; i++) if (peaks[i] > p) p = peaks[i];
      const bh = Math.max(1, p * (h - 4));
      g.fillRect(x, mid - bh / 2, 1, bh);
    }
  }
  _refreshClipContents() {
    for (const [id, el] of this.clipEls) { const c = this.store.getClip(id); if (c) this._updateClipEl(el, c); }
  }
  _applySelection() {
    for (const [id, el] of this.clipEls) el.classList.toggle('selected', this.store.selection.clipIds.has(id));
    for (const [id, h] of this.headerEls) h.classList.toggle('selected', this.store.selection.trackId === id);
  }

  _drawRuler() {
    const canvas = this.els.ruler, width = this.contentWidth(), h = 28;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr; canvas.height = h * dpr; canvas.style.width = width + 'px';
    const g = canvas.getContext('2d')!; g.scale(dpr, dpr);
    g.clearRect(0, 0, width, h);
    const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
    const step = steps.find((s) => s * this.pps >= 70) || 3600;
    const subdiv = step >= 60 ? 6 : step >= 1 ? 5 : 2;
    const sub = step / subdiv;
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.fillStyle = '#9a9aa1'; g.font = '11px sans-serif'; g.textBaseline = 'top';
    const total = width / this.pps;
    g.beginPath();
    for (let i = 0; i * sub <= total; i++) {
      const tm = Math.round(i * sub * 1000) / 1000; // integer stepping avoids floating-point drift
      const x = Math.round(this.timeToX(tm)) + 0.5;
      const major = i % subdiv === 0;
      g.moveTo(x, major ? h - 12 : h - 5); g.lineTo(x, h);
      if (major) g.fillText(step < 1 ? tm.toFixed(1) + 's' : formatDurationShort(tm), x + 3, 4);
    }
    g.stroke();
    // project end marker
    const end = this.store.projectDuration();
    if (end > 0) { const x = Math.round(this.timeToX(end)) + 0.5; g.strokeStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    // the In–Out range: a band along the ruler with brackets at its ends
    const pm = this.store.programMarks;
    if (pm.in != null || pm.out != null) {
      const xa = pm.in != null ? this.timeToX(pm.in) : 0, xb = pm.out != null ? this.timeToX(pm.out) : this.timeToX(Math.max(pm.in ?? 0, end));
      g.fillStyle = 'rgba(56,189,248,.28)'; g.fillRect(xa, 0, Math.max(1, xb - xa), h);
      g.strokeStyle = '#38bdf8'; g.lineWidth = 2;
      if (pm.in != null) { g.beginPath(); g.moveTo(xa + 4, 1); g.lineTo(xa + 1, 1); g.lineTo(xa + 1, h - 1); g.lineTo(xa + 4, h - 1); g.stroke(); }
      if (pm.out != null) { g.beginPath(); g.moveTo(xb - 4, 1); g.lineTo(xb - 1, 1); g.lineTo(xb - 1, h - 1); g.lineTo(xb - 4, h - 1); g.stroke(); }
      g.lineWidth = 1;
    }
    // markers: a coloured flag, a bar for a ranged one, the name beside it when there is room
    const sel = this.store.selection.markerId;
    const ms = this.store.sortedMarkers();
    ms.forEach((m, i) => {
      const x = Math.round(this.timeToX(m.time)) + 0.5;
      if (m.duration > 0) { g.fillStyle = m.color + '55'; g.fillRect(x, h - 9, Math.max(2, this.timeToX(m.duration)), 7); }
      g.fillStyle = m.color;
      g.beginPath(); g.moveTo(x - 5, h - 14); g.lineTo(x + 5, h - 14); g.lineTo(x + 5, h - 7); g.lineTo(x, h - 2); g.lineTo(x - 5, h - 7); g.closePath(); g.fill();
      if (m.id === sel) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); g.lineWidth = 1; }
      const next = ms[i + 1];
      const room = (next ? this.timeToX(next.time) : width) - x - 10;
      if (m.name && room > 30) {
        g.font = '10px sans-serif';
        let label = m.name;
        while (label.length > 1 && g.measureText(label).width > room) label = label.slice(0, -1);
        // on a dark plate, so the name reads over the ruler's own numbers
        const tw = g.measureText(label).width;
        g.fillStyle = 'rgba(20,20,24,.92)'; g.fillRect(x + 6, h - 16, tw + 4, 12);
        g.fillStyle = 'rgba(255,255,255,.9)'; g.fillText(label, x + 8, h - 15);
      }
    });
  }
  /** The timeline's In–Out range, shaded over the tracks. */
  _drawRange() {
    const { in: a, out: b } = this.store.programMarks;
    let el = this.els.lanesInner.querySelector(':scope > .tl-range') as HTMLElement | null;
    if (a == null && b == null) { if (el) el.hidden = true; return; }
    if (!el) { el = document.createElement('div'); el.className = 'tl-range'; el.id = 'tlRange'; this.els.lanesInner.appendChild(el); }
    el.hidden = false;
    const from = a ?? 0, to = b ?? Math.max(from, this.store.projectDuration());
    el.style.left = this.timeToX(from) + 'px';
    el.style.width = Math.max(2, this.timeToX(to - from)) + 'px';
    el.classList.toggle('open-start', a == null);
    el.classList.toggle('open-end', b == null);
  }
  /** The marker drawn under a ruler x position (content pixels), if any. */
  markerAtX(x: number) {
    let best: Marker | null = null, bd = 7;
    for (const m of this.store.project.markers) { const d = Math.abs(this.timeToX(m.time) - x); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  _positionPlayhead(tm: number, autoScroll: boolean) {
    const { body, playhead } = this.els;
    const hw = this.headerW();
    const x = hw + this.timeToX(tm);
    playhead.style.left = x + 'px';
    playhead.style.height = Math.max(body.scrollHeight, body.clientHeight) + 'px';
    // scrolled under the sticky track headers, the grip must not swallow clicks meant for them
    playhead.classList.toggle('under-header', x < body.scrollLeft + hw);
    if (autoScroll && this.player.playing) {
      const visL = body.scrollLeft + hw, visR = body.scrollLeft + body.clientWidth;
      if (x > visR - 20 || x < visL) body.scrollLeft = Math.max(0, x - hw - 40);
    }
  }

  // ---------- interactions ----------
  _bind() {
    const { rulerWrap, body } = this.els;
    rulerWrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      // a marker's flag selects the marker and puts the playhead on it
      const m = this.markerAtX(e.clientX - rulerWrap.getBoundingClientRect().left);
      if (m) { e.preventDefault(); if (this.player.playing) this.player.pause(); this.player.seek(m.time); this.store.selectMarker(m.id); return; }
      if (this.store.selection.markerId) this.store.selectMarker(null);
      this._scrubStart(e);
    });
    body.addEventListener('scroll', () => this._positionPlayhead(this.player.currentTime, false), { passive: true });
    // the playhead itself is a handle: grabbing it scrubs, and never starts a clip drag or a pan underneath
    const grip = this.els.playhead.querySelector('.tl-playhead-hit') as HTMLElement | null;
    grip?.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      this._scrubStart(e, true);
    });
    body.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const anchor = this.timeFromClientX(e.clientX);
        this.zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, anchor);
      } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && body.scrollHeight <= body.clientHeight + 1) {
        body.scrollLeft += e.deltaY; e.preventDefault();
      }
    }, { passive: false });
  }
  _scrubStart(e: PointerEvent, fromHandle = false) {
    const target = e.currentTarget as HTMLElement;
    const body = this.els.body;
    let lastX = e.clientX, edgeTimer = 0;
    // dragging past the visible edge scrolls the timeline a little at a time, instead of the view jumping
    const edgeScroll = () => {
      edgeTimer = 0;
      const r = body.getBoundingClientRect(), left = r.left + this.headerW();
      const d = lastX < left + 24 ? -1 : lastX > r.right - 24 ? 1 : 0;
      if (!d) return;
      body.scrollLeft = Math.max(0, body.scrollLeft + d * 14);
      this.player.seek(this.timeFromClientX(Math.min(Math.max(lastX, left), r.right)));
      edgeTimer = requestAnimationFrame(edgeScroll);
    };
    const move = (ev: PointerEvent) => {
      lastX = ev.clientX;
      const r = body.getBoundingClientRect(), left = r.left + this.headerW();
      this.player.seek(Math.max(0, this.timeFromClientX(Math.min(Math.max(ev.clientX, left), r.right))));
      if (!edgeTimer) edgeTimer = requestAnimationFrame(edgeScroll);
    };
    const up = () => {
      cancelAnimationFrame(edgeTimer); edgeTimer = 0;
      this.els.playhead.classList.remove('grabbed');
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up);
    };
    target.setPointerCapture(e.pointerId);
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
    if (fromHandle) this.els.playhead.classList.add('grabbed');
    if (this.player.playing) this.player.pause();
    if (!fromHandle) move(e); // grabbing the handle keeps the playhead where it is until the pointer moves
  }

  _snapPoints(excludeIds: string[]) {
    const pts = [0, this.player.currentTime, ...this.store.project.markers.map((m) => m.time)];
    for (const c of this.store.project.clips) if (!excludeIds.includes(c.id)) pts.push(c.start, c.start + c.duration);
    return pts;
  }
  _snapTime(tm: number, excludeIds: string[]) {
    if (!this.snap) return tm;
    const thr = SNAP_PX / this.pps;
    let best = tm, bd = thr;
    for (const p of this._snapPoints(excludeIds)) { const d = Math.abs(p - tm); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  _showSnapLine(tm: number | null) {
    let line = this._snapLine;
    if (tm == null) { if (line) line.hidden = true; return; }
    if (!line) { line = document.createElement('div'); line.className = 'snap-line'; this.els.lanesInner.appendChild(line); this._snapLine = line; }
    line.hidden = false; line.style.left = this.timeToX(tm) + 'px';
  }

  _clipPointerDown(e: PointerEvent, clipId: string) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const store = this.store;
    const clip = store.getClip(clipId); if (!clip) return;
    const track = store.getTrack(clip.trackId)!;
    if (e.ctrlKey || e.metaKey) { store.toggleClip(clipId); return; }
    if (!store.selection.clipIds.has(clipId)) store.selectClips([clipId]);
    if (track.locked) { this.hooks.onMessage && this.hooks.onMessage(t('track.locked')); return; }
    const el = this.clipEls.get(clipId)!;
    const target = e.target as HTMLElement;
    const mode: DragState['mode'] = target.classList.contains('handle') ? (target.classList.contains('l') ? 'trimL' : 'trimR') : 'move';
    const drag: DragState = {
      mode, clipId, startX: e.clientX, startY: e.clientY, moved: false,
      orig: { ...clip }, snapshot: store.snapshot(),
      maxDur: store.maxClipDuration(clip),
    };
    el.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => this._dragMove(ev, drag, el);
    const onUp = () => {
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.classList.remove('dragging');
      this._showSnapLine(null);
      if (drag.moved) { store.pushHistory(drag.snapshot); store.changed('drag'); }
    };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
  }
  _dragMove(ev: PointerEvent, drag: DragState, el: HTMLElement) {
    const store = this.store;
    const clip = store.getClip(drag.clipId); if (!clip) return;
    const dx = ev.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - drag.startY) < 3) return;
    drag.moved = true;
    el.classList.add('dragging');
    const dt = dx / this.pps;
    const o = drag.orig;
    const thr = SNAP_PX / this.pps;
    let snapAt: number | null = null;
    if (drag.mode === 'move') {
      let start = Math.max(0, o.start + dt);
      if (this.snap) {
        const pts = this._snapPoints([clip.id]);
        let bd = thr;
        for (const p of pts) {
          const d1 = Math.abs(p - start), d2 = Math.abs(p - (start + o.duration));
          if (d1 < bd) { bd = d1; start = p; snapAt = p; }
          if (d2 < bd) { bd = d2; start = p - o.duration; snapAt = p; }
        }
        start = Math.max(0, start);
      }
      const kind = store.clipKind(clip);
      let target = this.trackFromClientY(ev.clientY);
      if (!target || target.locked || !kind || !store.canPlaceKind(kind, target.kind)) target = store.getTrack(o.trackId)!;
      let pos = store.findPlacement(target.id, start, o.duration, [clip.id]);
      if (target.id !== o.trackId && (pos == null || Math.abs(pos - start) > Math.max(0.5, o.duration))) {
        target = store.getTrack(o.trackId)!;
        pos = store.findPlacement(target.id, start, o.duration, [clip.id]);
      }
      if (pos == null) return;
      if (Math.abs(pos - start) > 1e-6) snapAt = null;
      clip.trackId = target.id; clip.start = pos;
      const lane = this.laneEls.get(target.id)!;
      if (el.parentElement !== lane) lane.appendChild(el);
    } else if (drag.mode === 'trimL') {
      const end = o.start + o.duration;
      let start = o.start + dt;
      if (this.snap) { const s = this._snapTime(start, [clip.id]); if (s !== start) { start = s; snapAt = s; } }
      const gap = store.gapAt(o.trackId!, o.start, [clip.id]) || { lo: 0 };
      const minStart = Math.max(gap.lo, 0, o.kind === 'media' && store.clipKind(clip) !== 'image' ? o.start + localAt(o, 0) : -Infinity);
      start = clamp(start, minStart, end - MIN_CLIP);
      if (Math.abs(start - (snapAt ?? start)) > 1e-6) snapAt = null;
      clip.start = start; if (o.kind === 'media') Object.assign(clip, afterCut(o, start - o.start)); clip.duration = end - start;
    } else {
      let end = o.start + o.duration + dt;
      if (this.snap) { const s = this._snapTime(end, [clip.id]); if (s !== end) { end = s; snapAt = s; } }
      const gap = store.gapAt(o.trackId!, o.start, [clip.id]) || { hi: Infinity };
      const maxEnd = Math.min(gap.hi, o.start + drag.maxDur);
      end = clamp(end, o.start + MIN_CLIP, maxEnd);
      if (Math.abs(end - (snapAt ?? end)) > 1e-6) snapAt = null;
      clip.duration = end - o.start;
    }
    this._showSnapLine(snapAt);
    this._updateClipEl(el, clip);
    this._drawRuler();
    this.els.lanesInner.style.width = this.contentWidth() + 'px';
    this.els.rulerWrap.style.width = this.contentWidth() + 'px';
    this.hooks.onClipLiveChange && this.hooks.onClipLiveChange(clip);
  }
}
export { HEADER_W, LANE_H };
