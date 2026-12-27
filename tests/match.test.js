import test from "node:test";
import assert from "node:assert/strict";
import { mapFeaturesToRig, applyLevelCompensation } from "../src/engine/match.js";
import { chooseVoicing, fitToneStack, stackDb } from "../src/engine/voicing.js";
import { BAND_HZ, toneVector } from "../src/engine/toneVector.js";
import { SIGNATURES } from "../src/catalog/toneSignatures.js";
import { findModel } from "../src/catalog/palette.js";
import { measure, THIRD_OCTAVE_HZ } from "../src/engine/measure.js";
import { MODULE_SPECS } from "../src/pedals/moduleSpecs.js";
import { clone } from "../src/engine/rig.js";

// Feature object shaped like measure() output with a chosen spectrum.
function features(overrides = {}, spectrumFn = () => 0) {
  const db = THIRD_OCTAVE_HZ.map((hz) => spectrumFn(hz));
  return {
    crestDb: 12, rmsDb: -20, peakDb: -6, centroidHz: 1500, clipRatio: 0, noiseFloorDb: -60,
    bands: { bass: 0, lowMid: 0, mid: 0, highMid: 0, presence: 0, air: 0 },
    spectrum: { hz: THIRD_OCTAVE_HZ.map(Math.round), db },
    flatnessDb: -12, hfRatioDb: -24, waveCrestDb: 8, stereoWidth: 0.2,
    delayLagMs: null, delayStrength: 0, delayRepeatRatio: 0, delayFeedback: 0,
    reverbAmount: 0, reverbEvents: 0, reverbDecaySec: null,
    activeSec: 20, durationSec: 20, windowSec: 20, sampleRate: 48000, profile: false,
    ...overrides
  };
}

function rigInRange(rig) {
  for (const { id, params } of Object.values(MODULE_SPECS)) {
    for (const def of params) {
      const v = rig.values[id][def.k];
      assert.ok(Number.isFinite(v) && v >= def.min && v <= def.max, `${id}.${def.k} = ${v}`);
    }
  }
}

// Knob settings with the same curve are equivalent, so curves are compared.
const flat = { bass: 50, mid: 50, treble: 50, presence: 50 };
const levels = (knobs) => {
  const v = BAND_HZ.map((hz) => stackDb(hz, Object.values(knobs).map((k) => (k - 50) * 0.2)));
  const mean = v.reduce((sum, x) => sum + x, 0) / v.length;
  return v.map((x) => x - mean);
};

test("tone stack fit follows a curve made by the engine's own tone stack", () => {
  const want = levels({ bass: 70, mid: 35, treble: 62, presence: 55 });
  const precise = (v) => v.map((x) => x * 1000); // bands measured without noise
  const got = levels(fitToneStack(want, flat, precise));
  const rms = Math.sqrt(want.reduce((sum, v, i) => sum + (v - got[i]) ** 2, 0) / want.length);
  assert.ok(rms < 0.1, `curve rms error ${rms.toFixed(2)} dB`);
});

test("tone stack fit keeps the preset without a difference and ignores unknown bands", () => {
  const preset = { bass: 62, mid: 50, treble: 40, presence: 32 };
  for (const wanted of [BAND_HZ.map(() => 0), BAND_HZ.map((hz) => (hz > 3500 ? null : 2))]) {
    const fit = fitToneStack(wanted, preset);
    for (const key of Object.keys(preset)) assert.ok(Math.abs(fit[key] - preset[key]) < 0.5, `${key} ${fit[key]}`);
  }
});

test("a brick-wall limiter does not turn a clean sound into a lead tone", () => {
  // The clean preset as measured, with crest squashed by mastering.
  const [, ...rest] = SIGNATURES["studio-clean"].mean;
  const vector = [SIGNATURES["studio-clean"].mean[0], ...rest];
  vector[21] = 6;
  vector[22] = 5;
  const channel = ({ model, amp }) => amp?.channel ?? model.ampChannel;
  assert.equal(channel(chooseVoicing(vector, { clipRatio: 0.02 })), "Clean");
});

test("each preset's own signature is matched to that preset, also without treble", () => {
  for (const [id, { mean }] of Object.entries(SIGNATURES)) {
    for (const vector of [mean, mean.map((v, i) => (i > 15 && i < 21 ? null : v))]) {
      const found = chooseVoicing(vector);
      assert.equal(found.model.id, id);
      assert.equal(found.amp, null);
    }
  }
});

test("measured levels are compared without loudness", () => {
  const quiet = toneVector(features({}, (hz) => Math.log2(hz)));
  const loud = toneVector(features({}, (hz) => Math.log2(hz) + 20));
  quiet.forEach((v, i) => assert.ok(Math.abs(v - loud[i]) < 1e-9));
});

