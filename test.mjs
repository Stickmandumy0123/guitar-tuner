// node test.mjs : plucked strings with known pitch must be read within 1.5 cents.
import assert from 'node:assert';
import { detectPitch, midiToFreq, centsBetween, noteName, octave } from './pitch.js';
let worst = 0, count = 0;
for (const rate of [44100, 48000])
  for (let midi = 33; midi <= 69; midi++)
    for (const off of [-40, -7, 0, 13, 45])
      for (const fundamental of [1, 0.1]) { // 0.1: small phone mic that barely hears the low note
        const f = midiToFreq(midi) * 2 ** (off / 1200);
        const buf = Float32Array.from({ length: 8192 }, (_, i) => {
          const t = i / rate; let v = (Math.random() - 0.5) * 0.01;
          for (let h = 1; h <= 8; h++) v += (h === 1 ? fundamental : 1 / h) * Math.exp(-t * h) * Math.sin(2 * Math.PI * f * h * t + h) * 0.1;
          return v;
        });
        const err = Math.abs(centsBetween(detectPitch(buf, rate).freq, f));
        assert(err < 1.5, `${noteName(midi)}${octave(midi)} ${off}c @${rate}: ${err} cents off`);
        worst = Math.max(worst, err); count++;
      }
assert.equal(detectPitch(new Float32Array(8192), 48000).freq, 0, 'silence');
assert.equal(detectPitch(Float32Array.from({ length: 8192 }, () => Math.random() - 0.5), 48000).freq, 0, 'noise');
assert.equal(noteName(38) + octave(38), 'D2');
console.log(`ok: ${count} notes, worst error ${worst.toFixed(2)} cents`);
