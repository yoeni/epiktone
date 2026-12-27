// Matcher for "play the riff". Contract: docs/agents/analysis.md, section
// "Play the same riff". The take is found inside the reference first, so both
// spectra come from the same notes; what is left is the tone.
import { downsample, fftInPlace, mixMono } from "./measure.js";
import { clamp } from "./util.js";

export const riffMatcherReady = true;

const SIZE = 8192;
const HOP_SEC = 0.085;
const ACTIVE_DB = 35;
// Semitones 131 Hz - 2.6 kHz: harmonics stay separable, cabinets pass them.
const LOW_NOTE = 48;
const NOTES = 53;
const BAND_HZ = Array.from({ length: 24 }, (_, i) => 1000 * 2 ** ((i - 12) / 3));
const SEGMENT = 48;
const SHUFFLES = 6;
// Cost of leaving a steady tempo; a wrong riff has to bend time to fit.
const BEND = 0.15;

const db = power => 10 * Math.log10(power + 1e-20);
const mean = list => list.reduce((sum, v) => sum + v, 0) / (list.length || 1);

// Lets the page paint between slices of long work.
function breather() {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 25) return;
    await new Promise(done => setTimeout(done));
    last = performance.now();
  };
}

const HANN = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));

// First and last FFT bin of `octaves` wide bands; null above the sample rate.
function bandBins(hz, octaves, rate) {
  const bin = rate / SIZE;
  return hz.map(centre => {
    const first = Math.ceil(centre * 2 ** (-octaves / 2) / bin), last = Math.floor(centre * 2 ** (octaves / 2) / bin);
    if (last >= SIZE / 2) return null;
    return first <= last ? [first, last] : [Math.round(centre / bin), Math.round(centre / bin)];
  });
}

// Mono at 48 kHz or less. The page decodes at the output device's rate, often
// 96 kHz, and a whole song in one go would freeze it.
async function mono(buffer, breathe) {
  const inRate = buffer.sampleRate, block = 10 * Math.ceil(inRate), settle = 4800;
  let x = null, rate = 0;
  for (let at = 0; at < buffer.length; at += block) {
    const from = Math.max(0, at - settle), to = Math.min(buffer.length, at + block);
    const part = downsample(mixMono({ length: to - from, numberOfChannels: buffer.numberOfChannels,
      getChannelData: c => buffer.getChannelData(c).subarray(from, to) }), inRate);
    const factor = Math.round(inRate / part.rate);
    rate = part.rate;
    x ??= new Float32Array(Math.floor(buffer.length / factor));
    x.set(part.x.subarray((at - from) / factor, (at - from) / factor + x.length - at / factor), at / factor);
    await breathe();
  }
  return { x, rate };
}

// Per frame: 1/3-octave powers, total power, and a picture of the notes that
// ignores the tone (semitone levels against their neighbourhood).
async function analyse(buffer, breathe) {
  const { x, rate } = await mono(buffer, breathe);
  const hop = Math.round(HOP_SEC * rate);
  const count = Math.max(1, Math.floor((x.length - SIZE) / hop) + 1);
  const thirds = bandBins(BAND_HZ, 1 / 3, rate);
  const semitones = bandBins(Array.from({ length: NOTES }, (_, i) => 440 * 2 ** ((i + LOW_NOTE - 69) / 12)), 1 / 12, rate);
  const frames = [];
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), power = new Float64Array(SIZE / 2);
  const sums = list => list.map(bins => {
    if (!bins) return null;
    let sum = 0;
    for (let k = bins[0]; k <= bins[1]; k += 1) sum += power[k];
    return sum;
  });
  for (let f = 0; f < count; f += 2) {
    const both = f + 1 < count;
    for (let i = 0; i < SIZE; i += 1) {
      re[i] = HANN[i] * (x[f * hop + i] || 0);
      im[i] = both ? HANN[i] * (x[(f + 1) * hop + i] || 0) : 0;
    }
    fftInPlace(re, im);
    // Two real frames share one complex transform.
    for (const second of both ? [false, true] : [false]) {
      for (let k = 1; k < SIZE / 2; k += 1) {
        const m = SIZE - k;
        const a = second ? im[k] + im[m] : re[k] + re[m];
        const b = second ? re[m] - re[k] : im[k] - im[m];
        power[k] = (a * a + b * b) / 4;
      }
      const bands = sums(thirds);
      const levels = sums(semitones).map((p, i) => db(p / (semitones[i][1] - semitones[i][0] + 1)));
      frames.push({ bands, total: bands.reduce((sum, v) => sum + (v || 0), 0), levels });
    }
    await breathe();
  }
  const loud = frames.map(frame => frame.total).sort((a, b) => a - b)[Math.floor((frames.length - 1) * 0.95)];
  for (const frame of frames) {
    frame.active = frame.total > loud * 10 ** (-ACTIVE_DB / 10);
    frame.notes = frame.active ? noteShape(frame.levels) : null;
  }
  return frames;
}

