import { STRINGS } from "../src/catalog/strings.js";
import { createPitchTracker, detectPitch, targetReading } from "../src/engine/tuner.js";

function check(ok, message) {
  if (!ok) throw new Error(message);
}
for (const rate of [44100, 48000, 96000, 192000]) {
  const buffer = new Float32Array(2048 * Math.ceil(rate / 24000));
  check(!detectPitch(buffer, rate).freq, "silence");
  for (const { f, n } of [...STRINGS, { f: 440, n: "A4" }]) {
    for (let i = 0; i < buffer.length; i++) {
      const phase = 2 * Math.PI * f * i / rate;
      buffer[i] = 0.01 * (1 + Math.sin(phase) + 0.6 * Math.sin(2 * phase));
    }
    const frame = createPitchTracker()(detectPitch(buffer, rate), 0);
    const result = targetReading(frame, { f });
    check(result.note === n && Math.abs(result.cents) < 2, `${rate} Hz: ${n}`);
    check(targetReading(frame, { f: f / 2 }).cents > 1198, "instant target change");
    const auto = targetReading(frame, null);
    check(auto.target.n === n && Math.abs(auto.cents) < 2, `${rate} Hz: auto ${n}`);
    check(n === "A4" ? auto.autoString === null : auto.autoString?.n === n, `active string: ${n}`);
  }
}
const track = createPitchTracker();
const tone = (freq, time) => track({ rms: 0.1, freq }, time);
tone(110, 0);
check(tone(220, 50).autoString.n === "A2", "auto follows filtered pitch");
check(tone(110, 100).freq === 110, "isolated octave error");
check(track({ rms: 0 }, 200).freq === 110, "short dropout");
check(track({ rms: 0 }, 225).autoString.n === "A2", "short dropout holds string");
check(track({ rms: 0.001, freq: 110 }, 300).status === "weak", "weak input");
check(track({ rms: 0 }, 350).status === "noSignal", "silent input");
check(targetReading(track({ rms: 0 }, 375), null).autoString === null, "silence clears string");
check(targetReading(null, null) === null, "idle auto");
check(tone(null, 400).status === "unclear", "unvoiced");
check(tone(55, 600).status === "low" && tone(660, 800).status === "high", "range");

const shift = (freq, cents) => freq * 2 ** (cents / 1200);
const sharp = tone(shift(440, 16), 1000);
const chromatic = targetReading(sharp, null);
check(chromatic.autoString === null && chromatic.target.n === "A4" &&
  Math.abs(chromatic.cents - 16) < 0.01, "chromatic fallback above E4");
check(targetReading(sharp, STRINGS[5]).cents > 515, "manual E4 retains full deviation");
check(targetReading(sharp, null).cents === chromatic.cents, "instant return to auto");
const flat = targetReading(tone(shift(440 / 2 ** (32 / 12), -12), 1200), null);
check(flat.autoString === null && flat.target.n === "C#2" &&
  Math.abs(flat.cents + 12) < 0.01, "chromatic fallback below E2");

for (let i = 1; i < STRINGS.length; i++) {
  const lower = STRINGS[i - 1], upper = STRINGS[i];
  const midpoint = Math.sqrt(lower.f * upper.f);
  const tracker = createPitchTracker();
  let now = 0;
  function settle(cents) {
    let frame;
    for (let j = 0; j < 14; j++) frame = tracker({ freq: shift(midpoint, cents), rms: 0.1 }, now += 10);
    return targetReading(frame, null).target;
  }
  check(settle(-5) === lower && settle(5) === lower, `hold ${lower.n} near boundary`);
  check(settle(30) === upper && settle(-5) === upper, `switch and hold ${upper.n}`);
  check(settle(-30) === lower, `return to ${lower.n}`);
  now += 200;
  check(settle(5) === upper, `fresh cent-based choice after pause: ${upper.n}`);
}
console.log("Tuner: 28 string/rate combinations, auto/manual targets, chromatic fallback, stability and signal states passed");
