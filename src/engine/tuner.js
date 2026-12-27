import { STRINGS } from "../catalog/strings.js";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MIN_RMS = 0.003;
// Cover the widest open-string midpoint (250 cents), then fall back to chromatic.
const STRING_RANGE = 260;
const HYSTERESIS = 15;

// Fixed comparison length avoids favouring long lags. Keep this in sync with Chain.h.
export function detectPitch(samples, rate) {
  const stride = Math.max(1, Math.ceil(rate / 24000));
  const size = Math.floor(samples.length / stride);
  const signal = new Float32Array(size);
  let sum = 0;
  let energy = 0;
  for (let i = 0; i < size; i++) {
    let value = 0;
    for (let j = 0; j < stride; j++) value += samples[i * stride + j];
    value /= stride;
    signal[i] = value;
    sum += value;
    energy += value * value;
  }
  const rms = Math.sqrt(Math.max(0, energy / size - (sum / size) ** 2));
  const sr = rate / stride;
  const max = Math.min(Math.ceil(sr / 45), Math.floor(size / 2) - 1);
  if (!(rms >= MIN_RMS) || max < 3) return { rms, freq: null };
  const diff = new Float32Array(max + 1);
  diff[0] = 1;
  let total = 0;
  for (let lag = 1; lag <= max; lag++) {
    let error = 0;
    for (let i = 0; i < size - max; i++) {
      const d = signal[i] - signal[i + lag];
      error += d * d;
    }
    total += error;
    diff[lag] = total > 0 ? error * lag / total : 1;
  }
  for (let lag = Math.max(2, Math.floor(sr / 1100)); lag < max; lag++) {
    const a = diff[lag - 1], b = diff[lag], c = diff[lag + 1];
    if (b >= 0.16 || b >= a || b > c) continue;
    const offset = (a - c) / (2 * (a - 2 * b + c));
    return { rms, freq: sr / (lag + offset) };
  }
  return { rms, freq: null };
}

function nearestString(freq, previous) {
  let nearest = null;
  let distance = Infinity;
  for (const string of STRINGS) {
    const cents = Math.abs(1200 * Math.log2(freq / string.f));
    if (cents < distance) {
      nearest = string;
      distance = cents;
    }
  }
  // Across a midpoint, moving one cent changes the distance difference by two.
  if (previous && distance <= STRING_RANGE + HYSTERESIS &&
      Math.abs(1200 * Math.log2(freq / previous.f)) <= distance + 2 * HYSTERESIS) {
    return previous;
  }
  return distance <= STRING_RANGE ? nearest : null;
}

// Smooth the measured pitch, never the target. A string change needs no new audio.
export function createPitchTracker() {
  let recent = [];
  let lastTime = -Infinity;
  let freq = null;
  let autoString = null;
  return function track(frame, now = performance.now()) {
    const { freq: raw, rms } = frame;
    const valid = rms >= MIN_RMS && raw > 0 && Number.isFinite(raw);
    if (now - lastTime > 180) {
      recent = [];
      freq = null;
      autoString = null;
    }
    if (valid) {
      lastTime = now;
      recent.push(raw);
      if (recent.length > 3) recent.shift();
      const median = recent.length === 3 ? [...recent].sort((a, b) => a - b)[1] : recent[0];
      freq = !freq || Math.abs(Math.log2(median / freq)) > 0.05 ? median : freq + (median - freq) * 0.45;
    }
    const status = !freq ? (rms >= MIN_RMS ? "unclear" : rms > 0.0003 ? "weak" : "noSignal")
      : freq < 65 ? "low" : freq > 520 ? "high" : "ok";
    autoString = status === "ok" ? nearestString(freq, autoString) : null;
    return { rms, freq: status === "ok" ? freq : null, status, autoString };
  };
}

export function targetReading(frame, target) {
  if (!frame?.freq) return frame;
  const midi = Math.round(69 + 12 * Math.log2(frame.freq / 440));
  const note = `${NOTES[midi % 12]}${Math.floor(midi / 12) - 1}`;
  const { autoString = nearestString(frame.freq) } = frame;
  const reference = target ?? autoString ?? { n: note, f: 440 * 2 ** ((midi - 69) / 12) };
  const cents = 1200 * Math.log2(frame.freq / reference.f);
  return { ...frame, note, cents, target: reference };
}