function noteShape(levels) {
  const shape = levels.map((v, i) => clamp(v - mean(levels.slice(Math.max(0, i - 6), i + 7)), 0, 20));
  const norm = Math.hypot(...shape);
  return norm > 1 ? Float32Array.from(shape, v => v / norm) : null;
}

// How unlike two frames sound: 0 same notes, 1 none in common.
function distance(a, b) {
  // A pause filled by the other side's reverb or noise says little.
  if (!a || !b) return a === b ? 0.3 : 0.5;
  let sum = 0;
  for (let i = 0; i < NOTES; i += 1) sum += a[i] * b[i];
  return 1 - sum;
}

// Cheapest place for `take` in `reference`, at half to double tempo. `table`
// holds distances per take frame, so reordered takes cost no new ones.
function locate(order, table, m, wantPath) {
  const n = order.length;
  const wide = m + 2;
  const costs = new Float32Array(wide * n).fill(1e9);
  const steps = wantPath ? new Uint8Array(wide * n) : null;
  for (let i = 0; i < n; i += 1) {
    const here = table[order[i]], before = i > 0 && table[order[i - 1]];
    for (let j = 0, at = i * wide + 2; j < m; j += 1, at += 1) {
      if (!i) { costs[at] = here[j]; continue; }
      let best = costs[at - wide - 1], step = 1;
      if (costs[at - wide - 2] + BEND < best) { best = costs[at - wide - 2] + BEND; step = 2; }
      if (i > 1) {
        const pair = costs[at - 2 * wide - 1] + before[j] + BEND;
        if (pair < best) { best = pair; step = 3; }
      }
      costs[at] = best + here[j];
      if (steps) steps[at] = step;
    }
  }
  const row = (n - 1) * wide + 2;
  let end = 0;
  for (let j = 1; j < m; j += 1) if (costs[row + j] < costs[row + end]) end = j;
  const pairs = [];
  if (wantPath) for (let i = n - 1, j = end; i >= 0 && j >= 0;) {
    const step = steps[i * wide + j + 2];
    pairs.push([i, j]);
    if (step === 3) pairs.push([i - 1, j]);
    i -= step === 3 ? 2 : 1;
    j -= step === 2 ? 2 : 1;
  }
  return { cost: costs[row + end] / n, pairs };
}

// The same notes in another order: what another riff in the same key costs.
function shuffled(n, round) {
  const size = 5 + round % 3;
  const chunks = [];
  for (let i = 0; i < n; i += size) chunks.push(Array.from({ length: Math.min(size, n - i) }, (_, k) => i + k));
  let seed = 7919 * (round + 1);
  for (let i = chunks.length - 1; i > 0; i -= 1) {
    seed = (seed * 48271) % 2147483647;
    const j = seed % (i + 1);
    [chunks[i], chunks[j]] = [chunks[j], chunks[i]];
  }
  return chunks.flat();
}

// The whole take decides whether it is the same riff. For the spectra each few
// seconds are searched on their own, so that a repeated or partly different
// performance still lines up where it can.
async function align(reference, take, breathe) {
  const first = Math.max(0, take.findIndex(frame => frame.active));
  const played = take.slice(first, take.findLastIndex(frame => frame.active) + 1);
  const table = [];
  for (const frame of played) {
    table.push(Float32Array.from(reference, other => distance(frame.notes, other.notes)));
    await breathe();
  }
  const order = table.map((_, i) => i);
  const { cost } = locate(order, table, reference.length, false);
  const others = [];
  for (let round = 0; round < SHUFFLES; round += 1) {
    others.push(locate(shuffled(order.length, round), table, reference.length, false).cost);
    await breathe();
  }
  const count = Math.max(1, Math.round(order.length / SEGMENT));
  const segments = [];
  for (let s = 0; s < count; s += 1) {
    const from = Math.round(s * order.length / count), to = Math.round((s + 1) * order.length / count);
    const found = locate(order.slice(from, to), table, reference.length, true);
    segments.push({ cost: found.cost, pairs: found.pairs.map(([i, j]) => [i + from + first, j]) });
    await breathe();
  }
  return { cost, chance: mean(others), segments };
}

// Accepting a wrong riff is worse than asking once more, so "same" needs both
// a close fit and a fit that the same notes in another order do not reach.
// Limits come from the benchmark's tuning takes (scripts/tone/riffs.mjs).
function judge({ cost, chance }) {
  const verdict = cost < 0.24 && cost < 0.62 * chance && cost < chance - 0.06 ? "same"
    : cost > 0.33 && cost > 0.75 * chance ? "different" : "unsure";
  return { verdict, similarity: clamp(1 - (cost - 0.06) / 0.54, 0, 1) };
}

const MAX_EQ_DB = 6;
const TAPS = 2048;
const FIR_SIZE = 16384;

