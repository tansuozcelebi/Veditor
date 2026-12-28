// ===================== The globe =====================
// A lit Earth (day and night sides where they are right now, city lights, clouds, relief, sea glint,
// atmosphere) with one point per channel. three.js draws it, GSAP moves the camera and the markers,
// and a frame is drawn only while something moves.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import dayUrl from '../assets/earth-day.webp';
import nightUrl from '../assets/earth-night.webp';
import reliefUrl from '../assets/earth-relief.webp';
import type { Channel } from './catalog';
import { countryAt, countryInfo, outlines, placeOf } from './geo';
import { gsap, reducedMotion } from './motion';

const RAD = Math.PI / 180;
const at = (lat: number, lng: number, r = 1, out = new THREE.Vector3()) => {
  const phi = (90 - lat) * RAD, theta = (lng + 180) * RAD;
  return out.set(-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
};
const latLng = (v: THREE.Vector3) => { const n = v.clone().normalize(); const lng = Math.atan2(n.z, -n.x) / RAD - 180; return { lat: 90 - Math.acos(n.y) / RAD, lng: lng < -180 ? lng + 360 : lng }; };
/** Where the sun is overhead at a moment, to within a degree. */
export function subsolar(d: Date) {
  const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const lng = (12 - d.getUTCHours() - d.getUTCMinutes() / 60) * 15;
  return { lat: -23.44 * Math.cos(((2 * Math.PI) / 365) * (day + 10)), lng };
}

const SPHERE_VERT = `varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`;
const EARTH_FRAG = `uniform sampler2D dayMap,nightMap,relief; uniform vec3 sun; uniform float reveal; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){
  vec3 n=normalize(vN), v=normalize(cameraPosition-vP);
  vec3 r=texture2D(relief,vUv).rgb; vec2 px=vec2(1./2048.,1./1024.);
  float hx=texture2D(relief,vUv+vec2(px.x,0.)).r-r.r, hy=texture2D(relief,vUv+vec2(0.,px.y)).r-r.r;
  vec3 east=normalize(cross(vec3(0.,1.,0.),n)+vec3(1e-5)), north=cross(n,east);
  vec3 bn=normalize(n-(east*hx+north*hy)*2.2);
  float s=dot(n,sun), light=smoothstep(-.12,.35,s)*(.55+.6*max(dot(bn,sun),0.));
  vec3 day=texture2D(dayMap,vUv).rgb, night=texture2D(nightMap,vUv).rgb;
  vec3 col=day*light*1.25+day*vec3(.035,.05,.09);
  col+=night*vec3(1.35,1.05,.7)*smoothstep(.12,-.16,s)*1.5;
  float sea=1.-smoothstep(.25,.6,r.g);
  col+=vec3(1.,.92,.75)*pow(max(dot(reflect(-sun,n),v),0.),38.)*sea*.55*smoothstep(0.,.2,s);
  float rim=pow(1.-max(dot(n,v),0.),3.2);
  col+=mix(vec3(.04,.09,.22),vec3(.28,.56,1.),smoothstep(-.3,.4,s))*rim*.9;
  gl_FragColor=vec4(col*reveal,1.);
  #include <colorspace_fragment>
}`;
const CLOUD_FRAG = `uniform sampler2D relief; uniform vec3 sun; uniform float reveal,amount; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){ float c=smoothstep(.22,.95,texture2D(relief,vUv).b); float s=smoothstep(-.15,.4,dot(normalize(vN),sun)); gl_FragColor=vec4(vec3(mix(.05,1.,s)),c*.75*reveal*amount);
  #include <colorspace_fragment>
}`;
const AIR_FRAG = `uniform vec3 sun; uniform float reveal; varying vec3 vN; varying vec3 vP;
void main(){ vec3 v=normalize(cameraPosition-vP); float e=dot(normalize(vN),v); float a=pow(clamp(-e*1.9,0.,1.),2.4); float s=smoothstep(-.45,.5,dot(normalize(vN),sun)); gl_FragColor=vec4(mix(vec3(.05,.1,.3),vec3(.3,.6,1.),s),a*(.25+.75*s)*reveal);
  #include <colorspace_fragment>
}`;
const POINT_VERT = `attribute vec3 tint; attribute float aFrom,aTo,aDim; uniform float mixer,px; varying vec3 vC; varying float vA;
void main(){ float k=mix(aFrom,aTo,mixer); vC=tint; vA=mix(1.,.16,aDim); vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=px*k; }`;
const POINT_FRAG = `varying vec3 vC; varying float vA;
void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float core=smoothstep(.62,.42,d); gl_FragColor=vec4(mix(vC,vec3(1.),core*.12),(core+(1.-core)*.35*(1.-d))*vA);
  #include <colorspace_fragment>
}`;
const TINT = { tv: new THREE.Color('#ff5a4d'), radio: new THREE.Color('#34e0a1') };

export interface GlobeEvents {
  onPick(ch: Channel): void;
  onCountry(code: string): void;
  onHover(hit: { channel?: Channel; country?: string; x: number; y: number } | null): void;
  onReady(): void;
}

export class Globe {
  readonly canvas = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
  private controls: OrbitControls;
  private shared = { sun: { value: new THREE.Vector3(1, 0, 0) }, reveal: { value: 0 } };
  private pointUniforms = { mixer: { value: 1 }, px: { value: 4 } };
  private clouds: THREE.Mesh;
  private cloudAmount = { value: 1 };
  private points: THREE.Points | null = null;
  private borders: THREE.LineSegments;
  private chosen: THREE.LineSegments | null = null;
  private rings: THREE.Mesh[] = [];
  private channels: Channel[] = [];
  private spots: Float32Array = new Float32Array(0);
  private live = new Map<string, number>();
  private country = '';
  private active = false;
  private dirty = true;
  private raf = 0;
  private slow = 0;
  private ratio = 1;
  private last = 0;
  private home = 3.6;
  private flight: gsap.core.Tween | null = null;
  private ping: gsap.core.Timeline | null = null;
  private growth: gsap.core.Tween | null = null;
  private down: { x: number; y: number; t: number; many: boolean } | null = null;
  private hoverAt: { x: number; y: number } | null = null;
  private touches = new Set<number>();
  private off: (() => void)[] = [];
  private calm = reducedMotion();

  constructor(private host: HTMLElement, private events: GlobeEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor('#02040a');
    this.canvas.className = 'block size-full cursor-grab active:cursor-grabbing outline-none';
    host.appendChild(this.canvas);
    this.setSun();

    const loader = new THREE.TextureLoader();
    let left = 3;
    const load = (url: string, srgb: boolean) => {
      // drawn black until all three are here, then faded in; a picture that fails leaves its part dark
      const ready = () => { if (--left) return; this.events.onReady(); gsap.to(this.shared.reveal, { value: 1, duration: this.calm ? 0 : 1.4, ease: 'power2.out', onUpdate: this.touch }); this.touch(); };
      const t = loader.load(url, ready, undefined, ready);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return { value: t };
    };
    const relief = load(reliefUrl, false);
    const ball = new THREE.SphereGeometry(1, 96, 64);
    this.scene.add(new THREE.Mesh(ball, new THREE.ShaderMaterial({ vertexShader: SPHERE_VERT, fragmentShader: EARTH_FRAG, uniforms: { ...this.shared, relief, dayMap: load(dayUrl, true), nightMap: load(nightUrl, true) } })));
    this.clouds = new THREE.Mesh(ball, new THREE.ShaderMaterial({ vertexShader: SPHERE_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, uniforms: { ...this.shared, relief, amount: this.cloudAmount } }));
    this.clouds.scale.setScalar(1.008);
    this.scene.add(this.clouds);
    const air = new THREE.Mesh(ball, new THREE.ShaderMaterial({ vertexShader: SPHERE_VERT, fragmentShader: AIR_FRAG, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: this.shared }));
    air.scale.setScalar(1.14);
    this.scene.add(air, this.stars());
    this.borders = this.lines(outlines(), '#cfe3ff', 0.26, 1.0012);
    this.scene.add(this.borders);

    this.controls = new OrbitControls(this.camera, this.canvas); // one finger turns, two fingers pinch
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.07, minDistance: 1.12, maxDistance: 7, autoRotate: !this.calm, autoRotateSpeed: 0.45 });
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.addEventListener('change', this.touch);
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; this.flight?.kill(); });
    at(25, 30, this.home, this.camera.position);
    this.controls.update();

    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => { this.canvas.addEventListener(type, fn); this.off.push(() => this.canvas.removeEventListener(type, fn)); };
    on('pointerdown', (e) => { this.settle(); this.touches.add(e.pointerId); this.down = { x: e.clientX, y: e.clientY, t: e.timeStamp, many: this.touches.size > 1 || !!this.down?.many }; this.events.onHover(null); });
    on('pointermove', (e) => { if (e.pointerType === 'mouse' && !this.touches.size) { this.hoverAt = { x: e.clientX, y: e.clientY }; this.wake(); } });
    on('pointerleave', () => { this.hoverAt = null; this.events.onHover(null); });
    on('pointercancel', (e) => { this.touches.delete(e.pointerId); this.down = null; });
    on('pointerup', (e) => {
      this.touches.delete(e.pointerId);
      const d = this.down;
      if (this.touches.size) return;
      this.down = null;
      if (!d || d.many || e.timeStamp - d.t > 600 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'mouse' ? 5 : 12)) return;
      this.click(e.clientX, e.clientY, e.pointerType === 'mouse' ? 9 : 22);
    });
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.off.push(() => ro.disconnect());
    this.resize();
  }

  // ---------- drawing ----------
  private touch = () => { this.dirty = true; this.wake(); };
  private wake() { if (this.active && !this.raf) { this.last = 0; this.raf = requestAnimationFrame(this.frame); } }
  private frame = (now: number) => {
    this.raf = 0;
    if (!this.active) return;
    const dt = this.last ? now - this.last : 16;
    this.last = now;
    const d = this.camera.position.length();
    this.controls.rotateSpeed = THREE.MathUtils.clamp((d - 1) * 0.42, 0.05, 1);
    if (!this.flight?.isActive()) this.controls.update();
    if (this.hoverAt) { this.hover(this.hoverAt.x, this.hoverAt.y); this.hoverAt = null; }
    if (this.dirty) {
      this.dirty = false;
      // close up the points grow, the clouds make way
      const near = THREE.MathUtils.clamp((this.home - d) / (this.home - 1.12), 0, 1);
      this.pointUniforms.px.value = this.ratio * (3.6 + near * near * 13) * THREE.MathUtils.clamp(Math.min(this.host.clientWidth, this.host.clientHeight) / 700, 0.55, 1.15);
      this.cloudAmount.value = 1 - THREE.MathUtils.smoothstep(near, 0.35, 0.8);
      this.clouds.visible = this.cloudAmount.value > 0.01;
      if (!this.calm) this.clouds.rotation.y += Math.min(dt, 50) * 0.0000025;
      this.renderer.render(this.scene, this.camera);
      // a device that cannot keep up gets fewer pixels, then a still globe instead of a turning one
      this.slow = dt > 55 ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 12) { this.slow = 0; if (this.ratio > 0.7) { this.ratio = Math.max(0.6, this.ratio * 0.65); this.renderer.setPixelRatio(this.ratio); } else this.controls.autoRotate = false; }
      this.wake();
    } else if (this.controls.autoRotate) this.wake();
  };
  /** Draws only while it is on screen. */
  setActive(on: boolean) { this.active = on; if (on) { this.setSun(); this.resize(); this.touch(); } else { cancelAnimationFrame(this.raf); this.raf = 0; this.hoverAt = null; } }
  private setSun() { const s = subsolar(new Date()); at(s.lat, s.lng, 1, this.shared.sun.value); }
  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.ratio = Math.min(this.slow ? this.ratio : window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const before = this.home, half = Math.tan((this.camera.fov * RAD) / 2) * Math.min(1, w / h);
    this.home = 1.12 / Math.sin(Math.atan(half)); // the whole globe with a little air around it
    this.controls.maxDistance = this.home * 1.6;
    if (Math.abs(this.camera.position.length() - before) < 0.05) this.camera.position.setLength(this.home);
    this.touch();
  }
  private stars() {
    const pos = new Float32Array(2600 * 3), v = new THREE.Vector3();
    for (let i = 0; i < 2600; i++) v.randomDirection().multiplyScalar(60 + Math.random() * 60).toArray(pos, i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ color: '#dfe8ff', size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false }));
  }
  private lines(rings: number[][], color: string, opacity: number, r: number) {
    const out: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const ring of rings) for (let i = 2; i < ring.length; i += 2) {
      const [x0, y0, x1, y1] = [ring[i - 2], ring[i - 1], ring[i], ring[i + 1]];
      // where the map is cut at the date line, or closed off at the pole, there is no border
      if (Math.abs(x1 - x0) > 180 || (Math.abs(x0) > 179.9 && Math.abs(x1) > 179.9) || (y0 < -89 && y1 < -89)) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2)); // short pieces follow the curve instead of cutting through it
      for (let k = 0; k < n; k++) { at(y0 + ((y1 - y0) * k) / n, x0 + ((x1 - x0) * k) / n, r, a); at(y0 + ((y1 - y0) * (k + 1)) / n, x0 + ((x1 - x0) * (k + 1)) / n, r, b); out.push(a.x, a.y, a.z, b.x, b.y, b.z); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  }

  // ---------- channels ----------
  /** The channels to show. New ones grow in; those gone since last time (would not open, filtered out) shrink away. */
  setChannels(list: Channel[]) {
    const next = list.filter((c) => placeOf(c));
    const keep = new Set(next.map((c) => c.key));
    const leaving = this.channels.filter((c) => this.live.has(c.key) && !keep.has(c.key)).slice(0, 4000);
    const all = [...next, ...leaving], n = all.length;
    const pos = new Float32Array(n * 3), tint = new Float32Array(n * 3), from = new Float32Array(n), to = new Float32Array(n), v = new THREE.Vector3();
    all.forEach((c, i) => {
      const [lat, lng] = placeOf(c)!;
      at(lat, lng, 1.003, v).toArray(pos, i * 3);
      TINT[c.kind].toArray(tint, i * 3);
      from[i] = this.live.has(c.key) ? 1 : 0; to[i] = i < next.length ? 1 : 0;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    g.setAttribute('aFrom', new THREE.BufferAttribute(from, 1));
    g.setAttribute('aTo', new THREE.BufferAttribute(to, 1));
    g.setAttribute('aDim', new THREE.BufferAttribute(new Float32Array(n), 1));
    if (this.points) { this.points.geometry.dispose(); this.points.geometry = g; }
    else {
      this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, uniforms: this.pointUniforms, transparent: true, depthWrite: false }));
      this.points.frustumCulled = false;
      this.scene.add(this.points);
    }
    this.channels = all; this.spots = pos;
    this.live = new Map(next.map((c, i) => [c.key, i]));
    this.dim();
    this.growth?.kill();
    this.pointUniforms.mixer.value = 0;
    this.growth = gsap.to(this.pointUniforms.mixer, { value: 1, duration: this.calm ? 0 : 0.9, ease: 'back.out(1.6)', onUpdate: this.touch, onComplete: this.touch });
  }
  private dim() {
    const a = this.points?.geometry.getAttribute('aDim') as THREE.BufferAttribute | undefined;
    if (!a) return;
    this.channels.forEach((c, i) => a.setX(i, this.country && c.country !== this.country ? 1 : 0));
    a.needsUpdate = true;
    this.touch();
  }

  /** Outlines a country and flies to it; '' lets go and goes back out. */
  setCountry(code: string, fly = true) {
    if (code === this.country) return;
    this.country = code;
    if (this.chosen) { const old = this.chosen; this.chosen = null; gsap.to(old.material as THREE.Material, { opacity: 0, duration: 0.3, onUpdate: this.touch, onComplete: () => { this.scene.remove(old); old.geometry.dispose(); (old.material as THREE.Material).dispose(); this.touch(); } }); }
    if (code) {
      this.chosen = this.lines(outlines(code), '#ffd166', 0, 1.002);
      this.scene.add(this.chosen);
      gsap.to(this.chosen.material as THREE.Material, { opacity: 1, duration: 0.6, onUpdate: this.touch });
      const c = countryInfo(code);
      if (c && fly) this.flyTo(c.lat, c.lng, THREE.MathUtils.clamp(1 + (c.radius * 1.75 * RAD) / Math.tan((this.camera.fov * RAD) / 2) / Math.min(1, this.camera.aspect), 1.22, this.home));
    } else if (fly) { const h = latLng(this.camera.position); this.flyTo(h.lat, h.lng, this.home); }
    this.dim();
  }
  /** Ends the glide left over from a drag or the wheel, so that what is aimed at stays where it is. */
  private settle() { this.controls.enableDamping = false; this.controls.update(); this.controls.enableDamping = true; }
  /** Moves the camera over a place, rising a little on a long way. */
  flyTo(lat: number, lng: number, distance = this.camera.position.length()) {
    this.controls.autoRotate = false;
    this.flight?.kill();
    this.settle();
    const s = { ...latLng(this.camera.position), d: this.camera.position.length() };
    const dl = ((((lng - s.lng) % 360) + 540) % 360) - 180, way = Math.hypot(lat - s.lat, dl);
    const k = { t: 0 };
    this.flight = gsap.to(k, {
      t: 1, duration: this.calm ? 0 : THREE.MathUtils.clamp(0.7 + way / 90, 0.8, 2), ease: 'power3.inOut',
      onUpdate: () => {
        const lift = Math.sin(Math.PI * k.t) * Math.min(0.9, way / 110);
        at(THREE.MathUtils.clamp(s.lat + (lat - s.lat) * k.t, -85, 85), s.lng + dl * k.t, Math.min(this.controls.maxDistance, s.d + (distance - s.d) * k.t + lift), this.camera.position);
        this.camera.lookAt(0, 0, 0);
        this.touch();
      },
      onComplete: () => { this.controls.update(); this.touch(); },
    });
  }
  zoom(factor: number) {
    const p = latLng(this.camera.position), d = this.camera.position.length();
    this.flyTo(p.lat, p.lng, THREE.MathUtils.clamp(1 + (d - 1) * factor, 1.12, this.controls.maxDistance));
  }

  /** Rings spreading from the channel being opened, with the camera above it. */
  select(ch: Channel | null) {
    this.ping?.kill(); this.ping = null;
    for (const r of this.rings) { this.scene.remove(r); (r.material as THREE.Material).dispose(); }
    this.rings = [];
    this.touch();
    const p = ch && placeOf(ch);
    if (!ch || !p) return;
    const pos = at(p[0], p[1], 1.004), tl = gsap.timeline({ onUpdate: this.touch });
    const geo = (Globe.ring ??= new THREE.RingGeometry(0.86, 1, 48));
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: TINT[ch.kind], transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      m.position.copy(pos); m.lookAt(pos.clone().multiplyScalar(2)); m.scale.setScalar(0.001);
      this.scene.add(m); this.rings.push(m);
      const q = { t: 0 }, repeat = this.calm ? 0 : -1;
      tl.to(q, { t: 1, duration: 1.8, repeat, ease: 'power1.out', onUpdate: () => { const s = (0.012 + 0.07 * q.t) * (this.camera.position.length() - 0.9); m.scale.setScalar(s); (m.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - q.t); } }, i * 0.6);
    }
    this.ping = tl;
    const d = this.camera.position.length();
    if (this.active) this.flyTo(p[0], p[1], Math.min(d, 1.9));
  }
  private static ring: THREE.RingGeometry | null = null;

  // ---------- pointing ----------
  private near(x: number, y: number, reach: number): { ch: Channel; count: number } | null {
    const r = this.canvas.getBoundingClientRect(), cam = this.camera.position, d = cam.length(), v = new THREE.Vector3();
    let best = -1, min = reach, count = 0;
    for (const i of this.live.values()) {
      const px = this.spots[i * 3], py = this.spots[i * 3 + 1], pz = this.spots[i * 3 + 2];
      if ((px * cam.x + py * cam.y + pz * cam.z) / d < 1 / d) continue; // beyond the horizon
      v.set(px, py, pz).project(this.camera);
      const off = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - x, r.top + ((1 - v.y) / 2) * r.height - y);
      if (off < reach) count++;
      if (off < min) { min = off; best = i; }
    }
    return best < 0 ? null : { ch: this.channels[best], count };
  }
  private ground(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camera);
    const hit = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    return hit && latLng(hit);
  }
  private hover(x: number, y: number) {
    const hit = this.near(x, y, 9), r = this.canvas.getBoundingClientRect(), p = { x: x - r.left, y: y - r.top };
    if (hit && !this.crowded(hit)) { this.events.onHover({ channel: hit.ch, ...p }); this.canvas.style.cursor = 'pointer'; return; }
    const g = this.ground(x, y), country = hit?.ch.country ?? (g && countryAt(g.lat, g.lng));
    this.canvas.style.cursor = country ? 'pointer' : '';
    this.events.onHover(country ? { country, ...p } : null);
  }
  /** Too many channels under the pointer to mean one of them: go closer first. */
  private crowded({ ch, count }: { ch: Channel; count: number }) { return this.country ? ch.country !== this.country : count > 3; }
  private click(x: number, y: number, reach: number) {
    const hit = this.near(x, y, reach);
    if (hit && !this.crowded(hit)) { this.events.onPick(hit.ch); return; }
    const g = this.ground(x, y), country = (g && countryAt(g.lat, g.lng)) || hit?.ch.country;
    if (country) this.events.onCountry(country);
  }
  /** Where a channel is on the page, or null while it is on the far side. */
  screenOf(key: string): { x: number; y: number } | null {
    const i = this.live.get(key);
    if (i === undefined) return null;
    const v = new THREE.Vector3().fromArray(this.spots, i * 3), cam = this.camera.position;
    if (v.dot(cam) < 1) return null;
    v.project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }
  get state() { return { ...latLng(this.camera.position), distance: this.camera.position.length(), points: this.live.size, flying: !!this.flight?.isActive(), country: this.country, turning: this.controls.autoRotate, ready: this.shared.reveal.value > 0 }; }

  destroy() {
    this.setActive(false);
    this.off.forEach((f) => f());
    this.flight?.kill(); this.ping?.kill(); this.growth?.kill();
    gsap.killTweensOf(this.shared.reveal);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== Globe.ring) m.geometry.dispose();
      const mat = m.material as THREE.ShaderMaterial | undefined;
      if (mat) { for (const u of Object.values(mat.uniforms ?? {})) if (u.value instanceof THREE.Texture) u.value.dispose(); mat.dispose(); }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
