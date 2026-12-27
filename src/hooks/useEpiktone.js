import { useCallback, useEffect, useRef, useState } from "react";
import { rigFromModel } from "../catalog/palette.js";
import { separateMix } from "../engine/extract.js";
import { measure } from "../engine/measure.js";
import { mapFeaturesToRig, matchText } from "../engine/match.js";
import {
  hostAudio,
  hostKind,
  installNativeBridge,
  isNativeHost,
  onNativeMeters,
  openNativeAudioSettings,
  setNativeUiScale
} from "../engine/host.js";
import { preview } from "../engine/preview.js";
import { createPitchTracker, targetReading } from "../engine/tuner.js";
import { clone, ensureRigDefaults, normalizeChainOrder, quantize } from "../engine/rig.js";
import { flagActive, PEDALS, PEDAL_BY_ID } from "../pedals/index.js";
import { rigTitle } from "../i18n.js";
import { useI18n } from "../I18nProvider.jsx";
import {
  applyLocks, copyActiveSlot, createSession, editorState, markLoaded, recallSlot, restoreHostState, stashTone, toneDiffers, undoTone
} from "../state/session.js";
import { compareRiff, matchRiff, riffMatcherReady } from "../engine/riffMatch.js";
import {
  acceptDifferent, blankRiff, closeHiddenRiff, finishRiff, hearRiff, receiveRiff, resetRiff, riffActive, riffAvailability, startRiff
} from "../state/riff.js";
import { registerWav } from "../state/presets.js";
import { cancelReference, clearReference, installAnalyzer, openReference, runReference } from "../state/reference.js";
import { presetActions } from "../state/presetActions.js";
import { deviceReadout, receiveDevice } from "../state/audioDevice.js";
import { latencyMs } from "../state/format.js";
import { clampScale } from "../state/uiScale.js";

