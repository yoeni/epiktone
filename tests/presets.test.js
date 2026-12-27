import { copyActiveSlot, createSession, gainsDiffer, recallSlot, restoreHostState } from "../src/state/session.js";
import { presetActions } from "../src/state/presetActions.js";
import { pushNativeState } from "../src/engine/host.js";
import { clone } from "../src/engine/rig.js";
import { makeI18n } from "../src/i18n.js";

function check(condition, label) {
  if (!condition) throw new Error(label);
}

const { t } = makeI18n("tr");
const files = new Map();
let version = 0;
let project;
let failure;
const host = {
  kind: "standalone",
  pushState(data) { project = clone(data); },
  async preset({ action, id, revision, rig, name }) {
    if (failure) return failure;
    if (action === "list") return { presets: clone([...files.values()]) };
    if (id && files.get(id)?.presetRevision !== revision) return { error: "presetConflict" };
    if (action === "load") return { rig: clone(files.get(id)) };
    if (action === "delete") {
      files.delete(id);
      return {};
    }
    if (action === "rename") rig = { ...files.get(id), nameRaw: name };
    if (!id) id = `preset${files.size}`;
    const saved = { ...rig, presetId: id, presetRevision: String(++version), irName: "Kabın.wav" };
    files.set(id, saved);
    return { rig: clone(saved) };
  }
};
globalThis.window = { epiktoneHost: host };

async function open(state) {
  const s = createSession();
  const publish = () => pushNativeState(s.slots[s.activeSlot], s.macros);
  const actions = presetActions({
    s, t, host, refresh() {}, say() {}, publish,
    apply(index) {
      s.currentPresetIdx = index;
      s.slots[s.activeSlot] = recallSlot(s, s.presets[index]);
      s.dirty = gainsDiffer(s, s.presets[index]);
      publish();
    }
  });
  await actions.refreshLibrary();
  if (state) restoreHostState(s, state);
  return { s, ...actions };
}

const first = await open();
const s = first.s;
const factory = clone(s.presets[0]);
s.slots.A.irId = "ir_user_1";
s.slots.A.values.amp.gain = 81;
s.slots.A.values.cab.hiRes = 1;
s.uiModules.A = { cab: { sideA: -1 } };
s.macros = { inTrim: -2, outGain: 4 };
s.dirty = true;
check(!first.savePreset() && s.modal === "new", "factory save opens Save As");
s.newName = "Çağrı • canlı";
failure = { error: "presetDisk" };
check(!await first.managePreset("saveAs") && s.dirty && s.modal && !files.size, "no false success");
failure = null;
check(await first.managePreset("saveAs") && !s.dirty && !s.modal && files.size === 1, "saved");
check(JSON.stringify(s.presets[0]) === JSON.stringify(factory), "factory stays unchanged");
const id = s.slots.A.presetId;
check(project.presetId === id && !project.moduleUI && project.presetName === s.newName, "host metadata");
const reopened = await open({ ...project, irName: "Kabın.wav" });
check(reopened.s.slots.A.presetId === id && !reopened.s.dirty, "standalone relinks last preset");
check(reopened.s.uiModules.A.cab.sideA === -1 && reopened.s.slots.A.values.cab.hiRes, "UI and sound");
const dawState = clone(project);
host.kind = "vst3";
const other = await open();
check(!other.s.slots.A.presetId, "new DAW instance not changed by library");
other.s.locks.inTrim = true;
await other.loadPreset(other.s.presets.findIndex(p => p.presetId === id));
check(other.s.irLibrary[0].name === "Kabın.wav" && other.s.slots.A.values.amp.gain === 81, "shared WAV recall");
check(other.s.macros.inTrim === 0 && other.s.macros.outGain === 4 && other.s.dirty, "locked macro preserved and marked dirty");
other.s.slots.A.values.amp.gain = 36;
other.s.dirty = true;
other.s.newName = "Yeni ad";
await other.managePreset("rename");
check(other.s.dirty && files.get(id).values.amp.gain === 81 && files.get(id).nameRaw === "Yeni ad",
  "rename does not save unsaved edits");