test("reference loudness never changes the mapped rig level", () => {
  const sr = 48000;
  const x = new Float32Array(sr * 6);
  for (let n = 0; n < 6; n += 1) {
    for (let i = 0; i < sr * 0.9; i += 1) {
      const t = i / sr;
      x[n * sr + i] = 0.4 * Math.exp(-t / 0.4) * (Math.sin(2 * Math.PI * 110 * t) + 0.4 * Math.sin(2 * Math.PI * 220 * t + 1) + 0.2 * Math.sin(2 * Math.PI * 330 * t + 2));
    }
  }
  const quiet = x.map((v) => v * 0.1);
  const buf = (d) => ({ sampleRate: sr, length: d.length, numberOfChannels: 1, getChannelData: () => d });
  const a = mapFeaturesToRig(measure(buf(x))).rig;
  const b = mapFeaturesToRig(measure(buf(quiet))).rig;
  for (const id of ["amp", "drive", "cab", "reverb", "delay", "chorus"]) {
    for (const [k, v] of Object.entries(a.values[id])) assert.ok(Math.abs(v - b.values[id][k]) < 1e-6, `${id}.${k}`);
  }
  assert.equal(a.ampChannel, b.ampChannel);
  assert.equal("outGain" in a, false);
  assert.equal("macros" in a, false);
});

test("level compensation leaves a mapped rig as it is", () => {
  const { rig, model } = mapFeaturesToRig(features());
  const before = JSON.stringify(rig);
  assert.equal(applyLevelCompensation(rig, clone(model)), rig);
  assert.equal(JSON.stringify(rig), before);
});

test("measured delay and reverb reach the pedals", () => {
  const f = features({ delayLagMs: 375, delayStrength: 0.9, delayRepeatRatio: 0.5, delayFeedback: 0.3,
    reverbEvents: 8, reverbTailDb: -16.4, reverbDecaySec: 2 });
  const { rig, decision } = mapFeaturesToRig(f);
  assert.equal(rig.enabled.delay, true);
  assert.equal(rig.delaySync, false);
  assert.equal(rig.values.delay.time, 375);
  assert.ok(Math.abs(rig.values.delay.mix - 33.3) < 1, `mix ${rig.values.delay.mix}`);
  assert.ok(Math.abs(rig.values.delay.fb - 30) < 1);
  assert.equal(rig.enabled.reverb, true);
  assert.ok(Math.abs(rig.values.reverb.decay - 2.2) < 0.15);
  assert.ok(Math.abs(rig.values.reverb.mix - 27) < 3, `mix ${rig.values.reverb.mix}`);
  assert.ok(decision.traits.some((t) => t.id === "delayOn"));
  const dry = mapFeaturesToRig(features({ reverbEvents: 8, reverbTailDb: -80 })).rig;
  assert.equal(dry.enabled.reverb, false, "stopped notes without a tail are proof of a dry sound");
});

test("mapped rigs keep their factory base's calibrated loudness", async () => {
  const { levelDeltaDb } = await import("../src/engine/levelModel.js");
  const { MODELS, rigFromModel } = await import("../src/catalog/palette.js");
  const cases = [
    features({ crestDb: 18, flatnessDb: -22, hfRatioDb: -34, waveCrestDb: 13 }),
    features({ crestDb: 11, flatnessDb: -14, hfRatioDb: -22, waveCrestDb: 8 }),
    features({ crestDb: 6, flatnessDb: -6, hfRatioDb: -12, waveCrestDb: 4, clipRatio: 0.01 })
  ];
  for (const f of cases) {
    const { rig } = mapFeaturesToRig(f, { source: "guitar" });
    const base = rigFromModel(MODELS.find((m) => m.id === rig.ampModelId));
    const master = rig.values.amp.master;
    if (master > 8 && master < 100) {
      assert.ok(Math.abs(levelDeltaDb(rig, base)) < 1, `${rig.ampModelId} off by ${levelDeltaDb(rig, base).toFixed(2)} dB`);
    }
  }
});

test("settings without evidence stay with the preset", () => {
  for (const noiseFloorDb of [-80, -16]) {
    const { rig } = mapFeaturesToRig(features({ noiseFloorDb, delayLagMs: null }), { source: "reference" });
    const preset = findModel(rig.ampModelId);
    assert.equal(rig.values.gate.thresh, preset.values.gate.thresh);
    assert.equal(rig.irId, preset.irId);
    assert.equal(rig.values.cab.highcut, preset.values.cab.highcut);
    assert.deepEqual(rig.enabled, { ...preset.enabled, delay: false, reverb: false }, "an echo or a room is not invented");
  }
});
