import test from "node:test";
import assert from "node:assert/strict";
import { measure, THIRD_OCTAVE_HZ } from "../src/engine/measure.js";
import { mapFeaturesToRig } from "../src/engine/match.js";

// Synthetic guitar-like material only; no binary fixtures.
const SR = 48000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const et = (semi) => 82.41 * 2 ** (semi / 12);
const TRIADS = [[et(0), et(7), et(12), et(16)], [et(5), et(12), et(17), et(21)], [et(3), et(10), et(15), et(19)]];

// Decaying harmonic plucks (partials 1/k^1.6, higher partials die faster).
// `mute` stops each note abruptly after that many seconds.
function plucks({ seconds = 12, every = 1, tau = 0.6, notes = TRIADS, mute = null, seed = 1, sr = SR, jitterDb = 0 } = {}) {
  const x = new Float32Array(Math.round(seconds * sr));
  const r = rng(seed);
  let n = 0;
  for (let t0 = 0.05; t0 < seconds - 0.1; t0 += every, n += 1) {
    const amp = 0.3 * 10 ** (((r() * 2 - 1) * jitterDb) / 20);
    const chord = Array.isArray(notes[0]) ? notes[n % notes.length] : [notes[n % notes.length]];
    const start = Math.round(t0 * sr);
    const len = Math.round((mute ?? Math.min(every, 3)) * sr);
    for (const f0 of chord) {
      for (let k = 1; k * f0 < sr * 0.45 && k <= 30; k += 1) {
        const ph = r() * Math.PI * 2;
        const a = amp / k ** 1.6 / chord.length;
        const w = (2 * Math.PI * f0 * k) / sr;
        const tk = tau / (1 + 0.15 * k);
        for (let i = 0; i < len && start + i < x.length; i += 1) {
          const env = Math.exp(-i / sr / tk) * Math.min(1, i / (0.002 * sr));
          const fade = mute != null ? Math.min(1, (len - i) / (0.01 * sr)) : 1;
          x[start + i] += a * env * fade * Math.sin(w * i + ph);
        }
      }
    }
  }
  return x;
}

function biquad(x, type, fc, q = 0.707, sr = SR) {
  const w = (2 * Math.PI * fc) / sr;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al;
  const lp = type === "lp";
  const b0 = (lp ? (1 - c) / 2 : (1 + c) / 2) / a0;
  const b1 = (lp ? 1 - c : -(1 + c)) / a0;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - al) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

const cab = (x) => biquad(biquad(x, "hp", 90), "lp", 6500, 0.9);
const drive = (x, d) => (d <= 0 ? x : x.map((v) => Math.tanh(d * v)));
function normalize(x, peak = 0.9) {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  return x.map((v) => (v * peak) / (p || 1));
}
// Look-ahead peak limiter with heavy make-up gain: squashes dynamics without
// waveshaping the notes.
function limiter(x, pre, ceiling = 0.9, sr = SR) {
  const look = Math.round(0.005 * sr);
  const rel = Math.exp(-1 / (0.08 * sr));
  const y = new Float32Array(x.length);
  let g = 1;
  for (let i = 0; i < x.length; i += 1) {
    let p = 0;
    for (let k = i; k < Math.min(x.length, i + look); k += 8) p = Math.max(p, Math.abs(x[k] * pre));
    const want = p > ceiling ? ceiling / p : 1;
    g = want < g ? want : want + (g - want) * rel;
    y[i] = Math.max(-ceiling, Math.min(ceiling, x[i] * pre * g));
  }
  return y;
}
function echo(x, ms, gain, sr = SR) {
  const d = Math.round((ms * sr) / 1000);
  const y = Float32Array.from(x);
  for (let i = d; i < y.length; i += 1) y[i] += gain * x[i - d];
  return y;
}
// Echo shaped like Chain.h::processDelay: feedback repeats, one-pole high
// damping in the loop, tanh colour and slow wow (default Wow 30 = ±0.48 ms).
function tapeEcho(x, ms, fb, { damp = 4800, wowMs = 0.48, wowHz = 0.45, sr = SR } = {}) {
  const line = new Float32Array(x.length);
  const y = Float32Array.from(x);
  const a = 1 - Math.exp((-2 * Math.PI * damp) / sr);
  let lp = 0;
  for (let i = 0; i < x.length; i += 1) {
    const pos = i - (ms * sr) / 1000 - (wowMs * sr / 1000) * Math.sin((2 * Math.PI * wowHz * i) / sr);
    const p0 = Math.floor(pos);
    const fr = pos - p0;
    const tap = p0 >= 0 && p0 + 1 < i ? line[p0] * (1 - fr) + line[p0 + 1] * fr : 0;
    lp += a * (tap - lp);
    const wet = Math.tanh(1.15 * lp) / 1.15;
    line[i] = x[i] + wet * fb;
    y[i] += wet * fb;
  }
  return y;
}
function noiseTail(x, seconds, wet, sr = SR) {
  const r = rng(7);
  const L = Math.round(seconds * sr);
  const step = 24;
  const taps = [];
  let e = 0;
  for (let k = 1; k < L; k += step) {
    const v = (r() * 2 - 1) * Math.exp((-6.9 * k) / L);
    taps.push([k, v]);
    e += v * v * step;
  }
  const g = wet / Math.sqrt(e);
  const y = Float32Array.from(x);
  for (const [k, v] of taps) {
    const c = v * g * Math.sqrt(step);
    for (let i = 0; i + k < y.length; i += 1) y[i + k] += c * x[i];
  }
  return y;
}
const buf = (data, sr = SR) => ({ sampleRate: sr, length: data.length, numberOfChannels: 1, getChannelData: () => data });

