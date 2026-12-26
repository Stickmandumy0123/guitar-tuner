// Pitch detection (McLeod method: normalised autocorrelation) and note maths. No browser APIs, so test.mjs can run it.
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const noteName = m => NAMES[((m % 12) + 12) % 12];
export const octave = m => Math.floor(m / 12) - 1;
export const midiToFreq = (m, a4 = 440) => a4 * 2 ** ((m - 69) / 12);
export const centsBetween = (f, target) => 1200 * Math.log2(f / target);

const MIN_HZ = 45, MAX_HZ = 700;

/** Returns { freq, clarity, rms }, freq is 0 when there is no clear note. */
export function detectPitch(buf, rate) {
  let mean = 0, sum = 0;
  for (const v of buf) mean += v;
  mean /= buf.length;
  const x = Float32Array.from(buf, v => v - mean);
  for (const v of x) sum += v * v;
  const rms = Math.sqrt(sum / x.length);
  if (rms < 0.0015) return { freq: 0, clarity: 0, rms };

  const maxLag = Math.min(Math.ceil(rate / MIN_HZ), x.length >> 1);
  const minLag = Math.floor(rate / MAX_HZ);
  const n = new Float32Array(maxLag + 1);
  let energy = 2 * sum;
  for (let lag = 0; lag <= maxLag; lag++) {
    let ac = 0;
    for (let i = 0, end = x.length - lag; i < end; i++) ac += x[i] * x[i + lag];
    n[lag] = energy > 0 ? 2 * ac / energy : 0;
    energy -= x[x.length - 1 - lag] ** 2 + x[lag] ** 2;
  }

  // Highest point of each positive hump after the first dip; take the first one close to the best.
  const peaks = [];
  let lag = 1;
  while (lag < maxLag && n[lag] > 0) lag++;
  for (let best = 0; lag < maxLag; lag++) {
    if (n[lag] > 0) { if (!best || n[lag] > n[best]) best = lag; }
    if (best && (n[lag] <= 0 || lag === maxLag - 1)) {
      if (best >= minLag && best < maxLag - 1) peaks.push(best);
      best = 0;
    }
  }
  if (!peaks.length) return { freq: 0, clarity: 0, rms };
  const top = Math.max(...peaks.map(p => n[p]));
  const p = peaks.find(q => n[q] >= top * 0.93);
  const a = n[p - 1], b = n[p], c = n[p + 1];
  const shift = (a - c) / (2 * (a - 2 * b + c)) || 0;
  return { freq: b >= 0.85 ? rate / (p + shift) : 0, clarity: b, rms };
}