await other.savePreset();
check(files.size === 1 && files.get(id).values.amp.gain === 36, "save updates same file");
const daw = await open(dawState);
check(daw.s.slots.A.values.amp.gain === 81 && !daw.s.slots.A.presetId, "DAW audio wins over newer file");
check(!await reopened.savePreset() && reopened.s.presetError === "presetConflict", "conflict propagated");
await reopened.refreshLibrary();
check(reopened.s.dirty && !reopened.s.slots.A.presetId && reopened.s.slots.A.values.amp.gain === 81,
  "external change keeps current audio as draft");
for (let i = 0; i < 100; i++) {
  s.newName = `Ton ${i}`;
  await first.managePreset("saveAs");
}
await other.refreshLibrary();
check(other.s.presets.filter(p => p.presetId).length === 101 && other.s.presets[other.s.currentPresetIdx].presetId === id,
  "library beyond 99 with stable selection");
await other.managePreset("delete");
check(!files.has(id) && other.s.dirty && !other.s.slots.A.presetId && other.s.slots.A.values.amp.gain === 36,
  "deletion detaches current sound");
check(other.s.slotPreset.B === 1 && other.s.slots.B.factory, "inactive slot preserved");
files.clear();
const ab = await open();
for (const [slot, inTrim, outGain] of [["A", -4, -18], ["B", 6, 10]]) {
  ab.s.activeSlot = slot;
  ab.s.newName = slot;
  ab.s.macros.inTrim = inTrim;
  ab.s.macros.outGain = outGain;
  check(await ab.managePreset("saveAs"), `save ${slot}`);
}
const live = await open();
const pair = live.s;
for (const slot of ["A", "B"]) {
  pair.activeSlot = slot;
  await live.loadPreset(pair.presets.findIndex(p => p.presetId && p.nameRaw === slot));
}
pair.activeSlot = "A";
check(pair.macros.inTrim === -4 && pair.macros.outGain === -18 && !pair.dirty, "A gain survives B recall");
check(await live.savePreset() && files.get(pair.slots.A.presetId).macros.outGain === -18 &&
  project.outGain === -18 && project.inTrim === -4, "A save and native payload use A gain");
pair.activeSlot = "B";
check(pair.macros.inTrim === 6 && pair.macros.outGain === 10, "B unaffected by A save");
pair.macros.outGain = 3;
pair.dirty = true;
pair.activeSlot = "A";
restoreHostState(pair, { ...project, outGain: -8 });
pair.activeSlot = "B";
check(pair.dirty && pair.macros.outGain === 3, "host restore does not touch inactive edits");
check(copyActiveSlot(pair) === "A", "copy B to A");
pair.macros.inTrim = 1;
pair.macros.outGain = -1;
pair.activeSlot = "A";
check(pair.dirty && pair.macros.inTrim === 6 && pair.macros.outGain === 3, "copied macros are independent");
pair.slots.A = recallSlot(pair, pair.presets[0]);
check(pair.macros.inTrim === 0 && pair.macros.outGain === 0, "factory preset does not inherit hot gain");
pair.macros.outGain = 10;
pair.slots.A = recallSlot(pair, { ...pair.presets[0], factory: false, macros: { inTrim: 2 } });
check(pair.macros.inTrim === 2 && pair.macros.outGain === 0, "legacy preset with missing output gain");
check(copyActiveSlot(pair) === "B", "copy A to B");
pair.macros.inTrim = 5;
check(pair.slotMacros.B.inTrim === 2, "A edits do not affect copied B");
console.log("A/B: -18/+10 dB isolation, host payload, save, copy and dirty state passed");
console.log("Preset library: Save As, errors, reopen, shared recall, DAW precedence, conflicts, 101 files and delete passed");
