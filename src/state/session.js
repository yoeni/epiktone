import { IR_LIBRARY } from "../catalog/cabinets.js";
import { MODELS, rigFromModel } from "../catalog/palette.js";
import { clampRig, clone, ensureRigDefaults, paramDef } from "../engine/rig.js";
import { registerWav, storedPreset } from "./presets.js";
import { blankRiff } from "./riff.js";
import { MAX_SCALE, MIN_SCALE } from "./uiScale.js";

const SLOTS = ["A", "B"];
const UNDO_LIMIT = 10;
// Everything that changes the sound of a rig. Names and editor state stay out.
const TONE_KEYS = ["values", "enabled", "chainOrder", "ampChannel", "tight", "bright",
  "phaseInvert", "irId", "irVoice", "delaySync", "bpm", "delayBeatMs"];

function defaultMacros() {
  return { inTrim: 0, outGain: 0 };
}

export function gainsDiffer(s, preset) {
  return s.macros.inTrim !== (preset.macros?.inTrim ?? 0) ||
    s.macros.outGain !== (preset.macros?.outGain ?? 0);
}

// Values the player locked win over any tone that is about to be loaded.
export function applyLocks(target, previous, locks) {
  ensureRigDefaults(target);
  if (!previous) return target;
  if (locks.params["delay.time"]) {
    for (const key of ["delaySync", "bpm", "delayBeatMs"]) target[key] = previous[key];
  }
  if (locks.cab) {
    target.irId = previous.irId;
    if (previous.irVoice) target.irVoice = previous.irVoice;
    else delete target.irVoice;
    target.phaseInvert = previous.phaseInvert;
    target.enabled.cab = previous.enabled.cab;
    target.values.cab = clone(previous.values.cab);
  }
  for (const [key, on] of Object.entries(locks.params)) {
    const [module, param] = key.split(".");
    const value = previous.values[module]?.[param];
    if (on && value != null && target.values[module]) target.values[module][param] = value;
  }
  return target;
}

export function toneDiffers(s, rig, preset) {
  const saved = ensureRigDefaults(clone(preset));
  return TONE_KEYS.some(key => JSON.stringify(rig[key]) !== JSON.stringify(saved[key])) || gainsDiffer(s, preset);
}

function toneSignature(s, slot) {
  const rig = s.slots[slot];
  return JSON.stringify([TONE_KEYS.map(key => rig[key]), s.slotMacros[slot]]);
}

// A lock can make a loaded preset differ from its file. That is not the
// player's work, so remember what was loaded and stash only later edits.
export function markLoaded(s) {
  s.slotLoaded[s.activeSlot] = toneSignature(s, s.activeSlot);
}

function snapshot(s, slot) {
  return {
    slot,
    preset: s.presets[s.slotPreset[slot]],
    rig: clone(s.slots[slot]),
    macros: { ...s.slotMacros[slot] },
    moduleUI: clone(s.uiModules[slot])
  };
}

export function hasUnsavedWork(s, slot) {
  return s.slotDirty[slot] && s.slotLoaded[slot] !== toneSignature(s, slot);
}

// Call before a preset, suggestion, import or copy replaces a slot.
export function stashTone(s, slot = s.activeSlot) {
  if (!hasUnsavedWork(s, slot)) return false;
  s.undo.push(snapshot(s, slot));
  if (s.undo.length > UNDO_LIMIT) s.undo.shift();
  return true;
}

