// Replacing or reopening a tone must never silently lose the player's work.
import test from "node:test";
import assert from "node:assert/strict";
import { pushNativeState } from "../src/engine/host.js";
import { clone } from "../src/engine/rig.js";
import {
  copyActiveSlot, createSession, editorState, markLoaded, recallSlot, restoreHostState, stashTone, toneDiffers, undoTone
} from "../src/state/session.js";
import { syncLibrary } from "../src/state/presets.js";

function load(s, index) {
  stashTone(s);
  s.currentPresetIdx = index;
  s.slots[s.activeSlot] = recallSlot(s, s.presets[index]);
  s.dirty = toneDiffers(s, s.slots[s.activeSlot], s.presets[index]);
  markLoaded(s);
}

function edit(s, gain) {
  s.slots[s.activeSlot].values.amp.gain = gain;
  s.dirty = true;
}

// What the native host keeps: the pushed JSON, unchanged.
function hostSnapshot(s) {
  let saved;
  globalThis.window = { epiktoneHost: { kind: "vst3", pushState: data => { saved = clone(data); } } };
  pushNativeState(s.slots[s.activeSlot], s.macros, { editor: editorState(s) });
  return saved;
}

test("an edited tone comes back after preset switches", () => {
  const s = createSession();
  markLoaded(s);
  edit(s, 91);
  s.macros.outGain = -7;
  load(s, 1);
  load(s, 2);
  assert.equal(s.undo.length, 1, "untouched presets are not stashed");
  assert.equal(undoTone(s), "A");
  assert.equal(s.slots.A.values.amp.gain, 91);
  assert.equal(s.macros.outGain, -7);
  assert.equal(s.currentPresetIdx, 0);
  assert.ok(s.dirty);
  assert.equal(undoTone(s), null);
});

test("undo keeps newer edits instead of trading one loss for another", () => {
  const s = createSession();
  edit(s, 91);
  load(s, 1);
  edit(s, 12);
  undoTone(s);
  assert.equal(s.slots.A.values.amp.gain, 91);
  undoTone(s);
  assert.equal(s.slots.A.values.amp.gain, 12);
});

test("a copy over an edited slot can be undone without switching slots", () => {
  const s = createSession();
  s.slots.B.values.amp.gain = 77;
  s.slotDirty.B = true;
  stashTone(s, "B");
  copyActiveSlot(s);
  assert.notEqual(s.slots.B.values.amp.gain, 77);
  assert.equal(undoTone(s), "B");
  assert.equal(s.slots.B.values.amp.gain, 77);
  assert.equal(s.activeSlot, "A");
});

test("undo survives a library refresh that moves or removes the preset", () => {
  const s = createSession();
  const user = { ...clone(s.presets[0]), factory: false, presetId: "u1", presetRevision: "1", nameMode: "custom", nameRaw: "Mine" };
  syncLibrary(s, [user], "Draft");
  load(s, s.presets.findIndex(p => p.presetId === "u1"));
  edit(s, 88);
  load(s, 1);
  syncLibrary(s, [], "Draft");
  undoTone(s);
  assert.equal(s.slots.A.values.amp.gain, 88);
  assert.ok(s.presets[s.currentPresetIdx] && !s.presets[s.currentPresetIdx].factory);
  assert.ok(!s.slots.A.presetId, "a deleted file is not linked again");
});

test("a value held by a lock marks the loaded preset as changed", () => {
  const s = createSession();
  const rig = recallSlot(s, s.presets[1]);
  assert.equal(toneDiffers(s, rig, s.presets[1]), false);
  rig.values.amp.gain = 99;
  assert.equal(toneDiffers(s, rig, s.presets[1]), true);
});

test("both slots, locks, names and dirty marks survive an editor reopen", () => {
  const s = createSession();
  s.locks.cab = true;
  s.locks.params["amp.gain"] = true;
  s.uiModules.A = { cab: { sideA: -1 } };
  edit(s, 64);
  s.activeSlot = "B";
  Object.assign(s.slots.B, { nameMode: "palette", factory: false });
  s.macros = { inTrim: 3, outGain: -5 };
  edit(s, 71);
  const next = createSession();
  restoreHostState(next, hostSnapshot(s));
  assert.equal(next.activeSlot, "B");
  assert.equal(next.slots.B.values.amp.gain, 71);
  assert.equal(next.slots.B.nameMode, "palette");
  assert.deepEqual({ ...next.macros }, { inTrim: 3, outGain: -5 });
  assert.equal(next.slots.A.values.amp.gain, 64);
  assert.equal(next.uiModules.A.cab.sideA, -1);
  assert.deepEqual(next.slotDirty, { A: true, B: true });
  assert.equal(next.slotPreset.A, 0, "an edited factory tone keeps its preset");
  assert.ok(next.locks.cab && next.locks.params["amp.gain"] && !next.locks.inTrim);
});

