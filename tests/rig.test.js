import { createSession, recallSlot, restoreHostState } from "../src/state/session.js";
import { ensureRigDefaults, quantize, clone } from "../src/engine/rig.js";
import { pushNativeState } from "../src/engine/host.js";
import { MODULE_SPECS } from "../src/pedals/moduleSpecs.js";
import { delay } from "../src/pedals/delay.js";

function check(ok, label) {
  if (!ok) throw new Error(label);
}
const s = createSession();
check(s.targetString === null, "tuner starts in auto");
const rig = s.slots.A;
for (const preset of s.presets) {
  for (const { id, knobs, params } of Object.values(MODULE_SPECS)) {
    check(knobs.every(knob => params.includes(knob) && !knob.preview), `${id} dial schema`);
    for (const def of params) {
      const v = preset.values[id][def.k];
      check(Number.isFinite(v) && v >= def.min && v <= def.max, `${preset.id}.${id}.${def.k} = ${v}`);
    }
  }
}
const old = ensureRigDefaults({ values: { gate: { attack: 1.5 } } });
check(old.values.gate.attack === 1.5 && old.values.gate.mode === 0 && old.values.comp.release === 205, "migration");
rig.values.delay.time = 500;
rig.delaySync = false;
const session = { s, rig, quantize, commitEdit: fn => fn() };
delay.toggleSync(session);
check(rig.bpm === 120 && rig.values.delay.time === 375, "dotted eighth");
check(old.values.gate.lookahead === 0 && old.values.cab.hiRes === 0, "legacy latency and IR length");
rig.values.gate.lookahead = 1;
rig.values.cab.hiRes = 1;
const snap = clone({ ...rig, moduleUI: { cab: { 0: true, sideA: -1 } } });
const recalled = recallSlot(s, snap);
check(!recalled.moduleUI && s.uiModules.A.cab[0] && !s.uiModules.B.cab, "UI snapshot is slot local");
delay.toggleSync({ ...session, rig: recalled });
check(recalled.values.delay.time === 500 && !recalled.delaySync, "restore quarter note");
s.locks.params["delay.time"] = true;
delay.toggleSync(session);
check(rig.delaySync && rig.values.delay.time === 375, "time lock");

let payload;
globalThis.window = { epiktoneHost: { kind: "vst3", pushState: data => { payload = clone(data); } } };
rig.values.drive.mode = 2;
rig.values.drive.hiVolt = 1;
pushNativeState(snap, s.macros, { tunerMuted: true });
check(payload.tunerMuted && !payload.moduleUI && payload.values.cab.hiRes && payload.values.gate.lookahead,
  "native switches travel with the rig; editor state does not");
rig.irId = "ir_user_123";
pushNativeState(rig, { inTrim: -3, outGain: 4 }, { bypass: true });
const restored = createSession();
restoreHostState(restored, { ...payload, irName: "Cab.wav" });
check(restored.irLibrary[0].id === rig.irId && restored.irLibrary[0].name === "Cab.wav", "native WAV library entry");
check(restored.chainBypass && restored.macros.outGain === 4 && restored.slots.A.delaySync, "host state");
check(JSON.stringify(restored.slots.A.values) === JSON.stringify(rig.values), "all values survive host recall");
console.log(`Rig: ${s.presets.length} presets, migration, sync, slots, payload and restore passed`);
