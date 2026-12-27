import { activeWindow, lowpassBiquad, median, MAX_WINDOW_SEC, percentile } from "./measure.js";

// A song is cut to the part worth splitting: Demucs then works for seconds, not
// minutes, and any format the browser can decode is accepted. measure() uses at
// most MAX_WINDOW_SEC as well and picks its window with the same activeWindow().
//
// The two windows can still differ. measure() counts active frames of the guitar
// alone; here only the mix is known, and in a mix almost every frame is active.
// So this scores the level that *lasts* between 200 Hz and 3 kHz: a running
// median drops drum hits and the low cut drops bass and kick. It cannot tell a
// guitar from a voice or keyboard, so a song whose guitar plays alone in a quiet
// part may be better served by a file cut to that part.

const HOP_SEC = 0.05;
const HOLD_HOPS = 4; // median over 9 hops (450 ms), longer than a drum hit
const RANGE_DB = 35;
const LOW_HZ = 200;
const HIGH_HZ = 3000;

// Runs work(from, to) over 0..count in parts, so meters and Cancel keep working. A
// hidden page gets no pause: its timers may fire once a second.
async function inParts(count, size, work) {
  let last = performance.now();
  for (let from = 0; from < count; from += size) {
    work(from, Math.min(count, from + size));
    if (performance.now() - last < 12 || globalThis.document?.hidden) continue;
    await new Promise(done => setTimeout(done, 0));
    last = performance.now();
  }
}

function run(filter, z, x) {
  const y = filter.b0 * x + z[0];
  z[0] = filter.b1 * x - filter.a1 * y + z[1];
  z[1] = filter.b2 * x - filter.a2 * y;
  return y;
}

// Level of the 200 Hz - 3 kHz band per hop, in dB, summed over the channels so
// that a wide guitar does not cancel out.
async function bandLevels(buffer) {
  const rate = buffer.sampleRate;
  const hop = Math.round(rate * HOP_SEC);
  const power = new Float64Array(Math.ceil(buffer.length / hop));
  const low = lowpassBiquad(LOW_HZ, rate, Math.SQRT1_2);
  const high = lowpassBiquad(Math.min(HIGH_HZ, rate * 0.45), rate, Math.SQRT1_2);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const data = buffer.getChannelData(c);
    const zLow = [0, 0];
    const zLow2 = [0, 0];
    const zHigh = [0, 0];
    await inParts(data.length, 65536, (from, to) => {
      for (let i = from; i < to; i += 1) {
        let x = data[i] - run(low, zLow, data[i]);
        x -= run(low, zLow2, x);
        x = run(high, zHigh, x);
        power[Math.floor(i / hop)] += x * x;
      }
    });
  }
  return Array.from(power, value => 10 * Math.log10(value / (hop * buffer.numberOfChannels) + 1e-12));
}

/** Start and length, in seconds, of the excerpt to split. */
export async function pickExcerpt(buffer) {
  const duration = buffer.length / buffer.sampleRate;
  if (duration <= MAX_WINDOW_SEC) return { start: 0, length: duration };
  const levels = await bandLevels(buffer);
  const held = [];
  await inParts(levels.length, 512, (from, to) => {
    for (let i = from; i < to; i += 1) held.push(median(levels.slice(Math.max(0, i - HOLD_HOPS), i + HOLD_HOPS + 1)));
  });
  const top = percentile(held.slice().sort((a, b) => a - b), 0.95);
  const score = held.map(level => Math.max(0, 1 + (level - top) / RANGE_DB));
  const [first] = activeWindow(score, Math.round(MAX_WINDOW_SEC / HOP_SEC));
  return { start: Math.min(first * HOP_SEC, duration - MAX_WINDOW_SEC), length: MAX_WINDOW_SEC };
}

/** The excerpt as a 16-bit WAV blob. Lowers it only when it would clip. */
export async function excerptWav(buffer, part) {
  const { start, length } = part || await pickExcerpt(buffer);
  const rate = Math.round(buffer.sampleRate);
  const from = Math.floor(start * rate);
  const frames = Math.min(buffer.length - from, Math.floor(length * rate));
  const channels = Math.min(2, buffer.numberOfChannels);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c).subarray(from, from + frames));
  let peak = 1;
  for (const samples of data) for (const value of samples) peak = Math.max(peak, Math.abs(value));

  const bytes = frames * channels * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, bytes, true);
  await inParts(frames, 65536, (first, to) => {
    for (let i = first, at = 44 + first * channels * 2; i < to; i += 1) {
      for (let c = 0; c < channels; c += 1, at += 2) view.setInt16(at, Math.round((data[c][i] / peak) * 32767), true);
    }
  });
  return new Blob([view.buffer], { type: "audio/wav" });
}
