// ===================== Green screen, masks and video effects (GPU) =====================
// One WebGL2 pass per layer that uses any of them, after the colour grade: the moving effects bend
// where the picture is sampled or change what was sampled, the chroma key and the mask decide how
// much of the pixel is left. Effects are driven by the clip's own time, never by a clock, so the
// preview, a scrub and the export all show the same frame.
import type { ChromaKey, Mask, MaskType, VideoEffect, Vfx } from './types';

export const VIDEO_EFFECTS: VideoEffect[] = ['none', 'glitch', 'rgbSplit', 'vhs', 'grain', 'oldFilm', 'shake', 'zoomPulse', 'flash', 'lightLeak', 'waves', 'mirror', 'kaleidoscope', 'mosaic', 'neon'];
export const MASK_TYPES: MaskType[] = ['none', 'linear', 'mirror', 'circle', 'rect', 'heart', 'star'];

/** Whether a layer needs this pass at all. */
export function pixelFxActive(c: { chroma: ChromaKey; mask: Mask; vfx: Vfx }): boolean {
  return c.chroma.on || c.mask.type !== 'none' || (c.vfx.type !== 'none' && c.vfx.intensity > 0);
}

const VERT = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5); gl_Position = vec4(pos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D tex;
uniform vec4 crop;              // x, y, w, h of the part that is shown, in uv
uniform vec2 px;                // size of the shown part in pixels
uniform int fx, maskType;
uniform float amt, time;
uniform float keyOn, sim, smth, spill;
uniform vec3 keyColor;
uniform vec4 maskBox;           // centre and half size, 0…1 of the shown part
uniform float maskRot, feather, invert;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float PI = 3.14159265;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(vec2(i, 1.7)), hash(vec2(i + 1.0, 1.7)), f * f * (3.0 - 2.0 * f)); }
// p is a position in the shown part; reading outside it mirrors back in, so nothing tears at the edges
vec2 fold(vec2 p) { return 1.0 - abs(mod(p, 2.0) - 1.0); }
vec4 at(vec2 p) { return texture(tex, crop.xy + fold(p) * crop.zw); }
vec3 split(vec2 p, vec2 d) { return vec3(at(p + d).r, at(p).g, at(p - d).b); }
float lum(vec2 p) { return dot(at(p).rgb, LUMA); }
float heart(vec2 p) { p = vec2(abs(p.x) * 1.15, -p.y * 1.15 - 0.45 * sqrt(abs(p.x) + 1e-4) + 0.18); return length(p) - 0.95; }
float star(vec2 p) {
  float a = atan(p.x, -p.y), n = 2.0 * PI / 5.0;
  a = abs(mod(a + n * 0.5, n) - n * 0.5);
  vec2 q = length(p) * vec2(cos(a), sin(a)), tip = vec2(1.0, 0.0), inner = 0.42 * vec2(cos(n * 0.5), sin(n * 0.5));
  vec2 e = inner - tip, w = q - tip;
  return (e.x * w.y - e.y * w.x) / length(e) * -1.0;
}
void main() {
  vec2 p = (uv - crop.xy) / crop.zw;
  float asp = px.x / px.y;
  vec4 s = at(p);
  vec3 v = s.rgb;
  if (fx == 1) { // glitch: bands jump sideways in bursts, channels come apart
    float t = floor(time * 12.0), burst = step(0.45, hash(vec2(t, 9.1)));
    float band = floor(p.y * 14.0 + hash(vec2(t, 2.0)) * 14.0);
    float jump = (hash(vec2(band, t)) - 0.5) * step(0.65, hash(vec2(band, t + 3.0))) * burst * amt * 0.35;
    v = split(p + vec2(jump, 0.0), vec2((0.004 + 0.02 * burst) * amt, 0.0));
  } else if (fx == 2) { // RGB split that breathes
    v = split(p, vec2(cos(time * 2.0), sin(time * 3.0)) * 0.022 * amt);
  } else if (fx == 3) { // VHS: wobble, scan lines, tracking noise, washed colour
    vec2 q = p + vec2((noise(p.y * 24.0 + time * 7.0) - 0.5) * 0.014 * amt, 0.0);
    float track = smoothstep(0.03, 0.0, abs(p.y - fract(time * 0.17)));
    q.x += track * 0.05 * amt;
    v = split(q, vec2(0.006 * amt, 0.0));
    v = mix(v, vec3(dot(v, LUMA)), 0.25 * amt);
    v *= 1.0 - amt * 0.25 * (0.5 + 0.5 * sin(p.y * px.y * PI * 0.5));
    v += track * amt * 0.25 * hash(vec2(floor(p.x * 90.0), floor(time * 30.0)));
  } else if (fx == 4) { // film grain
    float g = hash(floor(p * px * 0.75) + floor(time * 24.0) * 17.0) - 0.5;
    v += g * 0.45 * amt;
  } else if (fx == 5) { // old film: sepia, flicker, scratches, gate weave
    float f = floor(time * 16.0);
    v = at(p + vec2(hash(vec2(f, 1.0)) - 0.5, hash(vec2(f, 2.0)) - 0.5) * 0.006 * amt).rgb;
    vec3 sep = dot(v, LUMA) * vec3(1.08, 0.94, 0.72);
    v = mix(v, sep, amt) * (1.0 - amt * 0.22 * hash(vec2(f, 3.0)));
    v += amt * 0.35 * smoothstep(0.0016, 0.0, abs(p.x - hash(vec2(floor(time * 6.0), 5.0))));
    v += (hash(floor(p * px * 0.5) + f) - 0.5) * 0.18 * amt;
    vec2 c = p - 0.5; v *= 1.0 - amt * smoothstep(0.35, 0.8, length(c)) * 0.8;
  } else if (fx == 6) { // camera shake
    vec2 d = vec2(noise(time * 9.0) - 0.5, noise(time * 9.0 + 40.0) - 0.5) * 0.12 * amt;
    float r = (noise(time * 7.0 + 80.0) - 0.5) * 0.10 * amt;
    vec2 c = (p - 0.5) * vec2(asp, 1.0) / (1.0 + 0.12 * amt);
    c = mat2(cos(r), -sin(r), sin(r), cos(r)) * c;
    v = at(c / vec2(asp, 1.0) + 0.5 + d).rgb;
  } else if (fx == 7) { // zoom on a beat, two a second
    float b = exp(-fract(time * 2.0) * 5.0);
    v = at((p - 0.5) / (1.0 + 0.35 * amt * b) + 0.5).rgb;
  } else if (fx == 8) { // flash, two a second
    v = mix(v, vec3(1.0), amt * exp(-fract(time * 2.0) * 7.0));
  } else if (fx == 9) { // light leak: warm light drifting in from the sides
    float a = smoothstep(0.75, 0.0, distance(p, vec2(0.05 + 0.25 * sin(time * 0.7), 0.3 + 0.3 * cos(time * 0.5))));
    float b = smoothstep(0.7, 0.0, distance(p, vec2(1.0 - 0.2 * sin(time * 0.6 + 1.0), 0.7 + 0.3 * sin(time * 0.4))));
    v = 1.0 - (1.0 - v) * (1.0 - amt * (a * vec3(1.0, 0.45, 0.12) + b * vec3(1.0, 0.2, 0.35)));
  } else if (fx == 10) { // waves
    v = at(p + vec2(sin(p.y * 18.0 + time * 4.0), sin(p.x * 14.0 + time * 3.0)) * 0.025 * amt).rgb;
  } else if (fx == 11) { // mirror
    v = mix(v, at(vec2(0.5 - abs(p.x - 0.5), p.y)).rgb, step(0.01, amt));
  } else if (fx == 12) { // kaleidoscope
    vec2 c = (p - 0.5) * vec2(asp, 1.0);
    float n = 2.0 * PI / (4.0 + floor(amt * 6.0) * 1.0), a = atan(c.y, c.x) + time * 0.2;
    a = abs(mod(a, n) - n * 0.5);
    v = at(vec2(cos(a), sin(a)) * length(c) / vec2(asp, 1.0) + 0.5).rgb;
  } else if (fx == 13) { // mosaic
    vec2 n = vec2(asp, 1.0) * mix(160.0, 12.0, amt);
    v = at((floor(p * n) + 0.5) / n).rgb;
  } else if (fx == 14) { // neon edges
    vec2 e = 1.5 / px;
    float gx = lum(p + vec2(e.x, 0.0)) - lum(p - vec2(e.x, 0.0)), gy = lum(p + vec2(0.0, e.y)) - lum(p - vec2(0.0, e.y));
    float g = clamp(length(vec2(gx, gy)) * 5.0, 0.0, 1.0);
    vec3 hue = 0.5 + 0.5 * cos(6.2832 * (p.x + time * 0.15) + vec3(0.0, 2.1, 4.2));
    v = mix(v, v * 0.15 + g * hue * 1.6, amt);
  }
  float alpha = s.a;
  if (keyOn > 0.5) { // distance in chroma only, so shadows on the screen are keyed too
    vec3 k = keyColor;
    float ly = dot(v, LUMA), ky = dot(k, LUMA);
    vec2 cc = vec2(v.b - ly, v.r - ly), kc = vec2(k.b - ky, k.r - ky);
    float d = distance(cc, kc);
    alpha *= smoothstep(sim, sim + max(smth, 0.004), d);
    // spill: colour that leans towards the key is pulled back to neutral
    float lean = max(0.0, dot(cc, kc) / max(dot(kc, kc), 1e-4));
    v = mix(v, vec3(ly), clamp(lean * spill, 0.0, 1.0));
  }
  if (maskType > 0) {
    vec2 q = (p - maskBox.xy) * vec2(asp, 1.0);
    float c = cos(maskRot), n = sin(maskRot);
    q = vec2(c * q.x + n * q.y, -n * q.x + c * q.y);
    vec2 h = max(maskBox.zw * vec2(asp, 1.0), 1e-3);
    float d;                                         // signed distance, in picture heights
    if (maskType == 1) d = q.y;
    else if (maskType == 2) d = abs(q.y) - h.y;
    else if (maskType == 3) d = (length(q / h) - 1.0) * min(h.x, h.y);
    else if (maskType == 4) { vec2 o = abs(q) - h; d = length(max(o, 0.0)) + min(max(o.x, o.y), 0.0); }
    else if (maskType == 5) d = heart(q / h) * min(h.x, h.y);
    else d = star(q / h) * min(h.x, h.y);
    float soft = max(feather, 1.0 / px.y), m = 1.0 - smoothstep(-soft, soft, d);
    alpha *= invert > 0.5 ? 1.0 - m : m;
  }
  outColor = vec4(clamp(v, 0.0, 1.0), alpha);
}`;

const MAX_SIDE = 2048;
const rgb = (hex: string): [number, number, number] => { const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x00d000; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

export interface PixelFxInput { chroma: ChromaKey; mask: Mask; vfx: Vfx }

export class PixelFx {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private tex: WebGLTexture;
  private loc: (n: string) => WebGLUniformLocation | null;

  /** Null without WebGL2: the layer is then drawn without these effects. */
  static create(): PixelFx | null {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
      return gl ? new PixelFx(canvas, gl) : null;
    } catch (e) { console.warn('[veditor] video effects are unavailable', e); return null; }
  }
  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas; this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(prog, 'pos');
    gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const cache = new Map<string, WebGLUniformLocation | null>();
    this.loc = (n) => { if (!cache.has(n)) cache.set(n, gl.getUniformLocation(prog, n)); return cache.get(n)!; };
  }

  /**
   * Renders a source of `w`×`h` with a clip's effects at `time` seconds into it. `crop` is the shown
   * part in 0…1 of the source; effects and mask are laid out in that part. Valid until the next call.
   */
  apply(src: TexImageSource, w: number, h: number, crop: { x: number; y: number; w: number; h: number }, fx: PixelFxInput, time: number): HTMLCanvasElement | null {
    const gl = this.gl;
    if (gl.isContextLost()) return null;
    const k = Math.min(1, MAX_SIDE / Math.max(w, h)), ow = Math.max(1, Math.round(w * k)), oh = Math.max(1, Math.round(h * k));
    if (this.canvas.width !== ow || this.canvas.height !== oh) { this.canvas.width = ow; this.canvas.height = oh; }
    gl.viewport(0, 0, ow, oh);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); } catch { return null; }
    const { chroma: c, mask: m, vfx: v } = fx, u = this.loc;
    gl.uniform1i(u('tex'), 0);
    gl.uniform4f(u('crop'), crop.x, crop.y, crop.w, crop.h);
    gl.uniform2f(u('px'), ow * crop.w, oh * crop.h);
    gl.uniform1i(u('fx'), v.intensity > 0 ? VIDEO_EFFECTS.indexOf(v.type) : 0);
    gl.uniform1f(u('amt'), v.intensity / 100);
    gl.uniform1f(u('time'), Math.max(0, time) * v.speed);
    gl.uniform1f(u('keyOn'), c.on ? 1 : 0);
    gl.uniform3f(u('keyColor'), ...rgb(c.color));
    gl.uniform1f(u('sim'), c.similarity / 100 * 0.9);
    gl.uniform1f(u('smth'), c.smooth / 100 * 0.5);
    gl.uniform1f(u('spill'), c.spill / 100 * 1.5);
    gl.uniform1i(u('maskType'), MASK_TYPES.indexOf(m.type));
    gl.uniform4f(u('maskBox'), 0.5 + m.x / 100, 0.5 + m.y / 100, m.width / 200, m.height / 200);
    gl.uniform1f(u('maskRot'), m.rotation * Math.PI / 180);
    gl.uniform1f(u('feather'), m.feather / 200);
    gl.uniform1f(u('invert'), m.invert ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }
}
