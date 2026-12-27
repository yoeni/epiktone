import test from "node:test";
import assert from "node:assert/strict";
import { excerptWav, pickExcerpt } from "../src/engine/excerpt.js";

const RATE = 16000;

function buffer(seconds, fill, channels = 2) {
  const data = Array.from({ length: channels }, (_, c) => Float32Array.from({ length: seconds * RATE }, (_, i) => fill(i / RATE, c)));
  return { sampleRate: RATE, length: seconds * RATE, numberOfChannels: channels, getChannelData: c => data[c] };
}

let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;
const drums = t => noise() * Math.exp(-(t % 0.5) * 40) + Math.sin(2 * Math.PI * 55 * t) * Math.exp(-(t % 0.5) * 8);
const guitar = t => 0.12 * Math.sign(Math.sin(2 * Math.PI * 220 * t)) + 0.12 * Math.sin(2 * Math.PI * 660 * t);

test("a short recording is sent whole", async () => {
  assert.deepEqual(await pickExcerpt(buffer(12, guitar)), { start: 0, length: 12 });
});

test("the excerpt lands on the guitar, not on louder drums", async () => {
  const song = buffer(100, t => (t < 55 ? 0.9 * drums(t) : 0.4 * drums(t) + guitar(t)));
  const { start, length } = await pickExcerpt(song);
  assert.equal(length, 30);
  assert.ok(start >= 53 && start <= 70, `start ${start}`);
});

test("a guitar that is out of phase between the channels still counts", async () => {
  const song = buffer(80, (t, c) => (t < 45 ? 0.5 * drums(t) : (c ? -1 : 1) * guitar(t)));
  const { start } = await pickExcerpt(song);
  assert.ok(start >= 43, `start ${start}`);
});

test("silence and a rounding tail do not break the cut", async () => {
  const { start, length } = await pickExcerpt(buffer(31, () => 0));
  assert.ok(start >= 0 && start + length <= 31);
});

test("the WAV has the right format, length and level", async () => {
  const song = buffer(40, (t, c) => (c ? -0.5 : 0.5));
  const view = new DataView(await (await excerptWav(song, { start: 5, length: 30 })).arrayBuffer());
  const text = at => String.fromCharCode(...[0, 1, 2, 3].map(i => view.getUint8(at + i)));
  assert.deepEqual([text(0), text(8), text(12), text(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.deepEqual([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)], [2, RATE, 16]);
  assert.equal(view.getUint32(40, true), 30 * RATE * 4);
  assert.equal(view.byteLength, 44 + 30 * RATE * 4);
  assert.deepEqual([view.getInt16(44, true), view.getInt16(46, true)], [16384, -16383]);
});

test("an MP3 that decodes above full scale is lowered, not clipped", async () => {
  const hot = buffer(1, t => (t < 0.5 ? 1.6 : 0.8), 1);
  const view = new DataView(await (await excerptWav(hot)).arrayBuffer());
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(44 + RATE * 2 - 2, true), 16384);
});

test("a long song does not block the page", async () => {
  const song = buffer(600, guitar);
  let worst = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    worst = Math.max(worst, performance.now() - last);
    last = performance.now();
  }, 1);
  const began = performance.now();
  await excerptWav(song);
  const total = performance.now() - began;
  worst = Math.max(worst, performance.now() - last);
  clearInterval(timer);
  assert.ok(worst < total / 2, `blocked ${Math.round(worst)} of ${Math.round(total)} ms`);
});
