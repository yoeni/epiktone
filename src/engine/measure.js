import { clamp } from "./util.js";

// Reference measurement. Runs synchronously on the UI thread, so the analysed
// material is bounded: at most MAX_WINDOW_SEC of the most active audio at no
// more than MAX_RATE. Everything here describes the recording; nothing is
// derived from its loudness for monitoring (see match.js applyLevelCompensation).

const MAX_RATE = 48000;
const MAX_WINDOW_SEC = 30;
const ENV_HOP_SEC = 0.005;
const GATE_BELOW_ACTIVE_DB = 35;
const FLOOR_DB = -120;

// 1/3-octave centres 63 Hz ... 12.7 kHz (base-2, 1 kHz reference).
const THIRD_OCTAVE_HZ = Array.from({ length: 24 }, (_, i) => 1000 * 2 ** ((i - 12) / 3));

const LEGACY_BANDS = {
  bass: [80, 200],
  lowMid: [200, 500],
  mid: [500, 1500],
  highMid: [1500, 3200],
  presence: [3200, 6000],
  air: [6000, 7600]
};

// Rough long-term band-power shape of an electric guitar through a speaker
// cabinet. Deviations from this curve are what the tone stack and the cabinet
// high cut try to reproduce. It is a heuristic, not a measured average.
function templateDb(hz) {
  if (hz < 100) return -10 * Math.log2(100 / hz);
  if (hz <= 800) return 0;
  const at3k = -3 * Math.log2(3000 / 800);
  if (hz <= 3000) return -3 * Math.log2(hz / 800);
  const at55 = at3k - 8 * Math.log2(5500 / 3000);
  if (hz <= 5500) return at3k - 8 * Math.log2(hz / 3000);
  return at55 - 20 * Math.log2(hz / 5500);
}

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k += 1) {
        const j = i + k + half;
        const vRe = re[j] * wRe - im[j] * wIm;
        const vIm = re[j] * wIm + im[j] * wRe;
        re[j] = re[i + k] - vRe;
        im[j] = im[i + k] - vIm;
        re[i + k] += vRe;
        im[i + k] += vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }
}

// One channel recorded with inverted polarity cancels in a plain sum, so the
// right channel is flipped back when the two are clearly opposite.
function rightSign(buffer) {
  if (buffer.numberOfChannels !== 2) return 1;
  const l = buffer.getChannelData(0);
  const r = buffer.getChannelData(1);
  let both = 0;
  let left = 0;
  let right = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    both += l[i] * r[i];
    left += l[i] * l[i];
    right += r[i] * r[i];
  }
  return both < -0.5 * Math.sqrt(left * right) ? -1 : 1;
}

function mixMono(buffer) {
  const n = buffer.length;
  const channels = buffer.numberOfChannels;
  const sign = rightSign(buffer);
  const out = new Float32Array(n);
  for (let c = 0; c < channels; c += 1) {
    const data = buffer.getChannelData(c);
    const gain = c === 1 ? sign : 1;
    for (let i = 0; i < n; i += 1) out[i] += gain * data[i];
  }
  const scale = 1 / channels;
  for (let i = 0; i < n; i += 1) out[i] *= scale;
  return out;
}

function stereoWidth(buffer) {
  if (!buffer || buffer.numberOfChannels < 2) return 0;
  const n = buffer.length;
  const l = buffer.getChannelData(0);
  const r = buffer.getChannelData(1);
  let midE = 0;
  let sideE = 0;
  const step = Math.max(1, Math.floor(n / 200000));
  let count = 0;
  for (let i = 0; i < n; i += step) {
    const mid = (l[i] + r[i]) * 0.5;
    const side = (l[i] - r[i]) * 0.5;
    midE += mid * mid;
    sideE += side * side;
    count += 1;
  }
  return clamp(Math.sqrt(sideE / count) / (Math.sqrt(midE / count) + 1e-8), 0, 1);
}

function lowpassBiquad(fc, rate, q) {
  const w = (2 * Math.PI * fc) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cos) / 2) / a0,
    b1: (1 - cos) / a0,
    b2: ((1 - cos) / 2) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0
  };
}

