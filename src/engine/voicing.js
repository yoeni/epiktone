// Chooses the factory preset, amp setting and tone knobs that best explain a
// measured reference. toneSignatures.js holds how each preset measures when
// rendered through the real chain; nothing is rendered here.
import { AMPS, SIGNATURES, SPREAD } from "../catalog/toneSignatures.js";
import { MODELS } from "../catalog/palette.js";
import { BANDS, BAND_HZ, centre } from "./toneVector.js";
import { clamp } from "./util.js";

// The signatures come from one kind of synthetic guitar. Another guitar tilts
// the spectrum smoothly, by about this much, over about this many octaves.
const COLOUR_DB = 3;
const COLOUR_OCTAVES = 1;
// A source without a pickup's treble loss (acoustic, piezo) differs far more:
// dB per octave over the whole range, and above 1.6 kHz. Judged as a second
// kind of guitar, so that its treble is not mistaken for distortion.
const OPEN_TILT_DB = 3;
const OPEN_TREBLE_DB = 6;
// The high-to-low ratio follows the guitar and repeats what the bands say.
const NOISE = { band: 1, cue: 0.5, ratio: 200 };
// Peaks this far above the average level do not survive a lead amp.
const UNDISTORTED_CREST_DB = 12;
// How much better an amp change must explain the sound than the preset as is.
const AMP_COST = 3;
const KNOB_DB = 3;
const EQ_LIMIT_DB = 8;
// A limiter pins many samples to the ceiling (amp renders stay under 0.0002)
// and lowers crest without any distortion.
const LIMITED = 0.004;

function solve(matrix, right) {
  const n = right.length;
  const rows = matrix.map((row, i) => [...row, right[i]]);
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r;
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    if (Math.abs(rows[c][c]) < 1e-12) return null;
    for (let r = c + 1; r < n; r += 1) {
      const f = rows[r][c] / rows[c][c];
      for (let k = c; k <= n; k += 1) rows[r][k] -= f * rows[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = rows[r][n];
    for (let k = r + 1; k < n; k += 1) sum -= rows[r][k] * x[k];
    x[r] = sum / rows[r][r];
  }
  return x;
}

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

const octaves = BAND_HZ.map(hz => Math.log2(hz / 1000));
const TILT = centre(octaves);
const TREBLE = centre(octaves.map(v => Math.max(0, v - 2 / 3)));

function covariance(i, j, open) {
  let sum = i >= j ? SPREAD[i][j] : SPREAD[j][i];
  if (i < BANDS && j < BANDS) {
    sum += COLOUR_DB ** 2 * Math.exp(-(((i - j) / 3 / COLOUR_OCTAVES) ** 2) / 2);
    if (open) sum += OPEN_TILT_DB ** 2 * TILT[i] * TILT[j] + OPEN_TREBLE_DB ** 2 * TREBLE[i] * TREBLE[j];
  }
  return i !== j ? sum : sum + (i < BANDS ? NOISE.band : i === BANDS + 3 ? NOISE.ratio : NOISE.cue);
}

// How unlikely a difference is under `noise`, up to a constant shared by all.
function unlikelihood(noise) {
  const n = noise.length;
  const lower = noise.map(row => row.slice());
  let volume = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let sum = noise[i][j];
      for (let k = 0; k < j; k += 1) sum -= lower[i][k] * lower[j][k];
      lower[i][j] = i === j ? Math.sqrt(sum) : sum / lower[j][j];
    }
    volume += 2 * Math.log(lower[i][i]);
  }
  return rest => {
    const y = [];
    for (let i = 0; i < n; i += 1) {
      let sum = rest[i];
      for (let k = 0; k < i; k += 1) sum -= lower[i][k] * y[k];
      y.push(sum / lower[i][i]);
    }
    return volume + dot(y, y);
  };
}

// Same tone stack as engine/src/Chain.h processAmp: complementary one-pole
// bands split at 180 / 1250 / 4200 Hz, each scaled by eqDb(knob) = (knob-50)*0.2
// dB, plus a presence shelf (one-pole high part above 3300 Hz).
const STACK_RATE = 48000;
function onePoleAt(fc, hz) {
  const a = 1 - Math.exp((-2 * Math.PI * fc) / STACK_RATE);
  const w = (2 * Math.PI * hz) / STACK_RATE;
  // a / (1 - (1-a) e^{-jw})
  const dr = 1 - (1 - a) * Math.cos(w);
  const di = (1 - a) * Math.sin(w);
  const den = dr * dr + di * di;
  return { re: (a * dr) / den, im: (-a * di) / den };
}
const STACK_CACHE = new Map();
function stackParts(hz) {
  let parts = STACK_CACHE.get(hz);
  if (!parts) {
    parts = { b: onePoleAt(180, hz), m: onePoleAt(1250, hz), t: onePoleAt(4200, hz), p: onePoleAt(3300, hz) };
    STACK_CACHE.set(hz, parts);
  }
  return parts;
}
const dbToGain = db => 10 ** (db / 20);
const knobToDb = knob => (clamp(knob, 0, 100) - 50) * 0.2;
const dbToKnob = db => clamp(50 + db * 5, 0, 100);

