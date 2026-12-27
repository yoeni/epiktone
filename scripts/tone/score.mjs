// Distance between two renders. Separate from measure() on purpose, so the
// analyser is not graded with its own numbers.
import { RATE } from "./signals.mjs";

const SIZE = 4096;
const CENTRES = Array.from({ length: 21 }, (_, i) => 1000 * 2 ** ((i - 11) / 3)); // 79 Hz - 8.1 kHz
const HANN = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
const COS = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos(2 * Math.PI * i / SIZE));
const SIN = Float64Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / SIZE));

function fft(re, im) {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const half = len >> 1, stride = SIZE / len;
    for (let i = 0; i < SIZE; i += len) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half, c = COS[k * stride], s = SIN[k * stride];
      const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

// Third-octave levels (mean removed) and crest of the active frames.
export function describe(buffer) {
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const frames = [];
  for (let at = 0; at + SIZE <= buffer.length; at += SIZE) {
    let energy = 0, peak = 0;
    for (let i = at; i < at + SIZE; i++) {
      const x = (left[i] + right[i]) / 2;
      energy += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    frames.push({ at, energy, peak });
  }
  const loud = frames.map(f => f.energy).sort((a, b) => a - b)[Math.floor(frames.length * 0.95)];
  const active = frames.filter(f => f.energy > loud * 10 ** -3.5);
  const power = new Float64Array(SIZE / 2);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  for (const { at } of active) {
    for (let i = 0; i < SIZE; i++) { re[i] = HANN[i] * (left[at + i] + right[at + i]) / 2; im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < SIZE / 2; k++) power[k] += re[k] * re[k] + im[k] * im[k];
  }
  const bin = RATE / SIZE;
  const bands = CENTRES.map(hz => {
    let sum = 0;
    const from = hz * 2 ** (-1 / 6) / bin, to = hz * 2 ** (1 / 6) / bin;
    for (let k = Math.ceil(from); k <= to; k++) sum += power[k];
    return 10 * Math.log10((sum || power[Math.round(hz / bin)]) + 1e-20);
  });
  const mean = bands.reduce((a, b) => a + b, 0) / bands.length;
  const peaks = active.map(f => f.peak).sort((a, b) => a - b);
  const rms = Math.sqrt(active.reduce((sum, f) => sum + f.energy, 0) / active.length / SIZE);
  return { bands: bands.map(v => v - mean), crest: 20 * Math.log10(peaks[Math.floor((peaks.length - 1) * 0.95)] / rms) };
}

// Mean absolute third-octave difference in dB, loudness removed.
export function spectralError(a, b) {
  return a.bands.reduce((sum, v, i) => sum + Math.abs(v - b.bands[i]), 0) / a.bands.length;
}