// Returns the restored slot. Newer edits take the entry's place, so undo toggles.
export function undoTone(s) {
  const entry = s.undo.pop();
  if (!entry) return null;
  const { slot, preset, rig } = entry;
  if (hasUnsavedWork(s, slot)) s.undo.push(snapshot(s, slot));
  let index = s.presets.indexOf(preset);
  if (index < 0 && preset?.presetId) {
    index = s.presets.findIndex(item => item.presetId === preset.presetId && item.presetRevision === rig.presetRevision);
  }
  if (index < 0) {
    delete rig.presetId;
    delete rig.presetRevision;
    rig.factory = false;
    index = s.presets.push(clone({ ...rig, moduleUI: entry.moduleUI, macros: entry.macros })) - 1;
  }
  s.slots[slot] = ensureRigDefaults(rig);
  s.slotMacros[slot] = entry.macros;
  s.uiModules[slot] = entry.moduleUI;
  s.slotPreset[slot] = index;
  s.slotDirty[slot] = true;
  s.slotLoaded[slot] = "";
  s.tapTimes = [];
  return slot;
}

export function copyActiveSlot(s) {
  const target = s.activeSlot === "A" ? "B" : "A";
  s.slots[target] = clone(s.slots[s.activeSlot]);
  s.slotMacros[target] = { ...s.macros };
  s.uiModules[target] = clone(s.uiModules[s.activeSlot]);
  s.slotPreset[target] = s.currentPresetIdx;
  s.slotDirty[target] = s.dirty;
  s.slotLoaded[target] = s.slotLoaded[s.activeSlot];
  s.lostWav[target] = s.lostWav[s.activeSlot];
  return target;
}

// Editor-only snapshots never become part of the active DSP rig.
export function recallSlot(s, preset, previousUI = {}) {
  const { moduleUI = {}, macros, ...rig } = clone(preset);
  if (!s.locks.inTrim) s.macros.inTrim = macros?.inTrim ?? 0;
  if (!s.locks.params["macro.outGain"]) s.macros.outGain = macros?.outGain ?? 0;
  if (s.locks.cab) moduleUI.cab = clone(previousUI.cab || {});
  s.uiModules[s.activeSlot] = moduleUI;
  s.tapTimes = [];
  s.irError = "";
  s.lostWav[s.activeSlot] = false;
  return ensureRigDefaults(rig);
}

// Travels inside the host state so an editor or app restart restores the whole
// session. The host stores it untouched; the DSP never reads it.
export function editorState(s) {
  const other = s.activeSlot === "A" ? "B" : "A";
  const { decision, ...rig } = s.slots[other];
  const { nameMode, nameRaw, profileId } = s.slots[s.activeSlot];
  const wav = s.irLibrary.find(item => item.id === rig.irId && item.kind === "WAV");
  return clone({
    slot: s.activeSlot,
    name: { nameMode, nameRaw, profileId },
    dirty: s.dirty,
    moduleUI: s.uiModules[s.activeSlot],
    other: { ...rig, irName: wav?.name, dirty: s.slotDirty[other], macros: s.slotMacros[other], moduleUI: s.uiModules[other] },
    midi: s.midiMap,
    ui: { scale: s.uiScale, lang: s.lang },
    locks: { ...s.locks, params: Object.fromEntries(Object.entries(s.locks.params).filter(([, on]) => on)) }
  });
}

const isObject = value => !!value && typeof value === "object" && !Array.isArray(value);

function applyName(rig, name) {
  if (!["model", "palette", "text", "custom", "reference", "profile"].includes(name?.nameMode)) return;
  rig.nameMode = name.nameMode;
  rig.nameRaw = String(name.nameRaw || "");
  rig.profileId = typeof name.profileId === "string" ? name.profileId : null;
}

function findPreset(s, state) {
  return s.presets.findIndex(item => state.presetId
    ? item.presetId === state.presetId && item.presetRevision === state.presetRevision
    : (state.factoryPreset ?? state.factory) && item.factory && item.ampModelId === state.ampModelId);
}

// A tone without a matching preset still needs a row in the list.
function linkSlot(s, slot, index) {
  if (index < 0) {
    index = s.hostPreset[slot] ?? s.presets.length;
    s.hostPreset[slot] = index;
    s.presets[index] = clone({ ...s.slots[slot], macros: s.slotMacros[slot], moduleUI: s.uiModules[slot] });
  }
  s.slotPreset[slot] = index;
}