export function stackDb(hz, g) {
  const { b, m, t, p } = stackParts(hz);
  const [gb, gm, gt] = g.map(dbToGain);
  const pb = dbToGain(g[3]) - 1;
  const re = b.re * gb + (m.re - b.re) * gm + (t.re - m.re) * gt + (1 - t.re);
  const im = b.im * gb + (m.im - b.im) * gm + (t.im - m.im) * gt - t.im;
  const sr = 1 + pb * (1 - p.re);
  const si = -pb * p.im;
  const outRe = re * sr - im * si;
  const outIm = re * si + im * sr;
  return 10 * Math.log10(outRe * outRe + outIm * outIm + 1e-24);
}

const STACK = ["bass", "mid", "treble", "presence"];

// Moves the tone knobs so the stack covers `wanted` (dB per BAND_HZ entry
// relative to the preset, level ignored). `solveNoise(v)` weights each band by
// how much it varies between guitars; knobs far from the preset cost extra.
export function fitToneStack(wanted, preset, solveNoise = v => v) {
  const start = STACK.map(key => knobToDb(preset[key]));
  const change = g => centre(wanted.map((v, i) => v == null ? null : stackDb(BAND_HZ[i], g) - stackDb(BAND_HZ[i], start)));
  const known = list => list.filter((_, i) => wanted[i] != null);
  let g = start.slice();
  for (let round = 0; round < 6; round += 1) {
    const now = known(change(g));
    const rest = known(centre(wanted)).map((v, i) => v - now[i]);
    const slopes = g.map((_, k) => {
      const moved = g.slice();
      moved[k] += 0.1;
      return known(change(moved)).map((v, i) => (v - now[i]) / 0.1);
    });
    const weighted = slopes.map(solveNoise);
    const step = solve(
      weighted.map((row, a) => slopes.map((slope, b) => dot(row, slope) + (a === b ? 1 / KNOB_DB ** 2 : 0))),
      weighted.map((row, a) => dot(row, rest) - (g[a] - start[a]) / KNOB_DB ** 2));
    if (!step) break;
    g = g.map((v, k) => clamp(v + step[k], -EQ_LIMIT_DB, EQ_LIMIT_DB));
    if (step.every(v => Math.abs(v) < 0.01)) break;
  }
  return Object.fromEntries(STACK.map((key, k) => [key, dbToKnob(g[k])]));
}

// `vector` comes from toneVector(). Returns the preset, the runner-up preset,
// and `amp` (channel, gain, tone knobs) or null when the preset's own amp
// explains the sound: on benchmark tuning data knob edits only helped when the
// distortion did not fit any preset.
export function chooseVoicing(vector, { clipRatio = 0, dry = false } = {}) {
  const limited = clipRatio > LIMITED;
  const used = vector.map((v, i) => v != null && !(limited && (i === BANDS || i === BANDS + 1)) ? i : -1).filter(i => i >= 0);
  const guitars = [false, true].map(open => {
    const noise = used.map(i => used.map(j => covariance(i, j, open)));
    return { noise, unlikely: unlikelihood(noise) };
  });
  // Clean read as Lead is the worst mistake, so Lead needs low peaks, and a
  // limiter hides whether the amp or the master lowered them.
  const noLead = limited || vector[BANDS] > UNDISTORTED_CREST_DB;
  const pick = values => used.map(i => values[i]);
  const target = pick(vector);
  const ranked = MODELS.filter(model => !(dry && model.group === "atmosphere")).map(model => {
    const { mean, amps } = SIGNATURES[model.id];
    const options = [null, ...AMPS].flatMap((amp, k) => {
      if (noLead && (amp ? amp[0] : model.ampChannel) === "Lead") return [];
      const rest = target.map((v, i) => v - mean[used[i]] - (amp ? amps[k - 1][used[i]] : 0));
      return guitars.map(({ noise, unlikely }) => ({ amp, rest, noise, score: unlikely(rest) + (amp ? AMP_COST : 0) }));
    });
    return { model, ...options.reduce((best, item) => item.score < best.score ? item : best) };
  }).sort((a, b) => a.score - b.score);
  const [best, second] = ranked;
  if (!best.amp) return { model: best.model, runnerUp: second.model, amp: null };
  const bandCount = used.filter(i => i < BANDS).length;
  const wanted = Array.from({ length: BANDS }, (_, i) => used.includes(i) ? best.rest[used.indexOf(i)] : null);
  const bandNoise = best.noise.slice(0, bandCount).map(row => row.slice(0, bandCount));
  const [channel, gain] = best.amp;
  return { model: best.model, runnerUp: second.model,
    amp: { channel, gain, ...fitToneStack(wanted, best.model.values.amp, v => solve(bandNoise, v)) } };
}