// Box-average decimation to the analysis rate. Cheap and only used where a
// little aliasing does not matter (waveform alignment of echoes).
function decimate(input, factor, length) {
  if (factor === 1) return input;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let k = 0; k < factor; k += 1) sum += input[i * factor + k] ?? 0;
    out[i] = sum / factor;
  }
  return out;
}

// Integer-factor decimation behind an 8th-order Butterworth low-pass, so
// nothing above the new Nyquist folds into the measured bands.
function downsample(input, inRate) {
  if (inRate <= MAX_RATE + 1) return { x: input, rate: inRate };
  const factor = Math.ceil(inRate / MAX_RATE);
  const rate = inRate / factor;
  const fc = rate * 0.45;
  const sections = [0.5098, 0.6013, 0.9, 2.5629].map((q) => lowpassBiquad(fc, inRate, q));
  const out = new Float32Array(Math.floor(input.length / factor));
  const z = sections.map(() => [0, 0]);
  for (let i = 0, o = 0; i < input.length; i += 1) {
    let v = input[i];
    for (let s = 0; s < sections.length; s += 1) {
      const c = sections[s];
      const st = z[s];
      const y = c.b0 * v + st[0];
      st[0] = c.b1 * v - c.a1 * y + st[1];
      st[1] = c.b2 * v - c.a2 * y;
      v = y;
    }
    if (i % factor === 0 && o < out.length) out[o++] = v;
  }
  return { x: out, rate };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = clamp(Math.floor((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[idx];
}

function median(values) {
  if (!values.length) return null;
  return percentile(values.slice().sort((a, b) => a - b), 0.5);
}

function toDb(power) {
  return Math.max(FLOOR_DB, 10 * Math.log10(power + 1e-30));
}

// 10 ms RMS envelope on a 5 ms hop, in dB.
function envelopeDb(x, rate) {
  const hop = Math.max(1, Math.round(rate * ENV_HOP_SEC));
  const count = Math.floor(x.length / hop);
  const hopE = new Float64Array(count);
  for (let f = 0; f < count; f += 1) {
    let e = 0;
    const stop = (f + 1) * hop;
    for (let i = f * hop; i < stop; i += 1) e += x[i] * x[i];
    hopE[f] = e;
  }
  const env = new Float32Array(Math.max(0, count - 1));
  for (let f = 0; f < env.length; f += 1) env[f] = toDb((hopE[f] + hopE[f + 1]) / (2 * hop));
  return { env, hop };
}

// Pick the contiguous window (<= MAX_WINDOW_SEC) holding the most active frames.
function activeWindow(active, frames) {
  if (active.length <= frames) return [0, active.length];
  let sum = 0;
  for (let i = 0; i < frames; i += 1) sum += active[i];
  let best = sum;
  let start = 0;
  for (let i = frames; i < active.length; i += 1) {
    sum += active[i] - active[i - frames];
    if (sum > best) {
      best = sum;
      start = i - frames + 1;
    }
  }
  return [start, start + frames];
}

function detectOnsets(env, gateDb) {
  const onsets = [];
  let last = -1e9;
  for (let i = 3; i < env.length - 4; i += 1) {
    const rise = env[i] - env[i - 3];
    if (rise < 2) continue;
    let isPeak = true;
    for (let k = Math.max(3, i - 4); k <= i + 4; k += 1) {
      if (k !== i && env[k] - env[k - 3] > rise) { isPeak = false; break; }
    }
    if (!isPeak || i - last < 8) continue;
    let peakDb = -Infinity;
    for (let k = i; k <= Math.min(env.length - 1, i + 8); k += 1) peakDb = Math.max(peakDb, env[k]);
    if (peakDb < gateDb) continue;
    // Beating partials ripple inside a decaying note; a new note or echo
    // rises above everything of the previous ~60 ms.
    let before = -Infinity;
    for (let k = Math.max(0, i - 12); k <= i - 3; k += 1) before = Math.max(before, env[k]);
    if (peakDb - before < 1.5) continue;
    onsets.push({ t: i, amp: 10 ** (peakDb / 20) });
    last = i;
  }
  return onsets;
}

// Normalised correlation of x[a..a+w) with x[b..b+w), plus the projection
// gain of the second segment onto the first (the echo level).
function segmentMatch(x, a, b, w) {
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < w; i += 1) {
    const u = x[a + i];
    const v = x[b + i];
    xy += u * v;
    xx += u * u;
    yy += v * v;
  }
  return { ncc: xy / Math.sqrt(xx * yy + 1e-30), gain: xy / (xx + 1e-30) };
}

// Best sample offset within +-search of `centre` for the segment at `a`:
// a coarse pass every COPY_STEP samples, then every sample around the best.
// The correlation peak of band-limited guitar audio spans several samples.
const COPY_STEP = 3;
function bestCopy(x, a, centre, search, w) {
  let best = { ncc: -1, gain: 0, d: centre };
  if (a < 0) return best;
  const scan = (from, to, step) => {
    for (let d = from; d <= to; d += step) {
      if (a + d + w > x.length || d <= 0) continue;
      const m = segmentMatch(x, a, a + d, w);
      if (m.ncc > best.ncc) best = { ...m, d };
    }
  };
  scan(centre - search, centre + search, COPY_STEP);
  const coarse = best.d;
  scan(coarse - COPY_STEP + 1, coarse + COPY_STEP - 1, 1);
  return best;
}

// A delay leaves weaker copies of each note at a fixed lag. Step 1 (envelope):
// onsets followed by a weaker onset at the same spacing, not followed by a
// louder note on that grid. Step 2 (waveform): an echo is a sample-exact,
// scaled copy of the attack; a re-plucked note on the same grid is not (its
// best alignment wanders from note to note). Both must agree. Step 2 runs on
// each signal in `xs` and keeps the best (`measure` passes L and R when the
// mono sum smears a stereo delay's repeats).
function detectDelay(onsets, envLength, hopSec, xs, rate) {
  const none = { delayLagMs: null, delayStrength: 0, delayRepeatRatio: 0, delayFeedback: 0 };
  if (onsets.length < 4) return none;
  const minLag = Math.round(0.09 / hopSec);
  const maxLag = Math.round(0.8 / hopSec);
  const tol = 2;
  // Onsets are sorted by time: binary search the closest one within tol.
  const findAt = (t) => {
    let lo = 0;
    let hi = onsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (onsets[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    let best = -1;
    let bestD = tol + 1;
    for (let j = Math.max(0, lo - 1); j <= Math.min(onsets.length - 1, lo); j += 1) {
      const d = Math.abs(onsets[j].t - t);
      if (d < bestD) { bestD = d; best = j; }
    }
    return best;
  };
  const candidates = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const echoOf = new Array(onsets.length).fill(-1);
    const good = [];
    for (let k = 0; k < onsets.length; k += 1) {
      if (onsets[k].t + lag + tol >= envLength) continue;
      const j = findAt(onsets[k].t + lag);
      if (j < 0 || j === k) continue;
      // Up to ~1.1: an echo can add in phase with the still-ringing note.
      const r = onsets[j].amp / onsets[k].amp;
      if (r < 0.1 || r > 1.1) continue;
      const m = findAt(onsets[j].t + lag);
      if (m >= 0 && m !== j && onsets[m].amp > onsets[j].amp * 0.95 && onsets[m].amp > onsets[k].amp * 0.8) continue;
      echoOf[j] = k;
      good.push({ k, j });
    }
    if (good.length < 3) continue;
    const hasEcho = new Set(good.map((g) => g.k));
    let primaries = 0;
    for (let k = 0; k < onsets.length; k += 1) {
      if (onsets[k].t + lag + tol >= envLength) continue;
      if (echoOf[k] >= 0 && !hasEcho.has(k)) continue;
      primaries += 1;
    }
    const score = good.length / Math.max(1, primaries);
    // Dense playing and reverb hide most repeats under the next notes; six or
    // more clean pairs are enough to hand the lag to the waveform check.
    if (score >= 0.5 || (score >= 0.2 && good.length >= 6)) candidates.push({ lag, good, score });
  }
  if (!candidates.length) return none;
  none.hadCandidates = true;
  candidates.sort((p, q) => q.score * Math.min(1, q.good.length / 6) - p.score * Math.min(1, p.good.length / 6) || p.lag - q.lag);

  const w = Math.round(0.025 * rate);
  const search = Math.round(0.006 * rate);
  const pre = Math.round(0.003 * rate);
  // Wow/flutter moves each repeat by up to ~0.5 ms at the default setting;
  // re-plucked notes still scatter over the whole +-6 ms search.
  const exactTol = Math.max(1, Math.round(0.001 * rate));
  let winner = null;
  // Grid coincidences can outrank the true lag on the envelope; the waveform
  // check is what separates them, so it sees the ten best.
  for (const x of xs) for (const cand of candidates.slice(0, 10)) {
    const centre = Math.round(cand.lag * hopSec * rate);
    const matches = cand.good.slice(0, 24).map(({ k }) => {
      const a = Math.round(onsets[k].t * hopSec * rate) - pre;
      return { a, ...bestCopy(x, a, centre, search, w) };
    // Gain may pass 1 when the echo lands in phase with the ringing note.
    }).filter((m) => m.ncc >= 0.6 && m.gain > 0.08 && m.gain < 1.1);
    if (matches.length < 3) continue;
    const medD = median(matches.map((m) => m.d));
    const exact = matches.filter((m) => Math.abs(m.d - medD) <= exactTol);
    const fraction = exact.length / Math.min(cand.good.length, 24);
    if (exact.length < 3 || fraction < 0.6) continue;
    const rank = fraction * cand.score * Math.min(1, exact.length / 6);
    if (!winner || rank > winner.rank + 0.02) winner = { cand, exact, medD, rank, fraction, x };
  }
  if (!winner) return none;
  const { exact, medD, x } = winner;
  const ratio = median(exact.map((m) => m.gain));
  const second = exact
    .map((m) => (m.a + 2 * medD + w <= x.length ? segmentMatch(x, m.a, m.a + 2 * medD, w) : null))
    .filter((m) => m && m.ncc >= 0.4 && m.gain > 0)
    .map((m) => m.gain / Math.max(ratio, 1e-3));
  return {
    delayLagMs: Math.round((medD / rate) * 1000),
    delayStrength: clamp(0.35 + 0.65 * winner.fraction * Math.min(1, exact.length / 6), 0, 1),
    delayRepeatRatio: ratio,
    delayFeedback: second.length >= 2 ? clamp(median(second), 0, 0.9) : 0
  };
}

// Reverb is judged only after a note stops: the envelope falls fast (a mute,
// a release, a song gap) and what remains above the noise floor is the tail.
// Sustained or naturally decaying notes give no event and no reverb evidence.
function detectReverb(env, onsets, noiseFloorDb, gateDb, hopSec) {
  const tails = [];
  const decays = [];
  const after = Math.round(0.4 / hopSec);
  const t0 = Math.round(0.1 / hopSec);
  const t1 = Math.round(0.3 / hopSec);
  let last = -1e9;
  for (let i = 12; i + after < env.length; i += 1) {
    if (i - last < 20 || env[i - 1] - env[i + 4] < 4) continue;
    let ref = -Infinity;
    for (let k = Math.max(0, i - 12); k < i; k += 1) ref = Math.max(ref, env[k]);
    if (ref < gateDb + 10) continue;
    // A real stop stays down; beating partials bounce back within tens of ms.
    let rebound = -Infinity;
    for (let k = i + 4; k <= i + 16; k += 1) rebound = Math.max(rebound, env[k]);
    if (rebound > env[i + 4] + 3) continue;
    if (onsets.some((o) => o.t > i && o.t <= i + after)) continue;
    last = i;
    let sum = 0;
    for (let k = i + t0; k < i + t1; k += 1) sum += env[k];
    const tailDb = sum / (t1 - t0);
    if (tailDb - noiseFloorDb < 6) {
      // Fell into the floor: dry evidence only when the floor is real silence,
      // not merely the quietest playing of a continuous part.
      if (ref - noiseFloorDb >= 40) tails.push(Math.min(-40, noiseFloorDb - ref));
      continue;
    }
    let early = 0;
    let late = 0;
    const half = Math.round(0.1 / hopSec);
    for (let k = 0; k < half; k += 1) {
      early += env[i + t0 + k];
      late += env[i + after - half + k];
    }
    const slopePerSec = ((early - late) / half) / (0.4 - 0.1 - 0.1);
    // A loud "tail" that barely decays (RT60 > 6 s) is a note still ringing
    // (let-ring chord, sustain), not the reverb of a stopped note.
    if (tailDb - ref > -14 && slopePerSec < 10) continue;
    tails.push(tailDb - ref);
    if (slopePerSec > 1 && late / half - noiseFloorDb > 6) decays.push(clamp(60 / slopePerSec, 0.3, 10));
  }
  if (tails.length < 3) return { reverbAmount: 0, reverbEvents: tails.length, reverbDecaySec: null, reverbTailDb: null };
  const tail = median(tails);
  // Few stops are weak evidence: full weight from 6 events.
  const evidence = clamp((tails.length - 2) / 4, 0, 1);
  return {
    reverbAmount: clamp((tail + 36) / 26, 0, 1) * evidence,
    reverbEvents: tails.length,
    reverbDecaySec: decays.length ? median(decays) : null,
    reverbTailDb: tail
  };
}

function shortError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function measure(audioBuffer) {
  const srcRate = audioBuffer.sampleRate;
  const durationSec = audioBuffer.length / srcRate;
  if (durationSec < 0.35) throw shortError("short");
  const monoFull = mixMono(audioBuffer);
  let fullPeak = 0;
  for (let i = 0; i < monoFull.length; i += 1) {
    const a = Math.abs(monoFull[i]);
    if (a > fullPeak) fullPeak = a;
  }
  if (fullPeak < 0.008) throw shortError("silent");

  const width = stereoWidth(audioBuffer);
  const { env: envFull, hop } = envelopeDb(monoFull, srcRate);
  const hopSec = hop / srcRate;

  // Activity gate: frames more than GATE_BELOW_ACTIVE_DB under the active
  // (95th percentile) level are silence or bleed and are left out.
  const audible = Array.from(envFull).filter((v) => v > FLOOR_DB + 1).sort((a, b) => a - b);
  const activeDb = percentile(audible, 0.95);
  const gateDb = Math.max(activeDb - GATE_BELOW_ACTIVE_DB, -80);
  const activeFlags = new Uint8Array(envFull.length);
  for (let i = 0; i < envFull.length; i += 1) activeFlags[i] = envFull[i] >= gateDb ? 1 : 0;
  const [w0, w1] = activeWindow(activeFlags, Math.round(MAX_WINDOW_SEC / hopSec));
  const env = envFull.subarray(w0, w1);
  let activeFrames = 0;
  for (let i = w0; i < w1; i += 1) activeFrames += activeFlags[i];

  // Only the chosen window is resampled, so long files stay cheap.
  const s0 = w0 * hop;
  const s1 = Math.min(monoFull.length, (w1 + 1) * hop);
  const { x: slice, rate } = downsample(monoFull.subarray(s0, s1), srcRate);

  const n = slice.length;

  const fftSize = rate >= 32000 ? 4096 : 2048;
  const fftHop = fftSize / 2;
  const half = fftSize / 2;
  const binHz = rate / fftSize;
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const acc = new Float64Array(half);
  const window = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i += 1) window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  const top = Math.min(6000, rate * 0.45);
  const flatLo = Math.ceil(250 / binHz);
  const flatHi = Math.floor(top / binHz);
  const reach = Math.max(2, Math.round(60 / binHz));
  const logP = new Float64Array(half);
  const fundLo = Math.ceil(100 / binHz);
  const fundHi = Math.floor(700 / binHz);
  const hfLo = Math.ceil(2000 / binHz);
  const hfHi = Math.floor(top / binHz);
  const flatness = [];
  const hfRatio = [];
  const waveCrest = [];
  const framePeaks = [];
  let gatedSq = 0;
  let gatedCount = 0;
  let frames = 0;
  let windowPeak = 0;
  for (let i = 0; i < n; i += 1) windowPeak = Math.max(windowPeak, Math.abs(slice[i]));
  const clipThr = windowPeak * 0.98;
  let clip = 0;

  for (let start = 0; start + fftSize <= n; start += fftHop) {
    let e = 0;
    let pk = 0;
    for (let i = 0; i < fftSize; i += 1) {
      const s = slice[start + i];
      e += s * s;
      const a = Math.abs(s);
      if (a > pk) pk = a;
    }
    const ms = e / fftSize;
    if (toDb(ms) < gateDb) continue;
    // Count each sample once even though frames overlap by half.
    for (let i = start === 0 ? 0 : half; i < fftSize; i += 1) {
      const s = slice[start + i];
      gatedSq += s * s;
      gatedCount += 1;
      if (Math.abs(s) >= clipThr) clip += 1;
    }
    framePeaks.push(pk);
    waveCrest.push(20 * Math.log10((pk + 1e-12) / Math.sqrt(ms + 1e-24)));
    for (let i = 0; i < fftSize; i += 1) {
      re[i] = slice[start + i] * window[i];
      im[i] = 0;
    }
    fftInPlace(re, im);
    let fund = 0;
    let hf = 0;
    let maxP = 0;
    for (let bin = 1; bin < half; bin += 1) {
      const p = re[bin] * re[bin] + im[bin] * im[bin];
      re[bin] = p;
      acc[bin] += p;
      if (bin >= flatLo && bin <= flatHi && p > maxP) maxP = p;
      if (bin >= fundLo && bin <= fundHi) fund += p;
      if (bin >= hfLo && bin <= hfHi) hf += p;
    }
    // Local flatness: how far each bin sits under the strongest bin within
    // +-60 Hz, averaged in dB (capped at -40 dB, floored 60 dB under the frame
    // maximum). Clean notes leave deep gaps between harmonics; distortion and
    // intermodulation fill them. Unlike a broadband flatness this ignores the
    // spectral tilt, so EQ and the cabinet do not decide it.
    const floorP = maxP * 1e-6;
    for (let bin = flatLo; bin <= flatHi; bin += 1) logP[bin] = 10 * Math.log10(Math.max(re[bin], floorP) + 1e-30);
    let valley = 0;
    for (let bin = flatLo + reach; bin <= flatHi - reach; bin += 1) {
      let localMax = -Infinity;
      for (let k = bin - reach; k <= bin + reach; k += 1) if (logP[k] > localMax) localMax = logP[k];
      valley += Math.max(-40, logP[bin] - localMax);
    }
    const count = flatHi - flatLo - 2 * reach + 1;
    if (count > 0 && maxP > 0) flatness.push(valley / count);
    if (fund > 0 && hfHi > hfLo) hfRatio.push(10 * Math.log10((hf + 1e-20) / fund));
    frames += 1;
  }
  if (!frames) throw shortError("short");

  // Band power per 1/3 octave, then deviation from the guitar template with the
  // 100 Hz - 5 kHz mean removed. Bands past 0.47 x rate are unknown (null).
  const bandDb = THIRD_OCTAVE_HZ.map((hz) => {
    const lo = hz * 2 ** (-1 / 6);
    const hi = hz * 2 ** (1 / 6);
    if (hi > rate * 0.47) return null;
    let p = 0;
    const b0 = Math.max(1, Math.ceil(lo / binHz));
    const b1 = Math.min(half - 1, Math.floor(hi / binHz));
    if (b1 < b0) {
      const b = Math.max(1, Math.round(hz / binHz));
      p = acc[b];
    } else {
      for (let b = b0; b <= b1; b += 1) p += acc[b];
    }
    return toDb(p / frames);
  });
  const dev = bandDb.map((db, i) => (db == null ? null : db - templateDb(THIRD_OCTAVE_HZ[i])));
  const core = dev.filter((v, i) => v != null && THIRD_OCTAVE_HZ[i] >= 100 && THIRD_OCTAVE_HZ[i] <= 5000);
  const coreMean = core.reduce((s, v) => s + v, 0) / Math.max(1, core.length);
  const spectrumDb = dev.map((v) => (v == null ? null : Math.round((v - coreMean) * 10) / 10));

  const legacy = {};
  Object.keys(LEGACY_BANDS).forEach((name) => {
    const [lo, hi] = LEGACY_BANDS[name];
    const vals = spectrumDb.filter((v, i) => v != null && THIRD_OCTAVE_HZ[i] >= lo && THIRD_OCTAVE_HZ[i] < hi);
    legacy[name] = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
  });
  const legacyMean = Object.values(legacy).reduce((s, v) => s + v, 0) / Object.keys(legacy).length;
  const bands = {};
  Object.keys(legacy).forEach((name) => { bands[name] = Math.round((legacy[name] - legacyMean) * 100) / 100; });

  let magSum = 0;
  let centSum = 0;
  const cLo = Math.ceil(60 / binHz);
  const cHi = Math.min(half - 1, Math.floor(Math.min(12000, rate * 0.47) / binHz));
  for (let bin = cLo; bin <= cHi; bin += 1) {
    const mag = Math.sqrt(acc[bin] / frames);
    magSum += mag;
    centSum += bin * binHz * mag;
  }
  const centroidHz = magSum > 0 ? centSum / magSum : 0;

  const gatedRms = Math.sqrt(gatedSq / Math.max(1, gatedCount));
  const peakRef = percentile(framePeaks.slice().sort((a, b) => a - b), 0.95);
  const crestDb = 20 * Math.log10((peakRef + 1e-9) / (gatedRms + 1e-9));
  const rmsDb = 20 * Math.log10(gatedRms + 1e-9);
  const peakDb = 20 * Math.log10(windowPeak + 1e-9);

  const envSorted = Array.from(env).sort((a, b) => a - b);
  const noiseFloorDb = Math.max(-96, percentile(envSorted, 0.1));

  const onsets = detectOnsets(env, gateDb);
  let delay = detectDelay(onsets, env.length, hopSec, [slice], rate);
  // A stereo delay taps the sides at different times. The per-side search
  // costs a resample and a delay search each, so it runs only when the mono
  // sum shows no delay.
  if (delay.hadCandidates && audioBuffer.numberOfChannels >= 2 && width > 0.02) {
    const sides = [0, 1].map((c) => decimate(audioBuffer.getChannelData(c).subarray(s0, s1), srcRate / rate, slice.length));
    delay = detectDelay(onsets, env.length, hopSec, sides, rate);
  }
  const reverb = detectReverb(env, onsets, noiseFloorDb, gateDb, hopSec);

  return {
    crestDb,
    rmsDb,
    peakDb,
    centroidHz,
    clipRatio: clip / Math.max(1, gatedCount),
    noiseFloorDb,
    bands,
    spectrum: { hz: THIRD_OCTAVE_HZ.map((hz) => Math.round(hz)), db: spectrumDb },
    flatnessDb: median(flatness),
    hfRatioDb: median(hfRatio),
    waveCrestDb: median(waveCrest),
    stereoWidth: width,
    delayLagMs: delay.delayLagMs,
    delayStrength: delay.delayStrength,
    delayRepeatRatio: delay.delayRepeatRatio,
    delayFeedback: delay.delayFeedback,
    reverbAmount: reverb.reverbAmount,
    reverbEvents: reverb.reverbEvents,
    reverbDecaySec: reverb.reverbDecaySec,
    reverbTailDb: reverb.reverbTailDb,
    onsetCount: onsets.length,
    activeSec: activeFrames * hopSec,
    durationSec,
    windowSec: n / rate,
    windowOffsetSec: s0 / srcRate,
    analysisRate: rate,
    sampleRate: srcRate,
    profile: false
  };
}

function errorCode(err) {
  const known = ["short", "silent", "big", "helper", "analyzerMissing", "analyzerTimeout", "analyzerCrashed", "demucsMissing", "stemWeak", "stemMissing", "demucs"];
  if (err && known.includes(err.code)) return err.code;
  return "decode";
}

export { measure, errorCode, THIRD_OCTAVE_HZ, templateDb, activeWindow, lowpassBiquad, median, percentile, MAX_WINDOW_SEC, fftInPlace, mixMono, downsample };
