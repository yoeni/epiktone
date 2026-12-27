// The reasons must describe what Apply does and only claim real derivations.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findModel } from "../src/catalog/palette.js";
import { mapFeaturesToRig } from "../src/engine/match.js";
import { clone } from "../src/engine/rig.js";
import { makeI18n } from "../src/i18n.js";
import { applyLocks, createSession } from "../src/state/session.js";
import { suggestionReasons } from "../src/state/reasons.js";

const cases = JSON.parse(readFileSync(new URL("./fixtures/toneCases.json", import.meta.url), "utf8"));
const suggestions = cases.map(({ features }) => mapFeaturesToRig(features, { source: "reference" }).rig);
const noLocks = { cab: false, inTrim: false, params: {} };

function rows(rig, locks = noLocks, current = createSession().slots.A, cabLabel = "My cab.wav") {
  const { trait } = makeI18n("en");
  const applied = applyLocks(clone(rig), current, locks);
  return Object.fromEntries(suggestionReasons(rig, applied, locks, cabLabel).map(item => [item.id, trait(item)]));
}

const moved = suggestions.find(rig => rig.decision.traits.some(item => item.id === "toneMoved"));
const kept = suggestions.find(rig => rig.decision.traits.some(item => item.id === "ampKept"));

test("a locked value is the one shown, and is marked", () => {
  const current = createSession().slots.A;
  current.values.amp.gain = 100;
  current.values.amp.treble = 7;
  current.values.gate.thresh = -33;
  const locks = { ...noLocks, cab: true, params: { "amp.gain": true, "amp.treble": true, "gate.thresh": true } };
  const locked = rows(moved, locks, current);
  assert.match(locked.ampMoved.effect, /gain 100 🔒/);
  assert.match(locked.toneMoved.effect, /treble 7 🔒/i);
  assert.match(locked.noise.effect, /-33 🔒/);
  assert.match(locked.cabLocked.effect, /My cab\.wav 🔒/);
  const open = rows(moved);
  assert.ok(!/🔒/.test(JSON.stringify(open)));
  assert.match(open.ampMoved.effect, new RegExp(`gain ${Math.round(moved.values.amp.gain)}`));
});

test("settings kept from the preset are not credited to the recording", () => {
  for (const rig of suggestions) {
    const result = rows(rig);
    const preset = findModel(rig.ampModelId);
    assert.match(result.noise.cue, /not measured/);
    assert.match(result.cabKept.cue, /not measured/);
    assert.equal(rig.irId, preset.irId);
    const same = ["gain", "bass", "mid", "treble", "presence"].every(key => rig.values.amp[key] === preset.values.amp[key]);
    assert.equal(!!result.ampKept, same && rig.ampChannel === preset.ampChannel);
    assert.equal(!!result.toneMoved, !result.ampKept);
  }
  assert.equal(rows(kept).toneMoved, undefined);
});

test("reverb and delay rows say when nothing was heard", () => {
  for (const [i, rig] of suggestions.entries()) {
    const result = rows(rig);
    const heard = cases[i].features.reverbEvents >= 3;
    assert.equal(!!result.roomUnknown, !heard);
    if (result.roomUnknown) assert.equal(rig.enabled.reverb, false);
    assert.equal(!!result.delayOn, cases[i].features.delayLagMs != null && cases[i].features.delayStrength > 0.32);
    if (result.noDelay) {
      assert.match(result.noDelay.cue, /could not be measured/);
      assert.equal(rig.enabled.delay, false);
    }
  }
});