const triads = plucks({ notes: TRIADS, every: 1, tau: 0.8 });
const driven = (d) => measure(buf(normalize(cab(drive(biquad(triads, "hp", 200, 0.6), d)))));

test("short and silent input keep their error codes", () => {
  assert.throws(() => measure(buf(new Float32Array(1000))), { code: "short" });
  assert.throws(() => measure(buf(new Float32Array(SR).fill(0.001))), { code: "silent" });
});

test("result keeps the legacy fields and adds the 1/3-octave spectrum", () => {
  const f = driven(0);
  for (const key of ["crestDb", "rmsDb", "peakDb", "centroidHz", "clipRatio", "noiseFloorDb", "stereoWidth", "delayStrength", "reverbAmount", "durationSec", "windowSec", "sampleRate"]) {
    assert.ok(Number.isFinite(f[key]), key);
  }
  assert.deepEqual(Object.keys(f.bands), ["bass", "lowMid", "mid", "highMid", "presence", "air"]);
  assert.equal(f.profile, false);
  assert.equal(f.spectrum.hz.length, THIRD_OCTAVE_HZ.length);
  assert.ok(f.spectrum.hz[0] >= 60 && f.spectrum.hz.at(-1) <= 13000);
  assert.ok(f.spectrum.db.every((v) => Number.isFinite(v)), "48 kHz covers every band");
  assert.ok(Number.isFinite(f.flatnessDb) && Number.isFinite(f.hfRatioDb));
});

test("crest falls as drive rises", () => {
  const values = [0, 4, 15, 40].map((d) => driven(d).crestDb);
  for (let i = 1; i < values.length; i += 1) assert.ok(values[i] <= values[i - 1] + 0.1, `monotonic ${values}`);
  assert.ok(values[0] - values.at(-1) > 3, `range ${values}`);
});

test("a hard-limited clean signal is marked as limited, not mapped to Lead", () => {
  const limited = measure(buf(limiter(cab(normalize(triads, 0.3)), 30)));
  assert.ok(limited.crestDb < 9, `limiter really squashed it: ${limited.crestDb}`);
  assert.ok(limited.clipRatio > 0.004, `clip ratio ${limited.clipRatio}`);
  assert.ok(driven(40).clipRatio < 0.004, "amp distortion is not mistaken for a limiter");
  assert.notEqual(mapFeaturesToRig(limited).rig.ampChannel, "Lead");
});

test("analysis rate: high-rate files are band-limited, not aliased", () => {
  // 96 kHz file with a strong 40 kHz tone: a naive decimator folds it to 8 kHz.
  const sr = 96000;
  const base = plucks({ sr, seconds: 6 });
  const x = base.map((v, i) => v + 0.2 * Math.sin((2 * Math.PI * 40000 * i) / sr));
  const ref = measure(buf(base, sr));
  const f = measure(buf(x, sr));
  assert.equal(f.analysisRate, 48000);
  const idx = THIRD_OCTAVE_HZ.findIndex((hz) => Math.abs(hz - 8000) < 300);
  assert.ok(Math.abs(f.spectrum.db[idx] - ref.spectrum.db[idx]) < 1.5, `8 kHz band moved ${ref.spectrum.db[idx]} -> ${f.spectrum.db[idx]}`);
});

test("silence between phrases is gated out of the spectrum and crest", () => {
  const phrase = plucks({ seconds: 4 });
  const gap = new Float32Array(SR * 6).map(() => 0);
  const withGaps = Float32Array.from([...phrase, ...gap, ...phrase, ...gap]);
  const a = measure(buf(phrase));
  const b = measure(buf(withGaps));
  assert.ok(Math.abs(a.crestDb - b.crestDb) < 1.5, `crest ${a.crestDb} vs ${b.crestDb}`);
  assert.ok(Math.abs(a.bands.mid - b.bands.mid) < 1);
});

