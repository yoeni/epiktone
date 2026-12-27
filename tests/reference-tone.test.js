// Regressions of the audio -> rig mapping. Fixtures are compact measurements of
// rigs rendered through the real chain (scripts/tone/fixtures.mjs); no build.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { measure } from "../src/engine/measure.js";
import { mapFeaturesToRig } from "../src/engine/match.js";
import { findModel, MODELS } from "../src/catalog/palette.js";

const CASES = JSON.parse(readFileSync(new URL("./fixtures/toneCases.json", import.meta.url), "utf8"));
const map = features => mapFeaturesToRig(features, { source: "reference" });
const mapped = CASES.map(item => ({ ...item, ...map(item.features) }));
const count = (list, check) => list.filter(check).length;

function buffer(left, right) {
  return { sampleRate: 48000, length: left.length, numberOfChannels: right ? 2 : 1, getChannelData: c => c ? right : left };
}
const notes = Float32Array.from({ length: 48000 * 4 }, (_, i) => {
  const t = (i % 24000) / 48000;
  return 0.4 * Math.exp(-t * 5) * (Math.sin(2 * Math.PI * 110 * t) + 0.5 * Math.sin(2 * Math.PI * 330 * t));
});

test("a stereo file with one inverted channel measures like its mono version", () => {
  const plain = measure(buffer(notes));
  for (const gain of [-1, -0.9]) {
    const inverted = measure(buffer(notes, notes.map(v => v * gain)));
    assert.ok(Math.abs(inverted.crestDb - plain.crestDb) < 0.1);
    inverted.spectrum.db.forEach((v, i) => assert.ok(Math.abs(v - plain.spectrum.db[i]) < 0.2));
  }
});

test("every factory preset is recognised in most performances", () => {
  const presets = mapped.filter(item => item.preset && item.family === "pluck");
  const right = count(presets, item => item.model.id === item.preset);
  assert.ok(right / presets.length >= 0.6, `${right}/${presets.length}`);
  const channel = count(presets, item => item.rig.ampChannel === findModel(item.preset).ampChannel);
  assert.ok(channel / presets.length >= 0.85, `channel ${channel}/${presets.length}`);
});

test("Lead sounds reach the Lead channel", () => {
  const lead = mapped.filter(item => item.preset && findModel(item.preset).ampChannel === "Lead");
  const right = count(lead, item => item.rig.ampChannel === "Lead");
  assert.ok(right / lead.length >= 0.7, `${right}/${lead.length}`);
});

test("a clean bright sound without a pickup is not read as Lead", () => {
  const clean = mapped.filter(item => item.family === "bright" && item.preset);
  assert.ok(clean.length >= 24);
  assert.equal(count(clean, item => item.rig.ampChannel === "Lead"), 0);
  assert.ok(count(clean, item => item.rig.ampChannel === "Clean") / clean.length >= 0.5);
});

test("delay and reverb are only switched on when they were heard", () => {
  for (const { rig, features } of mapped) {
    assert.equal(rig.enabled.delay, !!features.delayLagMs && features.delayStrength > 0.32);
    assert.equal(rig.enabled.reverb, features.reverbEvents >= 3 && features.reverbTailDb > -40);
  }
});

test("compressor and drive stay as the chosen preset has them", () => {
  for (const { rig, model } of mapped) {
    assert.equal(rig.enabled.comp, model.enabled.comp);
    assert.equal(rig.enabled.drive, model.enabled.drive);
    assert.equal(rig.values.drive.drive, model.values.drive.drive);
  }
});

test("measured reverb is not mixed louder than it was", () => {
  const list = mapped.filter(item => item.reverbMix && item.rig.enabled.reverb && item.features.reverbAmount > 0.18);
  assert.ok(list.length >= 5, `${list.length} cases`);
  const ratios = list.map(item => item.rig.values.reverb.mix / item.reverbMix).sort((a, b) => a - b);
  const middle = ratios[ratios.length >> 1];
  assert.ok(middle > 0.7 && middle < 1.35, `median ratio ${middle.toFixed(2)}`);
});

test("a recognised preset keeps its cabinet high cut", () => {
  for (const { rig, model, preset } of mapped) {
    if (model.id === preset) assert.ok(Math.abs(rig.values.cab.highcut - model.values.cab.highcut) <= 0.2 * model.values.cab.highcut);
  }
});

test("a reference no longer claims a confidence it cannot support", () => {
  for (const { rig, confidence } of mapped) {
    assert.equal(confidence, "unrated");
    assert.equal(rig.decision.confidence, "unrated");
  }
});

test("mapping is deterministic and starts from a factory preset", () => {
  for (const { features, model, rig } of mapped) {
    assert.ok(MODELS.includes(model));
    assert.deepEqual(map(features).rig, rig);
  }
});