function restoreOtherSlot(s, slot, raw, state) {
  if (!isObject(raw) || !isObject(raw.values) || !isObject(raw.enabled)) return;
  const source = ensureRigDefaults(clone(raw));
  const rig = storedPreset(source);
  const index = findPreset(s, raw);
  const matched = s.presets[index];
  applyName(rig, matched || raw);
  rig.factory = !!matched?.factory;
  rig.presetId = matched?.presetId;
  rig.presetRevision = matched?.presetRevision;
  s.uiModules[slot] = rig.moduleUI;
  s.slotMacros[slot] = { ...defaultMacros(), ...rig.macros };
  delete rig.moduleUI;
  delete rig.macros;
  const user = String(rig.irId).startsWith("ir_user_");
  s.lostWav[slot] = user && rig.irId !== state.irId && !state.cabinets?.includes?.(rig.irId);
  // The engine rejects a rig whose WAV it does not hold, so play a profile instead.
  if (s.lostWav[slot] || typeof rig.irId !== "string") rig.irId = rigFromModel(MODELS.find(model => model.id === rig.ampModelId) || MODELS[0]).irId;
  else registerWav(s, rig);
  s.slots[slot] = rig;
  linkSlot(s, slot, index);
  s.slotDirty[slot] = !matched || !!raw.dirty || s.lostWav[slot];
  s.slotLoaded[slot] = "";
}

const isParam = key => {
  const [module, param, extra] = key.split(".");
  return extra == null && Object.hasOwn(MODELS[0].values, module) && !!paramDef(module, param);
};

// Projects saved before mappings were stored keep the current ones.
function restoreMidi(s, midi) {
  if (!isObject(midi)) return;
  s.midiMap = Object.fromEntries(Object.entries(midi).filter(([key, cc]) =>
    (["macro.inTrim", "macro.outGain"].includes(key) || isParam(key)) &&
    typeof cc === "string" && /^CC \d{1,3}$/.test(cc) && Number(cc.slice(3)) <= 127));
}

// Returns the saved language; the player's own stored choice may win over it.
function restoreView(s, ui) {
  const { scale, lang } = isObject(ui) ? ui : {};
  if (scale >= MIN_SCALE && scale <= MAX_SCALE) s.uiScale = Number(scale);
  return { lang: ["en", "tr"].includes(lang) ? lang : undefined };
}

function restoreLocks(s, locks) {
  if (!isObject(locks)) return;
  const params = {};
  for (const [key, on] of Object.entries(isObject(locks.params) ? locks.params : {})) {
    if (on && (key === "macro.outGain" || isParam(key))) params[key] = true;
  }
  s.locks = { cab: !!locks.cab, inTrim: !!locks.inTrim, params };
}

export function restoreHostState(s, state) {
  if (!state?.values || !state.enabled) return {};
  const base = MODELS.find(model => model.id === state.ampModelId) || MODELS[0];
  const editor = isObject(state.editor) && SLOTS.includes(state.editor.slot) ? state.editor : null;
  if (editor) {
    s.activeSlot = editor.slot;
    restoreLocks(s, editor.locks);
    restoreMidi(s, editor.midi);
    restoreOtherSlot(s, editor.slot === "A" ? "B" : "A", editor.other, state);
  }
  const index = findPreset(s, state);
  const matched = s.presets[index];
  const rig = rigFromModel(base);
  for (const key of TONE_KEYS) {
    if (state[key] != null) rig[key] = clone(state[key]);
  }
  rig.nameMode = matched?.nameMode || "custom";
  rig.nameRaw = matched?.nameRaw ?? (state.presetName || "Host");
  if (!matched) applyName(rig, editor?.name);
  rig.factory = !!matched?.factory;
  rig.presetId = matched?.presetId;
  rig.presetRevision = matched?.presetRevision;
  rig.decision.edited = true;
  const slot = s.activeSlot;
  s.slots[slot] = clampRig(rig);
  registerWav(s, state);
  s.irError = "";
  s.macros = { inTrim: state.inTrim || 0, outGain: state.outGain || 0 };
  s.outputMuted = !!state.outputMuted;
  s.chainBypass = !!state.bypass;
  s.tunerOpen = s.tunerMuted = false;
  s.uiModules[slot] = clone((isObject(editor?.moduleUI) && editor.moduleUI) || matched?.moduleUI || {});
  s.lostWav[slot] = false;
  s.slotLoaded[slot] = "";
  s.tapTimes = [];
  linkSlot(s, slot, index);
  // Without a preset file the tone exists only in this host state.
  s.dirty = matched ? toneDiffers(s, s.slots[slot], matched) || !!editor?.dirty : !!editor;
  return restoreView(s, editor?.ui);
}