test("long files are bounded to a 30 s window and stay fast", () => {
  const long = plucks({ seconds: 70, every: 0.8 });
  const t0 = Date.now();
  const f = measure(buf(long));
  assert.ok(f.windowSec <= 30.1, `window ${f.windowSec}`);
  assert.ok(Date.now() - t0 < 4000, "measure under 4 s");
});

const sparse = plucks({ notes: [110, 146.8, 196, 220], every: 1.6, tau: 0.25, seconds: 14 });

test("delay: dry playing does not trigger it", () => {
  assert.equal(measure(buf(cab(sparse))).delayLagMs, null);
  const eighths = plucks({ notes: [110, 146.8, 196, 220], every: 0.375, tau: 0.3, seconds: 12, jitterDb: 4, seed: 3 });
  const f = measure(buf(cab(eighths)));
  assert.equal(f.delayLagMs, null, `steady eighths read as ${f.delayLagMs} ms`);
  assert.ok(f.delayStrength <= 0.32);
  const steady = plucks({ notes: [110, 146.8], every: 0.375, tau: 0.3, seconds: 12 });
  assert.equal(measure(buf(cab(steady))).delayLagMs, null);
});

test("delay: a 375 ms echo is found with its repeat level", () => {
  const f = measure(buf(cab(echo(sparse, 375, 0.5))));
  assert.ok(f.delayLagMs != null && Math.abs(f.delayLagMs - 375) <= 10, `lag ${f.delayLagMs}`);
  assert.ok(f.delayStrength > 0.32);
  assert.ok(f.delayRepeatRatio > 0.3 && f.delayRepeatRatio < 0.85, `ratio ${f.delayRepeatRatio}`);
  const g = measure(buf(cab(echo(sparse, 250, 0.55))));
  assert.ok(g.delayLagMs != null && Math.abs(g.delayLagMs - 250) <= 10, `lag ${g.delayLagMs}`);
});

test("delay: damped, wow-modulated repeats like the chain's delay are found", () => {
  const clean = measure(buf(tapeEcho(cab(sparse), 375, 0.45)));
  assert.ok(clean.delayLagMs != null && Math.abs(clean.delayLagMs - 375) <= 10, `clean lag ${clean.delayLagMs}`);
  assert.ok(clean.delayRepeatRatio > 0.25 && clean.delayRepeatRatio < 0.8, `ratio ${clean.delayRepeatRatio}`);
  const dark = measure(buf(tapeEcho(cab(sparse), 480, 0.4, { damp: 3800 })));
  assert.ok(dark.delayLagMs != null && Math.abs(dark.delayLagMs - 480) <= 10, `dark lag ${dark.delayLagMs}`);
});

test("delay: stereo-width echoes (right tap later, as Stereo 68) are found", () => {
  // Chain.h: right tap = time + width * 9 ms and opposite wow; the mono sum
  // smears each repeat into two copies 6 ms apart.
  const dry = cab(sparse);
  const l = tapeEcho(dry, 536, 0.46, { damp: 4100 });
  const r = tapeEcho(dry, 536 + 0.68 * 9, 0.46, { damp: 4100, wowMs: -0.48 * 0.36 });
  const stereo = { sampleRate: SR, length: l.length, numberOfChannels: 2, getChannelData: (c) => (c ? r : l) };
  const f = measure(stereo);
  assert.ok(f.delayLagMs != null && Math.abs(f.delayLagMs - 536) <= 10, `stereo lag ${f.delayLagMs}`);
  assert.ok(f.delayRepeatRatio > 0.25 && f.delayRepeatRatio < 0.8, `ratio ${f.delayRepeatRatio}`);
  // Dry stereo playing (decorrelated noise-free copies) still reads dry.
  const wide = { sampleRate: SR, length: dry.length, numberOfChannels: 2, getChannelData: (c) => (c ? biquad(dry, "lp", 3000) : dry) };
  assert.equal(measure(wide).delayLagMs, null);
});

test("reverb: judged after note stops, not on sustained notes", () => {
  const muted = plucks({ notes: [110, 146.8, 196, 220], every: 1.2, tau: 0.6, mute: 0.5, seconds: 14 });
  const dry = measure(buf(cab(muted)));
  assert.ok(dry.reverbAmount < 0.15, `dry room ${dry.reverbAmount}`);
  const small = measure(buf(cab(noiseTail(muted, 1, 0.15))));
  const big = measure(buf(cab(noiseTail(muted, 1.8, 0.3))));
  assert.ok(small.reverbAmount > dry.reverbAmount);
  assert.ok(big.reverbAmount > 0.5 && big.reverbAmount > small.reverbAmount, `${small.reverbAmount} ${big.reverbAmount}`);
  assert.ok(big.reverbDecaySec > 0.9 && big.reverbDecaySec < 3, `decay ${big.reverbDecaySec}`);
  // Heavily driven, ringing chords: no stops, so no reverb evidence.
  assert.ok(driven(40).reverbAmount < 0.15);
});
