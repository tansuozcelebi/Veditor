// ===================== Playing a sound at another speed =====================
// What a media element does while a clip plays faster, slower or along a speed curve, done on samples
// so an export can do it ahead of time. `at` maps an output sample to the source sample heard there.

/** Follows the map sample by sample: the pitch moves with the speed, as on a tape. */
export function resample(src: Float32Array, length: number, at: (i: number) => number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const p = at(i), k = Math.floor(p);
    if (k < 0 || k >= src.length) continue;
    out[i] = src[k] + ((src[k + 1] ?? src[k]) - src[k]) * (p - k);
  }
  return out;
}

/**
 * Keeps the pitch (WSOLA): overlapping windows are taken from the source where the map says, each moved
 * a few milliseconds to where it continues the previous one best. Channels move together.
 */
export function stretch(src: Float32Array[], length: number, at: (i: number) => number, rate: number): Float32Array[] {
  const hop = Math.round(rate * 0.02), win = hop * 2, seek = Math.round(rate * 0.012), step = 4;
  const out = src.map(() => new Float32Array(length));
  const n = src[0].length;
  const mono = src.length === 1 ? src[0] : src[0].map((v, i) => v + src[1][i]);
  const fade = Float32Array.from({ length: win }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / win));
  let last = NaN; // where the previous window was taken from
  for (let o = -hop; o < length; o += hop) {
    const want = Math.round(at(o + hop) - hop); // the middle of the window is what has to be in time
    let from = want;
    const next = last + hop; // the sound that would follow on naturally
    if (next >= 0 && next + hop < n) {
      let best = -Infinity;
      for (let d = -seek; d <= seek; d += step) {
        const p = want + d;
        if (p < 0 || p + hop >= n) continue;
        let dot = 0, energy = 1e-9;
        for (let i = 0; i < hop; i += step) { const v = mono[p + i]; dot += v * mono[next + i]; energy += v * v; }
        const score = dot / Math.sqrt(energy);
        if (score > best) { best = score; from = p; }
      }
    }
    last = from;
    for (let c = 0; c < src.length; c++) {
      const s = src[c], d = out[c];
      for (let i = Math.max(0, -o, -from), end = Math.min(win, length - o, n - from); i < end; i++) d[o + i] += s[from + i] * fade[i];
    }
  }
  return out;
}
