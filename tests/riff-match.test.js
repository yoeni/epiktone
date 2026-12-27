// "Play the riff" matcher on small synthetic signals. Benchmark numbers on
// real chain renders: scripts/tone/riffs.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { compareRiff, matchRiff } from "../src/engine/riffMatch.js";

const RATE = 24000;
const RIFF = [40, 43, 45, 40, 47, 45, 43, 40, 50, 47, 45, 43, 40, 38, 40, 45];
const LENGTHS = [1, 1, 2, 1, 1, 1, 2, 1, 2, 1, 1, 1, 1, 1, 2, 1];
const OTHER = [45, 40, 40, 47, 43, 50, 45, 45, 38, 40, 47, 43, 45, 50, 40, 43];
const OTHER_LENGTHS = [2, 1, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 1, 1, 2];

function play(notes, lengths, { tempo = 1, late = 0, gain = 1, tone = 1.2, rate = RATE, seed = 1 } = {}) {
  let random = seed;
  const next = () => (random = random * 48271 % 2147483647) / 2147483647;
  const beats = lengths.reduce((a, b) => a + b, 0);
  const out = new Float32Array(Math.round((late + beats * 0.3 * tempo + 0.5) * rate));
  let at = late;
  notes.forEach((note, k) => {
    const hz = 440 * 2 ** ((note + 12 - 69) / 12), length = lengths[k] * 0.3 * tempo;
    const start = Math.round((at + 0.01 * next()) * rate), level = gain * (0.7 + 0.3 * next());
    for (let h = 1; h * hz < Math.min(9000, rate / 2.2); h += 1) {
      const phase = 6.28 * next();
      for (let i = 0; i < length * rate && start + i < out.length; i += 1) {
        out[start + i] += level * 0.2 / h ** tone * Math.exp(-i / rate * (1.5 + 0.1 * h)) * Math.sin(2 * Math.PI * hz * h * i / rate + phase);
      }
    }
    at += length;
  });
  return { sampleRate: rate, length: out.length, numberOfChannels: 1, getChannelData: () => out };
}

function filtered(buffer, fir) {
  const x = buffer.getChannelData(0), y = new Float32Array(x.length);
  for (let k = 0; k < fir.length; k += 1) for (let i = k; i < y.length; i += 1) y[i] += fir[k] * x[i - k];
  return { ...buffer, getChannelData: () => y };
}

const reference = play(RIFF, LENGTHS);

test("the same riff is accepted when played later, slower, quieter and elsewhere in a song", async () => {
  for (const how of [{ seed: 2 }, { seed: 3, tempo: 1.12, late: 1.3 }, { seed: 4, tempo: 0.9, gain: 0.05 }, { seed: 5, rate: 48000 }]) {
    const { verdict, similarity } = await matchRiff({ reference, wet: play(RIFF, LENGTHS, how), firRate: RATE });
    assert.equal(verdict, "same", JSON.stringify(how));
    assert.ok(similarity > 0.6 && similarity <= 1);
  }
});

test("another riff with the same notes, key and tempo is never accepted as the same", async () => {
  const wrong = await matchRiff({ reference, wet: play(OTHER, OTHER_LENGTHS, { seed: 6 }), firRate: RATE });
  assert.notEqual(wrong.verdict, "same");
  const key = await matchRiff({ reference, wet: play(RIFF.map(note => note + 1), LENGTHS, { seed: 7 }), firRate: RATE });
  assert.equal(key.verdict, "different");
});

test("one endless note proves nothing", async () => {
  const drone = play([40, 40, 40, 40, 40, 40, 40, 40], [2, 2, 2, 2, 2, 2, 2, 2]);
  const { verdict } = await matchRiff({ reference: drone, wet: play([40, 40, 40, 40], [4, 4, 4, 4], { seed: 2 }), firRate: RATE });
  assert.notEqual(verdict, "same");
});

test("the filter removes a tone difference, within 6 dB and in 2048 taps", async () => {
  const wet = play(RIFF, LENGTHS, { seed: 8, tone: 1.7, gain: 0.4 });
  const { fir, gainsDb, errorDb } = await matchRiff({ reference, wet, firRate: RATE });
  assert.equal(fir.length, 2048);
  assert.ok(gainsDb.every(({ db }) => Math.abs(db) <= 6));
  const result = await compareRiff({ reference, before: wet, after: filtered(wet, fir) });
  assert.ok(Math.abs(result.beforeDb - errorDb) < 1e-9, "one measure for both");
  assert.ok(result.afterDb < 0.5 * result.beforeDb, `${result.beforeDb} -> ${result.afterDb}`);
  const louder = await compareRiff({ reference, before: wet, after: { ...wet, getChannelData: () => wet.getChannelData(0).map(v => v * 2) } });
  assert.ok(Math.abs(louder.levelDb + 6.02) < 0.05 && Math.abs(louder.afterDb - louder.beforeDb) < 1e-6);
});

test("no gain where the reference has nothing to say", async () => {
  const dull = play(RIFF, LENGTHS, { rate: 8000 }); // nothing above 4 kHz
  const { gainsDb } = await matchRiff({ reference: dull, wet: play(RIFF, LENGTHS, { seed: 9 }), firRate: 48000 });
  for (const { hz, db } of gainsDb) if (hz > 4500) assert.equal(db, 0, `${hz} Hz`);
});

test("a 96 kHz reference and a 48 kHz take give the same answer as equal rates", async () => {
  const wet = play(RIFF, LENGTHS, { seed: 8, tone: 1.7, rate: 48000 });
  const equal = await matchRiff({ reference: play(RIFF, LENGTHS, { rate: 48000 }), wet, firRate: 48000 });
  const mixed = await matchRiff({ reference: play(RIFF, LENGTHS, { rate: 96000 }), wet: { ...wet }, firRate: 48000 });
  assert.equal(mixed.verdict, "same");
  assert.ok(Math.abs(mixed.errorDb - equal.errorDb) < 0.1, `${equal.errorDb} ${mixed.errorDb}`);
  // The test sound ends at 9 kHz.
  mixed.gainsDb.forEach(({ hz, db }, i) => assert.ok(hz > 8000 || Math.abs(db - equal.gainsDb[i].db) < 0.3, `${hz} Hz`));
});

test("a long 96 kHz song is searched without blocking the page", async () => {
  const riff = play(RIFF, LENGTHS, { rate: 96000 }), other = play(OTHER, OTHER_LENGTHS, { rate: 96000, seed: 3 });
  const parts = [...Array(10).fill(other), riff, ...Array(14).fill(other)];
  const song = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { song.set(part.getChannelData(), at); at += part.length; }
  const reference = { sampleRate: 96000, length: song.length, numberOfChannels: 2, getChannelData: () => song };
  let last = performance.now(), longest = 0;
  const timer = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 1);
  const wet = play(RIFF, LENGTHS, { seed: 2, rate: 48000 });
  last = performance.now();
  const { verdict } = await matchRiff({ reference, wet, firRate: 48000 });
  clearInterval(timer);
  assert.equal(verdict, "same");
  // Loose, for busy test machines; it takes seconds when nothing yields.
  assert.ok(longest < 600, `${Math.round(longest)} ms`);
});
