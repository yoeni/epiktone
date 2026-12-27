// Two open instances share one preset folder. The in-memory list may be old.
import test from "node:test";
import assert from "node:assert/strict";
import { clone } from "../src/engine/rig.js";
import { presetActions } from "../src/state/presetActions.js";
import { createSession, markLoaded, recallSlot, stashTone, undoTone } from "../src/state/session.js";

async function open(irs = {}) {
  const files = new Map();
  const base = createSession().presets[0];
  for (const id of ["a", "b", "c"]) {
    files.set(id, { ...clone(base), factory: false, presetId: id, presetRevision: "1", nameRaw: id, irId: irs[id] || base.irId, irName: "x.wav" });
  }
  const s = createSession();
  const host = {
    async preset({ action, id, revision }) {
      if (action === "list") return { presets: clone([...files.values()]) };
      if (files.get(id)?.presetRevision !== revision) return { error: "presetConflict" };
      return { rig: clone(files.get(id)) };
    }
  };
  const actions = presetActions({
    s, host, t: key => key, refresh() {}, say() {}, publish() {},
    apply(index) {
      s.currentPresetIdx = index;
      s.slots[s.activeSlot] = recallSlot(s, s.presets[index]);
    }
  });
  await actions.refreshLibrary();
  const at = id => s.presets.findIndex(p => p.presetId === id);
  await actions.loadPreset(at("a"));
  return { s, files, at, ...actions };
}
const current = s => s.presets[s.currentPresetIdx].presetId;

test("next loads the version another instance saved", async () => {
  const { s, files, loadPreset } = await open();
  Object.assign(files.get("b"), { presetRevision: "2" }).values.amp.gain = 99;
  await loadPreset(s.currentPresetIdx + 1, 1);
  assert.equal(current(s), "b");
  assert.equal(s.slots.A.values.amp.gain, 99);
  assert.equal(s.slots.A.presetRevision, "2");
  assert.equal(s.presetError, "");
});

for (const [label, irs] of [["plain", {}], ["WAV", { b: "ir_user_1" }]]) {
  test(`next and previous step over a deleted ${label} preset`, async () => {
    const forward = await open(irs);
    forward.files.delete("b");
    await forward.loadPreset(forward.s.currentPresetIdx + 1, 1);
    assert.equal(current(forward.s), "c");
    const back = await open(irs);
    await back.loadPreset(back.at("c"));
    back.files.delete("b");
    await back.loadPreset(back.s.currentPresetIdx - 1, -1);
    assert.equal(current(back.s), "a");
  });

  test(`choosing a deleted ${label} preset reports it and keeps the sound`, async () => {
    const { s, files, at, loadPreset } = await open(irs);
    s.slots.A.values.amp.gain = 61;
    files.delete("b");
    await loadPreset(at("b"));
    assert.equal(s.presetError, "presetGone");
    assert.equal(s.slots.A.values.amp.gain, 61);
    assert.equal(at("b"), -1);
  });
}

test("the arrows wrap when every later preset was deleted", async () => {
  const { s, files, loadPreset } = await open();
  files.delete("b");
  files.delete("c");
  await loadPreset(s.currentPresetIdx + 1, 1);
  assert.equal(s.currentPresetIdx, 0);
});

test("a listed preset whose file cannot be loaded does not retry forever", async () => {
  for (const step of [1, 0]) {
    const { s, files, at, loadPreset } = await open({ b: "ir_user_1" });
    // The host lists the header, but refuses the damaged WAV with a conflict.
    const get = files.get.bind(files);
    let loads = 0;
    files.get = id => {
      if (id === "b" && ++loads > 20) throw new Error("retry loop");
      return id === "b" ? undefined : get(id);
    };
    await loadPreset(at("b"), step);
    assert.ok(loads <= 2, `${loads} loads`);
    assert.equal(current(s), step ? "c" : "a");
    assert.equal(s.presetError, step ? "" : "presetInvalid");
  }
});

const drafts = s => s.presets.filter(p => !p.factory && !p.presetId);
const change = (files, id) => { files.get(id).presetRevision += "x"; };

test("an unedited old version is listed only while a slot plays it", async () => {
  const { s, files, at, loadPreset, refreshLibrary } = await open();
  markLoaded(s);
  for (let i = 0; i < 3; i++) {
    change(files, "a");
    await refreshLibrary();
    assert.equal(drafts(s).length, 1, "the sound being played keeps a row");
    assert.equal(s.presets[s.currentPresetIdx], drafts(s)[0]);
    await loadPreset(at("a"));
    markLoaded(s);
    assert.equal(drafts(s).length, 0);
    assert.equal(current(s), "a");
  }
});

test("the other slot keeps its old version, and indices stay right", async () => {
  const { s, files, at, loadPreset, refreshLibrary } = await open();
  s.activeSlot = "B";
  await loadPreset(at("a"));
  files.delete("a");
  await refreshLibrary();
  const inA = s.presets[s.slotPreset.A];
  await loadPreset(at("c"));
  assert.equal(current(s), "c");
  assert.equal(s.presets[s.slotPreset.A], inA);
  assert.equal(drafts(s).length, 1);
  s.activeSlot = "A";
  await loadPreset(0);
  assert.equal(drafts(s).length, 0);
  assert.equal(s.presets[s.slotPreset.B].presetId, "c");
});

test("edited tones and suggestions keep their rows", async () => {
  const { s, files, at, loadPreset, refreshLibrary } = await open();
  s.slots.A.values.amp.gain = 77;
  s.dirty = true;
  s.presets.push({ ...clone(s.presets[0]), factory: false, nameRaw: "suggestion" });
  change(files, "a");
  await refreshLibrary();
  await loadPreset(at("b"));
  await refreshLibrary();
  assert.deepEqual(drafts(s).map(p => p.values.amp.gain).includes(77), true);
  assert.equal(drafts(s).length, 2);
});

test("edits made after the file changed come back with undo", async () => {
  const { s, files, at, loadPreset, refreshLibrary } = await open();
  markLoaded(s);
  change(files, "a");
  await refreshLibrary();
  s.slots.A.values.amp.gain = 78;
  stashTone(s);
  await loadPreset(at("b"));
  assert.equal(undoTone(s), "A");
  assert.equal(s.slots.A.values.amp.gain, 78);
  assert.equal(s.presets[s.slotPreset.A].values.amp.gain, 78);
});

test("a second project restore after its row was removed still finds a row", async () => {
  const { s, files, at, loadPreset, refreshLibrary } = await open();
  const row = s.presets.push({ ...clone(s.slots.A), presetId: "gone", presetRevision: "0" }) - 1;
  s.hostPreset.A = s.slotPreset.A = row;
  await refreshLibrary();
  assert.ok(s.hostPreset.A === null || s.presets[s.hostPreset.A], `host row ${s.hostPreset.A}`);
  await loadPreset(at("b"));
  assert.ok(s.hostPreset.A === null || s.presets[s.hostPreset.A], `host row ${s.hostPreset.A}`);
});