export function useEpiktone() {
  const { t, suggestions, lang, setLang: storeLang, restoreLang } = useI18n();
  const session = useRef(null);
  if (session.current === null) {
    session.current = createSession();
    session.current.diSimActive = !isNativeHost();
    preview.setEditorState(() => editorState(session.current));
    preview.setIrResolver((id) => session.current.irLibrary.find((ir) => ir.id === id) || null);
  }
  const s = session.current;
  s.lang = lang;
  const rig = ensureRigDefaults(s.slots[s.activeSlot]);
  const [, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const [meter, setMeter] = useState({
    inPeak: 0,
    outPeak: 0,
    inDb: -60,
    outDb: -60,
    compGrDb: 0,
    gateOpen: true,
    active: false
  });
  const [playing, setPlaying] = useState(false);
  const [tapFlash, setTapFlash] = useState(false);
  const pulseEnabled = rig.enabled.delay && !s.chainBypass;
  const pulseMs = rig.values.delay.time;
  useEffect(() => {
    if (!pulseEnabled) return;
    let off;
    function pulse() {
      setTapFlash(true);
      clearTimeout(off);
      off = setTimeout(() => setTapFlash(false), Math.min(95, pulseMs / 2));
    }
    pulse();
    const timer = setInterval(pulse, pulseMs);
    return () => { clearInterval(timer); clearTimeout(off); };
  }, [pulseEnabled, pulseMs]);
  const pitchTracker = useRef(null);
  const [pitch, setPitch] = useState(null);
  const tunerFrame = targetReading(pitch, s.targetString);
  const [live, setLive] = useState(null);
  const [copyFlash, setCopyFlash] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const songInput = useRef(null);
  const irInput = useRef(null);

  const say = useCallback((key, params) => setLive({ key, params: params || {} }), []);
  // Names, locks and the other slot travel with every push, so publish them too.
  function publish() {
    preview.setRig(s.slots[s.activeSlot], s.macros);
  }

  const library = presetActions({
    s, t, host: window.epiktoneHost, refresh, say, apply: applyPreset,
    publish
  });
  const { loadPreset, managePreset, setPresetMode, refreshLibrary } = library;

  const riffAvailable = riffAvailability(hostKind(), window.epiktoneHost, riffMatcherReady);
  const riff = {
    s, refresh, say, host: window.epiktoneHost, matcher: { matchRiff, compareRiff },
    play: (tone, macros) => preview.setRig(tone, macros),
    decode: async (wavUrl) => preview.decodeFile(await hostAudio(wavUrl)),
    cabName: (base) => t("riff.cabName", {
      name: s.irLibrary.find((item) => item.id === base.irId && item.kind === "WAV")?.name || t(`ir.${base.irId}.name`)
    }).slice(0, 255)
  };

  // Every render: Escape, a click outside and other windows all end up here.
  useEffect(() => closeHiddenRiff(riff));

  useEffect(() => {
    preview.onMeter((next) => {
      if (isNativeHost()) return;
      if (s.diSimActive && !preview.isPlaying()) return;
      setMeter({
        ...next,
        compGrDb: next.compGrDb || 0,
        gateOpen: next.gateOpen != null ? next.gateOpen : true
      });
      if (next.outPeak > 0.98) s.clipped = true;
    });
    preview.onEnded(() => setPlaying(false));
    installNativeBridge();
    onNativeMeters((event) => {
      s.dspLatency = event.dspLatency;
      if (event.device && receiveDevice(s, event.device)) audioCommand("list");
      if (event.library) library.receiveLibrary(event.library);
      if (event.riff) receiveRiff(riff, event.riff);
      if (event.restore) {
        if (event.state) {
          resetRiff(riff, true);
          const scale = s.uiScale;
          restoreLang(restoreHostState(s, event.state).lang);
          if (s.uiScale !== scale) setNativeUiScale(s.uiScale, true);
          pitchTracker.current = null;
          setPitch(null);
          preview.restoreRig(s.slots[s.activeSlot], s);
        } else preview.setRig(s.slots[s.activeSlot], s.macros);
      }
      s.cpu = event.cpu;
      s.nativeRate = event.sampleRate || 0;
      setMeter({
        inPeak: event.inPeak,
        outPeak: event.outPeak,
        inDb: event.inDb,
        outDb: event.outDb,
        compGrDb: event.compGrDb || 0,
        gateOpen: event.gateOpen != null ? event.gateOpen : true,
        active: true
      });
      if (event.outPeak > 0.98) s.clipped = true;
      if (s.tunerOpen && pitchTracker.current) {
        setPitch(pitchTracker.current(event.tuner || { rms: 0 }));
      }
    });
    if (isNativeHost() && window.epiktoneHost.requestState) window.epiktoneHost.requestState();
    else preview.setRig(s.slots[s.activeSlot], s.macros);
    return () => {
      preview.stopTuner();
      preview.onMeter(null);
      preview.onEnded(null);
      onNativeMeters(null);
    };
  }, [s, refresh]);

  // Silent Guitar Pick Envelope Telemetry Simulator (for Browser / UI inspection when no audio is playing)
  useEffect(() => {
    if (!s.diSimActive) return undefined;
    let raf = 0;
    let env = 0.04;
    let lastStrum = performance.now();
    let nextInterval = 420;
    const loop = (now) => {
      if (!preview.isPlaying() && !isNativeHost()) {
        if (now - lastStrum > nextInterval) {
          env = Math.min(0.95, 0.35 + Math.random() * 0.55);
          lastStrum = now;
          nextInterval = 240 + Math.random() * 520;
        } else {
          env *= 0.935;
        }
        const curRig = s.slots[s.activeSlot];
        const trimGain = Math.pow(10, (s.macros.inTrim || 0) / 20);
        const inPeak = Math.min(1, env * trimGain);
        const inDb = inPeak > 0.0002 ? 20 * Math.log10(inPeak) : -60;
        const muted = s.outputMuted || s.tunerMuted || (!s.chainBypass && curRig.enabled.amp && !curRig.values.amp.master);
        const gateOpen = muted || s.chainBypass || !curRig.enabled.gate || inDb >= curRig.values.gate.thresh;
        let compGrDb = 0;
        if (!muted && !s.chainBypass && curRig.enabled.comp && gateOpen && inDb > curRig.values.comp.thresh) {
          const over = inDb - curRig.values.comp.thresh;
          compGrDb = over * (1 - 1 / Math.max(1, curRig.values.comp.ratio));
        }
        const ampBoost = curRig.enabled.amp ? (0.65 + curRig.values.amp.gain * 0.0075) * curRig.values.amp.master / 100 : 1;
        const gated = gateOpen ? inPeak : inPeak * (1 - curRig.values.gate.range / 100);
        const outRaw = muted ? 0 : s.chainBypass ? inPeak : Math.tanh(gated * ampBoost * 10 ** (s.macros.outGain / 20));
        const outDb = outRaw > 0.0002 ? 20 * Math.log10(outRaw) : -60;
        setMeter({
          inPeak,
          outPeak: outRaw,
          inDb,
          outDb,
          compGrDb,
          gateOpen,
          active: true
        });
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [s, s.diSimActive]);

  useEffect(() => {
    if (!s.midiError) return;
    const timer = window.setTimeout(() => { s.midiError = false; refresh(); }, 4000);
    return () => window.clearTimeout(timer);
  }, [s, s.midiError, refresh]);

  useEffect(() => {
    if (!s.undoNotice) return;
    const timer = window.setTimeout(() => { s.undoNotice = ""; refresh(); }, 6000);
    return () => window.clearTimeout(timer);
  }, [s, s.undoNotice, refresh]);

  // Subscribe on demand, not on every telemetry frame.
  const midiActive = !!s.midiListening || Object.keys(s.midiMap).length > 0;
  useEffect(() => {
    if (!midiActive) return;
    let access = null;
    let cancelled = false;
    function midiUnavailable() {
      if (cancelled || !s.midiListening) return;
      s.midiListening = null;
      s.midiError = true;
      say("error.midi");
      refresh();
    }
    function onMidiMessage(event) {
      const data = event.data;
      if (!data || data.length < 3) return;
      const status = data[0] & 0xf0;
      if (status !== 0xb0) return; // Control Change
      const cc = data[1];
      const val = data[2] / 127;
      if (s.midiListening) {
        s.midiMap[s.midiListening] = `CC ${cc}`;
        s.midiListening = null;
        publish();
        refresh();
        return;
      }
      if (s.riff.heard) return; // a comparison is playing, not the slot
      Object.entries(s.midiMap).forEach(([targetKey, mappedCc]) => {
        if (mappedCc !== `CC ${cc}`) return;
        const [mod, paramKey] = targetKey.split(".");
        if (mod === "macro") {
          if (paramKey === "inTrim" && !s.locks.inTrim) setInTrim(-18 + val * 36);
          if (paramKey === "outGain") setOutGain(-24 + val * 36);
        } else if (PEDAL_BY_ID[mod]) {
          const def = PEDAL_BY_ID[mod].params.find((p) => p.k === paramKey);
          if (def && !s.locks.params[targetKey]) {
            setParam(mod, paramKey, def.min + val * (def.max - def.min));
          }
        }
      });
    }
    if (!navigator.requestMIDIAccess) midiUnavailable();
    else navigator.requestMIDIAccess().then((midi) => {
      if (cancelled) return;
      access = midi;
      if (!midi.inputs.size) midiUnavailable();
      access.inputs.forEach((input) => { input.onmidimessage = onMidiMessage; });
    }).catch(midiUnavailable);
    return () => {
      cancelled = true;
      if (access) access.inputs.forEach((input) => { input.onmidimessage = null; });
    };
  }, [midiActive, s.midiListening, rig, s, refresh, say]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (s.midiListening) {
          s.midiListening = null;
          refresh();
          return;
        }
        if (s.modal) {
          s.modal = null;
          refresh();
        }
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z" && !s.modal &&
          !event.target.closest?.("input, textarea, [contenteditable=true]")) {
        event.preventDefault();
        undoReplace();
        return;
      }
      if (event.shiftKey && !event.defaultPrevented && !s.modal && !contextMenu &&
          !event.target.closest?.("input, textarea, select, [role=slider], [contenteditable=true]")) {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          const order = normalizeChainOrder(rig.chainOrder);
          const idx = order.indexOf(s.selectedModule);
          const nextIdx = idx + (event.key === "ArrowLeft" ? -1 : 1);
          if (idx >= 0 && nextIdx >= 0 && nextIdx < order.length) {
            event.preventDefault();
            reorderChain(idx, nextIdx);
          }
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function markDirty() {
    s.dirty = true;
    if (rig.decision) rig.decision.edited = true;
  }

  function patchModuleUI(id, patch) {
    const ui = s.uiModules[s.activeSlot];
    ui[id] = { ...ui[id], ...patch };
    s.dirty = true;
    publish();
    refresh();
  }

  function noteReplaced() {
    s.undoNotice = rigTitle(s.undo.at(-1).preset, t);
    say("undo.replaced", { name: s.undoNotice });
  }

  function undoReplace() {
    const slot = undoTone(s);
    if (!slot) return;
    s.undoNotice = "";
    publish();
    say("undo.restored", { name: rigTitle(s.presets[s.slotPreset[slot]], t), slot });
    refresh();
  }

  // `exact`: the locks are already part of this tone.
  function pushPreset(nextRig, sameTone = false, exact = false) {
    const replaced = !sameTone && stashTone(s);
    const prevRig = s.slots[s.activeSlot];
    const copy = exact ? clone(nextRig) : applyLocks(clone(nextRig), prevRig, s.locks);
    copy.factory = false;
    s.presets.push(copy);
    s.currentPresetIdx = s.presets.length - 1;
    s.slots[s.activeSlot] = recallSlot(s, copy, s.uiModules[s.activeSlot]);
    s.dirty = isNativeHost();
    s.slotLoaded[s.activeSlot] = "";
    s.selectedModule = "amp";
    s.landed = true;
    preview.setRig(s.slots[s.activeSlot], s.macros);
    refresh();
    window.setTimeout(() => {
      s.landed = false;
      refresh();
    }, 900);
    if (replaced) noteReplaced();
    else say("live.applied", { useRigTitle: true });
  }

  function applyPreset(next) {
    const replaced = stashTone(s);
    const prevRig = s.slots[s.activeSlot];
    s.currentPresetIdx = next;
    const preset = s.presets[next];
    s.slots[s.activeSlot] = applyLocks(recallSlot(s, preset, s.uiModules[s.activeSlot]), prevRig, s.locks);
    s.dirty = toneDiffers(s, s.slots[s.activeSlot], preset);
    markLoaded(s);
    if (replaced) noteReplaced();
    preview.setRig(s.slots[s.activeSlot], s.macros);
    refresh();
  }

  function selectSlot(slot) {
    if (slot !== "A" && slot !== "B") return;
    s.tapTimes = [];
    s.activeSlot = slot;
    s.irError = s.lostWav[slot] ? "wavLost" : "";
    const current = ensureRigDefaults(s.slots[slot]);
    preview.setRig(current, s.macros);
    refresh();
  }

  function setParam(moduleKey, key, next) {
    const lockId = `${moduleKey}.${key}`;
    if (s.locks.params[lockId]) return;
    if (moduleKey === "cab" && s.locks.cab) return;
    const def = PEDAL_BY_ID[moduleKey].params.find((item) => item.k === key);
    if (!def) return;
    const q = quantize(def, next);
    if (q === rig.values[moduleKey][key]) return;
    rig.values[moduleKey][key] = q;
    if (lockId === "delay.time") {
      rig.delaySync = false;
      delete rig.delayBeatMs;
      s.tapTimes = [];
    }
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function reorderChain(fromIndex, toIndex) {
    const order = [...normalizeChainOrder(rig.chainOrder)];
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= order.length || toIndex >= order.length || fromIndex === toIndex) return;
    const [moved] = order.splice(fromIndex, 1);
    order.splice(toIndex, 0, moved);
    rig.chainOrder = order;
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function toggleLockCab() {
    s.locks.cab = !s.locks.cab;
    publish();
    refresh();
  }

  function toggleLockTrim() {
    s.locks.inTrim = !s.locks.inTrim;
    publish();
    refresh();
  }

  function toggleParamLock(lockKey) {
    s.locks.params[lockKey] = !s.locks.params[lockKey];
    publish();
    refresh();
  }

  function assignMidiCc(targetKey, ccLabel) {
    if (!ccLabel) {
      delete s.midiMap[targetKey];
      s.midiListening = null;
    } else if (ccLabel === "listen") {
      s.midiError = false;
      s.midiListening = targetKey;
    } else {
      s.midiMap[targetKey] = ccLabel;
    }
    publish();
    refresh();
  }

  function setUiScale(nextScale) {
    const scale = clampScale(nextScale);
    // Also when nothing changed: the window may be smaller than the choice.
    setNativeUiScale(scale);
    if (s.uiScale === scale) return;
    s.uiScale = scale;
    publish();
    refresh();
  }

  function setLang(next) {
    storeLang(next);
    s.lang = next;
    publish();
  }

  function toggleDiSim() {
    s.diSimActive = !s.diSimActive;
    if (!s.diSimActive && !preview.isPlaying() && !isNativeHost()) {
      setMeter({ inPeak: 0, outPeak: 0, inDb: -60, outDb: -60, compGrDb: 0, gateOpen: true, active: false });
    }
    refresh();
  }

  function openContextMenu(info) {
    setContextMenu(info);
  }

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  function copyParamValue(val) {
    s.clipboardValue = val;
    refresh();
  }

  function openModal(name) {
    s.modal = name;
    refresh();
  }

  function closeModal() {
    s.modal = null;
    refresh();
  }

  function analyzeReference() {
    return runReference({
      s, refresh, say, native: isNativeHost(),
      deps: {
        separate: separateMix,
        decode: file => preview.decodeFile(file),
        measure,
        map: mapFeaturesToRig,
        wait: () => new Promise(resolve => window.setTimeout(resolve, 50))
      }
    });
  }

  function cancelAnalysis() {
    if (cancelReference(s)) say("ref.cancelled");
    refresh();
  }

  function runDescribe() {
    const result = matchText(s.describeText);
    if (!result.ok) {
      s.describeMapped = null;
      s.describeError = result.error;
      say(`error.${result.error}`);
      refresh();
      return;
    }
    s.describeError = "";
    s.describeMapped = ensureRigDefaults(result.rig);
    say("describe.matched", { modelId: result.rig.decision.modelId });
    refresh();
  }

  async function toggleTuner() {
    const open = !s.tunerOpen;
    s.tunerOpen = open;
    pitchTracker.current = open ? createPitchTracker() : null;
    setPitch(null);
    if (!open && s.tunerMuted) toggleTunerMute();
    if (isNativeHost()) {
      preview.stopTuner();
      preview.setTunerListen(open);
      s.tunerHint = open ? "listeningNative" : "idleNative";
      refresh();
      return;
    }
    if (!open) {
      preview.stopTuner();
      s.tunerHint = "idle";
      refresh();
      return;
    }
    refresh();
    try {
      const started = await preview.startTuner(frame => setPitch(pitchTracker.current(frame)));
      if (!started || !s.tunerOpen) return;
      s.tunerHint = "listening";
      refresh();
    } catch (err) {
      if (!s.tunerOpen) return;
      s.tunerHint = "denied";
      say("live.micDenied");
      refresh();
    }
  }

  function savePreset() {
    if (isNativeHost()) return library.savePreset();
    s.presets[s.currentPresetIdx] = clone({ ...rig, moduleUI: s.uiModules[s.activeSlot], macros: s.macros });
    s.dirty = false;
    say("saved");
    refresh();
    return true;
  }

  function openNew() {
    setPresetMode("saveAs");
  }

  function copyAcross() {
    const replaced = stashTone(s, s.activeSlot === "A" ? "B" : "A");
    const target = copyActiveSlot(s);
    publish();
    setCopyFlash(true);
    window.setTimeout(() => setCopyFlash(false), 700);
    if (replaced) noteReplaced();
    else say("live.copied", { from: s.activeSlot, to: target });
  }

  function openDescribe() {
    s.describeError = "";
    s.describeMapped = null;
    openModal("describe");
  }

  function openExtract() {
    openReference(s);
    refresh();
  }

  function installAnalyzerComponent() {
    if (isNativeHost()) return installAnalyzer({ s, refresh, say, host: window.epiktoneHost });
  }

  function cancelInstall() {
    window.epiktoneHost?.releaseAnalyzer?.();
  }

  function audioCommand(action) {
    if (hostKind() !== "standalone" || s.audioBusy) return;
    if (action === "test" && (s.outputMuted || s.tunerMuted)) return;
    s.audioBusy = action;
    s.audioError = "";
    const request = { action };
    if (action === "apply" || action === "connect") Object.assign(request, s.audioDraft);
    if (action === "monitor") {
      const { driver, input, output, inMask, outMask, muted } = s.device;
      Object.assign(request, { driver, input, output, inMask, outMask, enabled: muted });
    }
    window.epiktoneHost.audioDevice(request);
    refresh();
  }

  function openAudio() {
    if (hostKind() === "standalone") {
      if (!window.epiktoneHost.audioDevice) return openNativeAudioSettings();
      openModal("audio");
      audioCommand("list");
      return;
    }
    if (hostKind() === "vst3") return;
    s.audioDraft = { ...s.audioCfg };
    openModal("audio");
  }

  function toggleBypass() {
    s.chainBypass = !s.chainBypass;
    preview.setBypass(s.chainBypass);
    refresh();
  }

  function toggleOutputMute() {
    s.outputMuted = !s.outputMuted;
    preview.setOutputMuted(s.outputMuted);
    refresh();
  }

  function selectModule(id) {
    s.selectedModule = id;
    refresh();
  }

  function toggleEnabled(id) {
    if (id === "cab" && s.locks.cab) return;
    rig.enabled[id] = !rig.enabled[id];
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function resetSelected() {
    if (s.selectedModule === "cab" && s.locks.cab) return;
    const selectedPedal = PEDAL_BY_ID[s.selectedModule];
    if (selectedPedal.id === "amp") Object.assign(rig, { ampChannel: "Clean", tight: false, bright: false });
    if (selectedPedal.id === "cab") rig.phaseInvert = false;
    if (selectedPedal.id === "delay" && !s.locks.params["delay.time"]) {
      rig.delaySync = false;
      delete rig.delayBeatMs;
      s.tapTimes = [];
    }
    selectedPedal.params.forEach((def) => {
      const lockId = `${s.selectedModule}.${def.k}`;
      if (!s.locks.params[lockId]) {
        rig.values[s.selectedModule][def.k] = def.def;
      }
    });
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function commitEdit(fn) {
    fn();
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function setInTrim(value) {
    if (s.locks.inTrim) return;
    s.macros.inTrim = Math.min(18, Math.max(-18, Number(Number(value).toFixed(1))));
    s.dirty = true;
    preview.setMacros(s.macros);
    refresh();
  }

  function setOutGain(value) {
    if (s.locks.params["macro.outGain"]) return;
    s.macros.outGain = Math.min(12, Math.max(-24, Number(Number(value).toFixed(1))));
    s.dirty = true;
    preview.setMacros(s.macros);
    refresh();
  }

  function togglePhase() {
    if (s.locks.cab) return;
    rig.phaseInvert = !rig.phaseInvert;
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  function selectIr(id) {
    if (s.locks.cab) return;
    s.irError = "";
    s.lostWav[s.activeSlot] = false;
    rig.irId = id;
    delete rig.irVoice;
    markDirty();
    preview.setRig(rig, s.macros);
    refresh();
  }

  async function loadWavIr(file) {
    const native = isNativeHost();
    if (s.locks.cab || s.irLoading || (!native && !file)) return;
    s.irError = "";
    s.irLoading = true;
    refresh();
    const request = ++s.irRequest;
    const previous = rig.irId;
    const voice = rig.irVoice;
    try {
      const choice = native ? await window.epiktoneHost.chooseIr() : null;
      if (choice?.cancelled) return;
      const audio = native ? null : await preview.decodeFile(file);
      if (request !== s.irRequest || s.locks.cab || s.slots[s.activeSlot] !== rig || rig.irId !== previous) return;
      if (native ? !choice?.id : !audio.length || !audio.numberOfChannels) throw new Error("Invalid IR");
      const id = native ? choice.id : `ir_user_${Date.now()}`;
      s.irLibrary.unshift({ id, name: native ? choice.name : file.name, kind: "WAV", buffer: audio, tone: "user" });
      rig.irId = id;
      delete rig.irVoice;
      try {
        preview.setRig(rig, s.macros);
      } catch (error) {
        rig.irId = previous;
        rig.irVoice = voice;
        s.irLibrary.shift();
        preview.setRig(rig, s.macros);
        throw error;
      }
      s.lostWav[s.activeSlot] = false;
      markDirty();
      say("live.wav");
    } catch (err) {
      if (request === s.irRequest && s.slots[s.activeSlot] === rig) s.irError = native ? "nativeIr" : "ir";
    } finally {
      s.irLoading = false;
      refresh();
    }
  }

  function setTargetString(string) {
    s.targetString = string;
    refresh();
  }

  function toggleTunerMute() {
    s.tunerMuted = !s.tunerMuted;
    preview.setTunerMuted(s.tunerMuted);
    refresh();
  }

  function cancelRiff() {
    resetRiff(riff);
    refresh();
  }

  function recordRiff() {
    if (riffActive(s)) resetRiff(riff);
    return startRiff(riff);
  }

  function applyRiff() {
    const { after } = s.riff.result;
    s.riff = blankRiff();
    registerWav(s, after);
    preview.setBuffer(s.pendingMapped.audio);
    setPlaying(false);
    pushPreset(after, false, true);
    closeModal();
  }

  function setSourceMode(mode) {
    s.sourceMode = mode === "mix" ? "mix" : "guitar";
    clearReference(s);
    refresh();
  }

  function chooseSong(file) {
    if (!file) return;
    s.pendingFile = file;
    clearReference(s);
    refresh();
  }

  function setDragOver(on) {
    s.dragOver = on;
    refresh();
  }

  function dropSong(file) {
    s.dragOver = false;
    if (file) {
      s.pendingFile = file;
      clearReference(s);
    }
    refresh();
  }

  function applyMapped() {
    const pending = s.pendingMapped;
    if (!pending) return;
    if (pending.audio) preview.setBuffer(pending.audio);
    else preview.clearBuffer();
    setPlaying(false);
    pushPreset(pending.rig);
    closeModal();
  }

  function applyDescribed() {
    preview.clearBuffer();
    setPlaying(false);
    pushPreset(s.describeMapped);
    closeModal();
  }

  function applyPalette(model) {
    const next = rigFromModel(model);
    next.nameMode = "palette";
    next.factory = false;
    const enabled = PEDALS.filter((pedal) => next.enabled[pedal.id]).map((pedal) => pedal.id).join(",");
    next.decision = {
      source: "palette",
      honestyKey: "honesty.palette",
      modelId: model.id,
      traits: [
        { id: "paletteLine", params: { modelId: model.id, channel: next.ampChannel, irId: next.irId } },
        { id: "openBlocks", params: { modules: enabled } }
      ],
      phrases: [],
      confidence: "palette",
      edited: false
    };
    preview.clearBuffer();
    setPlaying(false);
    pushPreset(next);
    s.modal = null;
    refresh();
  }

  function setDescribeText(value) {
    s.describeText = value;
    refresh();
  }

  function setPaletteGroup(group) {
    s.paletteGroup = group;
    refresh();
  }

  function patchAudioDraft(patch) {
    Object.assign(s.audioDraft, patch);
    refresh();
  }

  function saveAudio() {
    s.audioCfg = { ...s.audioDraft };
    closeModal();
    say("audio.saved");
  }

  function setNewName(value) {
    s.newName = value;
    s.newError = "";
    refresh();
  }

  function createNamed() {
    if (isNativeHost()) return managePreset(s.presetMode);
    const name = s.newName.trim();
    if (!name) {
      s.newError = "presetName";
      refresh();
      return;
    }
    const copy = clone(rig);
    copy.moduleUI = clone(s.uiModules[s.activeSlot]);
    copy.macros = { ...s.macros };
    copy.nameMode = "custom";
    copy.nameRaw = name;
    copy.factory = false;
    pushPreset(copy, true);
    closeModal();
  }

  function resetClip() {
    s.clipped = false;
    refresh();
  }

  async function playPreview() {
    if (preview.isPlaying()) {
      preview.stop();
      setPlaying(false);
      return;
    }
    const result = await preview.play();
    if (!result.ok) say(`error.${result.code}`);
    else setPlaying(true);
  }

  useEffect(() => {
    window.epiktone = {
      getState: () => ({
        rig: clone(s.slots[s.activeSlot]),
        macros: { ...s.macros },
        locks: clone(s.locks),
        midiMap: { ...s.midiMap },
        uiScale: s.uiScale,
        audioCfg: { ...(s.device || s.audioCfg) },
        slot: s.activeSlot,
        preset: rigTitle(s.presets[s.currentPresetIdx], t),
        lang
      }),
      loadReferenceFile: async (file) => {
        if (s.analyzing) return null;
        if (riffActive(s)) resetRiff(riff);
        s.pendingFile = file;
        clearReference(s);
        openReference(s);
        refresh();
        await analyzeReference();
        return s.pendingMapped ? clone(s.pendingMapped.rig.decision) : null;
      },
      describeTone: (text) => matchText(text),
      dispatch: (command) => {
        if (!command || !command.type) return;
        const current = ensureRigDefaults(s.slots[s.activeSlot]);
        if (command.type === "setParam") return setParam(command.module, command.key, command.value);
        else if (command.type === "setEnabled") current.enabled[command.module] = !!command.enabled;
        else if (command.type === "setAmpChannel") current.ampChannel = command.channel;
        else if (command.type === "setFlag") current[command.flag] = !!command.value;
        else if (command.type === "selectIr") {
          current.irId = command.irId;
          delete current.irVoice;
        }
        else if (command.type === "reorderChain" && Array.isArray(command.order)) current.chainOrder = normalizeChainOrder(command.order);
        else if (command.type === "loadPreset") loadPreset(command.index);
        else if (command.type === "switchAB") selectSlot(command.slot);
        else if (command.type === "setMacro") {
          if (!Number.isFinite(command.value)) return;
          if (command.key === "inTrim") return setInTrim(command.value);
          if (command.key === "outGain") return setOutGain(command.value);
          return;
        } else if (command.type === "startToneExtract") s.modal = "extract";
        else if (command.type === "setAudioConfig" && !isNativeHost()) s.audioCfg = { ...s.audioCfg, ...(command.config || {}) };
        preview.setRig(s.slots[s.activeSlot], s.macros);
        refresh();
      }
    };
  });

  const orderedPedals = normalizeChainOrder(rig.chainOrder).map((id) => PEDAL_BY_ID[id]).filter(Boolean);
  const modelName = t(`model.${(rig.decision && rig.decision.modelId) || rig.ampModelId}.name`);
  const selected = PEDAL_BY_ID[s.selectedModule];
  const blocks = orderedPedals.filter((pedal) => rig.enabled[pedal.id]).map((pedal) => (
    pedal.id === "amp" ? `${t("short.amp")} ${t(`channel.${rig.ampChannel}`)}` : t(`short.${pedal.id}`)
  ));
  const ir = s.irLibrary.find((item) => item.id === rig.irId);
  const cabLabel = ir && ir.kind === "WAV" ? ir.name : t(`ir.${rig.irId}.name`);
  const moduleUI = s.uiModules[s.activeSlot];
  const flags = [];
  for (const pedal of orderedPedals) {
    if (!rig.enabled[pedal.id]) continue;
    if (pedal.id === "amp") {
      if (rig.tight) flags.push(t("flag.tight"));
      if (rig.bright) flags.push(t("flag.bright"));
    } else {
      pedal.flags.forEach((name, index) => {
        const enabled = pedal.flagKeys[index] && flagActive(rig, pedal, index);
        if (enabled) flags.push(t(`toggle.${name}`));
      });
    }
  }
  if (rig.phaseInvert) flags.push("Ø 180°");
  const kind = hostKind();
  const liveInfo = preview.liveInfo();
  const nativeRate = s.nativeRate ? ` · ${(s.nativeRate / 1000).toFixed(1)} kHz` : "";
  const actual = kind === "vst3"
    ? t("status.dspVst", { rate: nativeRate })
    : kind === "standalone"
      ? (s.device ? deviceReadout(s.device, s.dspLatency) || t("device.offline") : t("status.dspStandalone", { rate: nativeRate }))
      : liveInfo.sampleRate
        ? t("status.previewRate", { rate: (liveInfo.sampleRate / 1000).toFixed(1) })
        : t("status.previewOff");
  const target = kind === "browser"
    ? t("status.target", {
      driver: s.audioCfg.driver,
      rate: (s.audioCfg.sr / 1000).toFixed(1),
      buf: s.audioCfg.buf,
      ms: latencyMs(s.audioCfg).toFixed(1)
    })
    : "";
  const engineLine = kind === "browser" ? t("status.engine") : "";
  const engineCut = engineLine.indexOf(" · ");
  const engineLead = engineCut < 0 ? engineLine : engineLine.slice(0, engineCut);
  const engineWarn = engineCut < 0 ? "" : engineLine.slice(engineCut + 3);
  const liveParams = { ...(live && live.params) };
  if (liveParams.useRigTitle) liveParams.name = rigTitle(rig, t);
  if (liveParams.modelId) liveParams.name = t(`model.${liveParams.modelId}.name`);
  const liveText = live ? t(live.key, liveParams) : "";
  const currentPresetTitle = rigTitle(s.presets[s.currentPresetIdx] || rig, t);
  const songLabel = s.pendingFile
    ? s.pendingFile.name
    : t("ref.drop");
  const cursor = tunerFrame && Number.isFinite(tunerFrame.cents)
    ? 50 + Math.max(-50, Math.min(50, tunerFrame.cents)) * 0.9
    : 50;
  const tunerHot = tunerFrame && tunerFrame.freq && Math.abs(tunerFrame.cents) <= 8;

  return {
    t, lang, setLang, suggestions, hostKind: kind,
    s, rig, orderedPedals, quantize, moduleUI, patchModuleUI,
    meter, playing, tunerFrame, liveText, copyFlash, tapFlash: pulseEnabled && tapFlash,
    selected, blocks, modelName, cabLabel, flags,
    actual, target, engineLead, engineWarn,
    currentPresetTitle, songLabel, cursor, tunerHot,
    contextMenu, openContextMenu, closeContextMenu, copyParamValue,
    songInput, irInput,
    hasBuffer: () => preview.hasBuffer(),
    loadPreset, selectSlot, setParam, reorderChain, closeModal,
    refreshLibrary, managePreset, setPresetMode,
    clearPresetError: () => { s.presetError = ""; refresh(); },
    toggleLockCab, toggleLockTrim, toggleParamLock, assignMidiCc, undoReplace,
    setUiScale, toggleDiSim,
    savePreset, openNew, copyAcross, toggleTuner, openPalette: () => openModal("palette"),
    openAbout: () => openModal("about"),
    openDescribe, openExtract, openAudio, audioCommand,
    selectModule, toggleEnabled, resetSelected, commitEdit,
    setInTrim, setOutGain, togglePhase, selectIr, loadWavIr,
    setTargetString, toggleTunerMute,
    analyzeReference, cancelAnalysis, installAnalyzerComponent, cancelInstall, runDescribe, setSourceMode,
    chooseSong, setDragOver, dropSong,
    applyMapped, applyDescribed, applyPalette,
    riffAvailable, recordRiff, cancelRiff, applyRiff,
    finishRiff: () => finishRiff(riff), acceptDifferent: () => acceptDifferent(riff), hearRiff: (side) => hearRiff(riff, side),
    setDescribeText, setPaletteGroup, patchAudioDraft, saveAudio,
    setNewName, createNamed, resetClip, playPreview, toggleBypass, toggleOutputMute
  };
}