export function blankSteps() {
  return {
    read: { state: "", label: "waiting" },
    stem: { state: "", label: "waiting" },
    measure: { state: "", label: "waiting" },
    map: { state: "", label: "waiting" }
  };
}

export function createSession() {
  const presets = MODELS.map((model) => rigFromModel(model));
  return {
    presets,
    slotPreset: { A: 0, B: 1 },
    slotDirty: { A: false, B: false },
    slotLoaded: { A: "", B: "" },
    hostPreset: { A: null, B: null },
    lostWav: { A: false, B: false },
    undo: [],
    undoNotice: "",
    // Visual-only pedal controls are never serialized into the DSP rig.
    uiModules: { A: {}, B: {} },
    get currentPresetIdx() { return this.slotPreset[this.activeSlot]; },
    set currentPresetIdx(index) { this.slotPreset[this.activeSlot] = index; },
    get dirty() { return this.slotDirty[this.activeSlot]; },
    set dirty(value) { this.slotDirty[this.activeSlot] = value; },
    activeSlot: "A",
    slots: { A: ensureRigDefaults(clone(presets[0])), B: ensureRigDefaults(clone(presets[1])) },
    selectedModule: "amp",
    slotMacros: { A: defaultMacros(), B: defaultMacros() },
    get macros() { return this.slotMacros[this.activeSlot]; },
    set macros(value) { this.slotMacros[this.activeSlot] = { ...value }; },
    locks: {
      cab: false,
      inTrim: false,
      params: {}
    },
    midiMap: {},
    midiListening: null,
    midiError: false,
    clipboardValue: null,
    uiScale: 1,
    lang: "en",
    diSimActive: false,
    tunerMuted: false,
    chainBypass: false,
    outputMuted: false,
    cpu: null,
    nativeRate: 0,
    device: null,
    deviceList: null,
    dspLatency: 0,
    audioBusy: false,
    audioError: "",
    targetString: null, // automatic until a string is explicitly pinned
    audioCfg: { driver: "WASAPI", sr: 48000, buf: 128 },
    audioDraft: { driver: "WASAPI", sr: 48000, buf: 128 },
    irLibrary: IR_LIBRARY.map((ir) => ({ ...ir })),
    tapTimes: [],
    pendingFile: null,
    sourceMode: "guitar",
    refNotice: "",
    refRun: null,
    refUnseen: false,
    pendingMapped: null,
    pendingFeatures: null,
    riff: blankRiff(),
    describeText: "",
    describeMapped: null,
    describeError: "",
    analyzing: false,
    refCanInstall: false,
    installingAnalyzer: false,
    refProgress: null,
    paletteGroup: "all",
    landed: false,
    modal: null,
    refError: "",
    refErrorDetail: "",
    refSteps: blankSteps(),
    newName: "",
    newError: "",
    presetMode: "saveAs",
    presetBusy: false,
    presetError: "",
    irError: "",
    irRequest: 0,
    irLoading: false,
    dragOver: false,
    tunerOpen: false,
    tunerHint: "idle",
    clipped: false
  };
}
