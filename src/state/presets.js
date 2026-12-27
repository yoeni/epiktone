import { findModel, rigFromModel } from "../catalog/palette.js";
import { clampRig, clone, DEFAULT_CHAIN_ORDER } from "../engine/rig.js";
import { hasUnsavedWork } from "./session.js";

export function presetSnapshot(s, name) {
  const slot = s.activeSlot;
  return clone({
    ...s.slots[slot], factory: false, nameMode: "custom", nameRaw: name,
    moduleUI: s.uiModules[slot], macros: s.macros
  });
}

// Rebuild from known pedal definitions; a portable file is not a trusted session.
export function storedPreset(raw) {
  const rig = rigFromModel(findModel(raw.ampModelId));
  for (const id of DEFAULT_CHAIN_ORDER) {
    rig.enabled[id] = !!raw.enabled[id];
    for (const key of Object.keys(rig.values[id])) {
      const value = raw.values[id][key];
      if (Number.isFinite(value)) rig.values[id][key] = value;
    }
  }
  for (const key of ["tight", "bright", "phaseInvert", "delaySync"]) rig[key] = !!raw[key];
  for (const key of ["bpm", "delayBeatMs"]) {
    if (Number.isFinite(raw[key]) && raw[key] > 0) rig[key] = raw[key];
  }
  if (Array.isArray(raw.chainOrder)) rig.chainOrder = raw.chainOrder.filter(id => DEFAULT_CHAIN_ORDER.includes(id));
  const macros = {};
  if (Number.isFinite(raw.macros?.inTrim)) macros.inTrim = Math.max(-18, Math.min(18, raw.macros.inTrim));
  if (Number.isFinite(raw.macros?.outGain)) macros.outGain = Math.max(-24, Math.min(12, raw.macros.outGain));
  const ui = raw.moduleUI;
  return clampRig({
    ...rig, ampChannel: raw.ampChannel, irId: raw.irId, irVoice: raw.irVoice, irName: String(raw.irName || ""),
    factory: false, nameMode: "custom", nameRaw: raw.nameRaw,
    presetId: raw.presetId, presetRevision: raw.presetRevision, macros,
    moduleUI: ui && typeof ui === "object" && !Array.isArray(ui) ? clone(ui) : {}
  });
}

export function registerWav(s, rig) {
  if (!rig.irId?.startsWith("ir_user_") || s.irLibrary.some(item => item.id === rig.irId)) return;
  s.irLibrary.unshift({ id: rig.irId, name: rig.irName || "Cabinet.wav", kind: "WAV", tone: "user" });
}

function link(rig, preset) {
  rig.factory = false;
  rig.nameMode = "custom";
  rig.nameRaw = preset.nameRaw;
  rig.presetId = preset.presetId;
  rig.presetRevision = preset.presetRevision;
}

// Rows made only because a slot still plays an old, unedited version of a file.
const leftovers = new WeakSet();

// null: the row is gone, so the next project restore makes a new one.
function rowOf(presets, item) {
  const index = presets.indexOf(item);
  return index < 0 ? null : index;
}

export function dropLeftovers(s) {
  const old = s.presets;
  const inUse = [old[s.slotPreset.A], old[s.slotPreset.B]];
  s.presets = old.filter(item => !leftovers.has(item) || inUse.includes(item));
  if (s.presets.length === old.length) return;
  for (const slot of ["A", "B"]) {
    s.slotPreset[slot] = s.presets.indexOf(old[s.slotPreset[slot]]);
    s.hostPreset[slot] = rowOf(s.presets, old[s.hostPreset[slot]]);
  }
}

// Never replace the live sound when another instance changes or removes its file.
export function syncLibrary(s, rawPresets, draftName) {
  const users = rawPresets.map(storedPreset).sort((a, b) =>
    a.nameRaw.localeCompare(b.nameRaw) || a.presetId.localeCompare(b.presetId));
  const current = s.presets;
  const next = current.filter(item => item.factory).concat(users, current.filter(item => !item.factory && !item.presetId));
  const hosts = { A: current[s.hostPreset.A], B: current[s.hostPreset.B] };
  for (const slot of ["A", "B"]) {
    const old = current[s.slotPreset[slot]];
    let index = old.presetId
      ? next.findIndex(item => item.presetId === old.presetId && item.presetRevision === old.presetRevision)
      : next.indexOf(old);
    if (index < 0) {
      const edited = hasUnsavedWork(s, slot);
      link(s.slots[slot], { nameRaw: draftName });
      index = next.push(clone({ ...s.slots[slot], moduleUI: s.uiModules[slot], macros: s.slotMacros[slot] })) - 1;
      if (!edited) leftovers.add(next[index]);
      s.slotDirty[slot] = true;
    }
    s.slotPreset[slot] = index;
  }
  for (const slot of ["A", "B"]) s.hostPreset[slot] = rowOf(next, hosts[slot]);
  s.presets = next;
  dropLeftovers(s);
}

export function commitPreset(s, preset, source, renameOnly = false) {
  let index = s.presets.findIndex(p => p.presetId === preset.presetId);
  if (index < 0) index = s.presets.length;
  s.presets[index] = preset;
  for (const slot of ["A", "B"]) {
    const rig = s.slots[slot];
    if (rig === source || rig.presetId === preset.presetId) {
      link(rig, preset);
      s.slotPreset[slot] = index;
      if (!renameOnly && rig !== source) s.slotDirty[slot] = true;
    }
  }
  return index;
}
