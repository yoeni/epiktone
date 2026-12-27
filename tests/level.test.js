import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MODELS, rigFromModel, findModel } from "../src/catalog/palette.js";
import { clone } from "../src/engine/rig.js";
import { predictLevelDb, levelDeltaDb, levelCompensatedMaster } from "../src/engine/levelModel.js";
import { FACTORY_INCLUDE, factoryIncludeSource } from "../scripts/calibrate-levels.mjs";

test("factory_presets.inc matches palette-data.js", () => {
  const current = readFileSync(FACTORY_INCLUDE, "utf8").replace(/\r\n/g, "\n");
  assert.equal(current, factoryIncludeSource(), "run node scripts/calibrate-levels.mjs");
});

test("factory presets keep a neutral Out and an audible, valid level", () => {
  for (const model of MODELS) {
    const rig = rigFromModel(model);
    assert.equal(model.macros, undefined, `${model.id} must not carry factory Out/In macros`);
    assert.ok(rig.values.amp.master >= 8 && rig.values.amp.master <= 100, `${model.id} master`);
    assert.ok(rig.values.cab.level >= -18 && rig.values.cab.level <= 6, `${model.id} cab level`);
  }
});

test("level model: unchanged rig needs no compensation", () => {
  for (const model of MODELS) {
    const base = rigFromModel(model);
    assert.equal(levelDeltaDb(clone(base), base), 0);
    assert.equal(levelCompensatedMaster(clone(base), base), base.values.amp.master);
  }
});

test("level model: master and cab level are linear dB", () => {
  const base = rigFromModel(findModel("blues-mid"));
  const rig = clone(base);
  rig.values.amp.master = base.values.amp.master / 2;
  assert.ok(Math.abs(levelDeltaDb(rig, base) + 6.02) < 0.01);
  rig.values.amp.master = base.values.amp.master;
  rig.values.cab.level = (base.values.cab.level ?? 0) + 3;
  assert.ok(Math.abs(levelDeltaDb(rig, base) - 3) < 1e-9);
  rig.enabled.cab = false;
  assert.ok(Math.abs(levelDeltaDb(rig, base) - (0 - (base.values.cab.level ?? 0))) < 1e-9, "cab level only applies with cab on");
});

test("level model: more gain is louder, saturation flattens it", () => {
  const base = rigFromModel(findModel("studio-clean"));
  const more = clone(base);
  more.values.amp.gain = 50;
  const cleanRise = levelDeltaDb(more, base);
  assert.ok(cleanRise > 2 && cleanRise < 6, `clean gain 24->50 rises ${cleanRise}`);
  const lead = rigFromModel(findModel("doom-slow"));
  const hotter = clone(lead);
  hotter.values.amp.gain = 100;
  const leadRise = levelDeltaDb(hotter, lead);
  assert.ok(leadRise > 0 && leadRise < cleanRise, `lead gain 70->100 rises ${leadRise}`);
  const channel = clone(base);
  channel.ampChannel = "Lead";
  assert.ok(levelDeltaDb(channel, base) > 6, "clean->lead is much louder");
  const drive = clone(lead);
  drive.enabled.drive = false;
  assert.ok(levelDeltaDb(drive, lead) < 0, "removing the drive pedal is quieter");
  assert.ok(Number.isFinite(predictLevelDb(base)));
});

test("level model: compensated master cancels the predicted change and clamps", () => {
  const base = rigFromModel(findModel("doom-slow"));
  const rig = clone(base);
  rig.values.amp.gain = 40;
  const master = levelCompensatedMaster(rig, base);
  assert.ok(master > base.values.amp.master, "less gain asks for more master");
  rig.values.amp.master = master;
  assert.ok(Math.abs(levelDeltaDb(rig, base)) < 0.25, "compensated rig lands on the base level");

  const clean = rigFromModel(findModel("jazz-warm"));
  const quiet = clone(clean);
  quiet.values.amp.gain = 0;
  assert.equal(levelCompensatedMaster(quiet, clean), 100, "clamped to 100");
  const loud = clone(rigFromModel(findModel("brit-chime")));
  loud.ampChannel = "Lead";
  loud.values.amp.gain = 100;
  loud.values.drive.drive = 100;
  loud.values.drive.level = 100;
  loud.values.cab.level = 6;
  assert.ok(levelCompensatedMaster(loud, rigFromModel(findModel("brit-chime"))) >= 8, "never below 8 (never mutes)");
  const off = clone(base);
  off.enabled.amp = false;
  assert.equal(levelCompensatedMaster(off, base), off.values.amp.master, "amp off: master untouched");
});