// Level per band over `picked` frames, in dB; null without evidence: above the
// sample rate, far below the loudest band, or no louder than in the pauses.
function levels(frames, picked) {
  const quietest = frames.map(frame => frame.total).sort((x, y) => x - y)[Math.floor(frames.length * 0.05)];
  const quiet = frames.filter(frame => frame.total <= quietest);
  const loudness = mean(picked.map(frame => frame.total));
  const pauses = mean(quiet.map(frame => frame.total)) < loudness * 0.01;
  const out = BAND_HZ.map((_, i) => frames[0].bands[i] == null ? null : mean(picked.map(frame => frame.bands[i])));
  const top = Math.max(...out.filter(v => v != null));
  return out.map((v, i) => v == null || v < top * 1e-5 ||
    (pauses && v < 4 * mean(quiet.map(frame => frame.bands[i]))) ? null : db(v));
}

// Third-octave difference in dB without its mean; null where either is silent.
function gap(reference, take) {
  const diff = reference.map((v, i) => v == null || take[i] == null ? null : v - take[i]);
  const known = diff.filter(v => v != null);
  return known.length < 6 ? BAND_HZ.map(() => null) : diff.map(v => v == null ? null : v - mean(known));
}

const errorOf = diff => {
  const known = diff.filter(v => v != null);
  return mean(known.map(Math.abs));
};

export function picks({ a, b, segments }) {
  const pairs = segments.filter(item => item.cost < 0.35).flatMap(item => item.pairs)
    .filter(([i, j]) => b[i].notes && a[j].notes && distance(b[i].notes, a[j].notes) < 0.6);
  if (pairs.length < 24) return { a: a.filter(frame => frame.active), b: b.filter(frame => frame.active) };
  return { a: pairs.map(([, j]) => a[j]), b: pairs.map(([i]) => b[i]), pairs };
}

function gainsFrom(diff) {
  const at = i => diff[Math.min(diff.length - 1, Math.max(0, i))];
  return diff.map((v, i) => {
    if (v == null) return 0;
    const near = [[at(i - 1), 1], [v, 2], [at(i + 1), 1]].filter(([x]) => x != null);
    return clamp(near.reduce((sum, [x, w]) => sum + x * w, 0) / near.reduce((sum, [, w]) => sum + w, 0), -MAX_EQ_DB, MAX_EQ_DB);
  });
}

// Minimum-phase filter through the folded cepstrum.
export function minimumPhase(gains, rate) {
  const n = FIR_SIZE;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k <= n / 2; k += 1) {
    const place = clamp(Math.log2(Math.max(1, k) * rate / n / BAND_HZ[0]) * 3, 0, BAND_HZ.length - 1);
    const i = Math.min(BAND_HZ.length - 2, Math.floor(place));
    const gain = gains[i] + (gains[i + 1] - gains[i]) * (place - i);
    re[k] = re[(n - k) % n] = gain * Math.LN10 / 20;
  }
  fftInPlace(re, im); // real and even, so forward and inverse agree up to 1/n
  for (let k = 0; k < n; k += 1) {
    re[k] *= (k === 0 || k === n / 2 ? 1 : k < n / 2 ? 2 : 0) / n;
    im[k] = 0;
  }
  fftInPlace(re, im);
  for (let k = 0; k < n; k += 1) {
    const size = Math.exp(re[k]);
    re[k] = size * Math.cos(im[k]);
    im[k] = -size * Math.sin(im[k]); // conjugate: the next transform inverts
  }
  fftInPlace(re, im);
  const fade = TAPS / 4;
  return Float32Array.from({ length: TAPS }, (_, i) =>
    re[i] / n * (i < TAPS - fade ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (i - TAPS + fade) / fade)));
}

export function correction(found, firRate) {
  const chosen = picks(found);
  const diff = gap(levels(found.a, chosen.a), levels(found.b, chosen.b));
  const gains = gainsFrom(diff);
  return { errorDb: errorOf(diff), gainsDb: BAND_HZ.map((hz, i) => ({ hz, db: gains[i] })), fir: minimumPhase(gains, firRate) };
}

const known = new WeakMap();

// Reference and first render are compared twice; the search runs once.
async function search(reference, take) {
  const last = known.get(take);
  if (last?.reference === reference) return last;
  const breathe = breather();
  const a = await analyse(reference, breathe), b = await analyse(take, breathe);
  const found = { reference, a, b, ...await align(a, b, breathe) };
  known.set(take, found);
  return found;
}

export async function matchRiff({ reference, wet, firRate }) {
  const found = await search(reference, wet);
  return { ...judge(found), cost: found.cost, chance: found.chance, ...correction(found, firRate) };
}

export async function compareRiff({ reference, before, after }) {
  const found = await search(reference, before);
  const chosen = picks(found);
  const later = await analyse(after, breather());
  const same = new Map(found.b.map((frame, i) => [frame, later[i]]));
  const target = levels(found.a, chosen.a);
  const loudness = frames => db(mean(frames.map(frame => frame.total)));
  const moved = chosen.b.map(frame => same.get(frame)).filter(Boolean);
  return { beforeDb: errorOf(gap(target, levels(found.b, chosen.b))), afterDb: errorOf(gap(target, levels(later, moved))),
    levelDb: loudness(chosen.b) - loudness(moved) };
}
