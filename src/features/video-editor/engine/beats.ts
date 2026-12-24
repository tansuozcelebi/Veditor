// ===================== Beat detection =====================
// Finds the hits in a sound from the peaks already computed for its waveform: moments where the
// level rises well above what the last second did. Good for music with a clear beat; a droning or
// purely spoken recording may give none.

/** Times in seconds of the beats in a list of 0…1 peaks, `rate` of them a second. */
export function detectBeats(peaks: ArrayLike<number>, rate: number, minGap = 0.25): number[] {
  const n = peaks.length;
  if (n < rate) return [];
  let loudest = 0;
  for (let i = 0; i < n; i++) loudest = Math.max(loudest, peaks[i]);
  if (loudest < 0.01) return [];
  // how much louder each moment is than just before it
  const rise = new Float32Array(n);
  for (let i = 1; i < n; i++) rise[i] = Math.max(0, peaks[i] - Math.min(peaks[i - 1], i > 1 ? peaks[i - 2] : 1)) / loudest;
  const half = Math.round(rate);
  const out: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (rise[i] < 0.12 || rise[i] < rise[i - 1] || rise[i] < rise[i + 1]) continue;
    let sum = 0, m = 0;
    for (let j = Math.max(0, i - half); j < Math.min(n, i + half); j++) { sum += rise[j]; m++; }
    if (rise[i] < (sum / m) * 1.8) continue;
    const t = i / rate;
    if (out.length && t - out[out.length - 1] < minGap) continue;
    out.push(t);
  }
  return out;
}