test("a project saved by an older version still loads", () => {
  const s = createSession();
  edit(s, 64);
  const old = hostSnapshot(s);
  delete old.editor;
  const next = createSession();
  next.locks.cab = true;
  next.slots.B.values.amp.gain = 33;
  restoreHostState(next, old);
  assert.equal(next.slots.A.values.amp.gain, 64);
  assert.equal(next.slots.B.values.amp.gain, 33);
  assert.ok(next.locks.cab);
  for (const editor of [null, 4, "x", {}, { slot: "C", other: { values: 3 }, locks: [] }, { slot: "A", other: { values: {}, enabled: {} }, locks: { params: { "no.pe": true } } }]) {
    const odd = createSession();
    restoreHostState(odd, { ...old, editor });
    assert.equal(odd.slots.A.values.amp.gain, 64);
    assert.ok(!odd.locks.params["no.pe"]);
  }
});

test("the other slot never points at a WAV the host does not hold", () => {
  const s = createSession();
  s.irLibrary.unshift({ id: "ir_user_9", name: "Mine.wav", kind: "WAV", tone: "user" });
  s.slots.B.irId = "ir_user_9";
  const saved = hostSnapshot(s);
  const lost = createSession();
  restoreHostState(lost, saved);
  assert.ok(!lost.slots.B.irId.startsWith("ir_user_"));
  assert.ok(lost.lostWav.B && lost.slotDirty.B);
  const kept = createSession();
  restoreHostState(kept, { ...saved, cabinets: ["ir_user_9"] });
  assert.equal(kept.slots.B.irId, "ir_user_9");
  assert.equal(kept.irLibrary[0].name, "Mine.wav");
});

test("MIDI mappings survive a restart and damaged ones are dropped", () => {
  const s = createSession();
  s.midiMap = { "amp.gain": "CC 21", "macro.outGain": "CC 7" };
  const saved = hostSnapshot(s);
  const next = createSession();
  restoreHostState(next, saved);
  assert.deepEqual(next.midiMap, s.midiMap);

  saved.editor.midi = {
    "amp.gain": "CC 128", "amp.bass": "CC -1", "amp.mid": 5, "amp.treble": { cc: 1 }, "amp.presence": "CC 1x",
    "no.pe": "CC 3", "macro.nope": "CC 4", "__proto__.x": "CC 5", "macro.inTrim": "CC 0", "delay.time": "CC 127"
  };
  const cleaned = createSession();
  restoreHostState(cleaned, saved);
  assert.deepEqual(cleaned.midiMap, { "macro.inTrim": "CC 0", "delay.time": "CC 127" });

  for (const midi of [undefined, null, "CC 1", ["CC 1"]]) {
    const kept = createSession();
    kept.midiMap = { "amp.gain": "CC 9" };
    restoreHostState(kept, { ...saved, editor: { ...saved.editor, midi } });
    assert.deepEqual(kept.midiMap, { "amp.gain": "CC 9" }, "older projects leave the current mapping alone");
  }
});

test("window scale and language come back with the session", () => {
  const s = createSession();
  s.uiScale = 1.25;
  s.lang = "tr";
  const saved = hostSnapshot(s);
  const next = createSession();
  assert.equal(restoreHostState(next, saved).lang, "tr");
  assert.equal(next.uiScale, 1.25);

  for (const ui of [undefined, null, "x", { scale: "big", lang: "de" }, { scale: 40 }, { scale: 0 }]) {
    const kept = createSession();
    kept.uiScale = 1.1;
    const view = restoreHostState(kept, { ...saved, editor: { ...saved.editor, ui } });
    assert.deepEqual([kept.uiScale, view.lang], [1.1, undefined], JSON.stringify(ui));
  }
});
