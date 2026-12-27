export function hostKind() {
  const kind = window.epiktoneHost && window.epiktoneHost.kind;
  if (kind === "standalone" || kind === "vst3") return kind;
  return "browser";
}

export function isNativeHost() {
  return hostKind() !== "browser";
}

// Audio from the engine arrives at a URL that ends in its size. Every request gets
// the next part, once; a cancelled or expired result is an empty answer.
export async function hostAudio(url) {
  const size = Number(url.split("/").pop());
  const parts = [];
  for (let at = 0; at < size; at += parts.at(-1).size) {
    const response = await fetch(url, { cache: "no-store" });
    parts.push(await response.blob());
    if (!response.ok || !parts.at(-1).size) throw new Error("audio-gone");
  }
  if (!parts.length) throw new Error("audio-gone");
  return new Blob(parts);
}

// The JSON the engine reads. Live playing and offline renders share it.
export function hostState(rig, macros, extra) {
  return {
    inTrim: macros && macros.inTrim ? macros.inTrim : 0,
    outGain: macros && macros.outGain ? macros.outGain : 0,
    tunerMuted: !!(extra && extra.tunerMuted),
    bypass: !!(extra && extra.bypass),
    outputMuted: !!(extra && extra.outputMuted),
    tunerListen: !!(extra && extra.tunerListen),
    presetId: rig.presetId,
    presetRevision: rig.presetRevision,
    presetName: rig.nameRaw,
    factoryPreset: !!rig.factory,
    irId: rig.irId,
    irVoice: rig.irVoice,
    ampModelId: rig.ampModelId,
    delaySync: !!rig.delaySync,
    bpm: rig.bpm,
    delayBeatMs: rig.delayBeatMs,
    ampChannel: rig.ampChannel || "Clean",
    tight: !!rig.tight,
    bright: !!rig.bright,
    phaseInvert: !!rig.phaseInvert,
    chainOrder: Array.isArray(rig.chainOrder) ? rig.chainOrder : undefined,
    enabled: rig.enabled,
    values: rig.values,
    editor: extra?.editor
  };
}

export function pushNativeState(rig, macros, extra) {
  const host = window.epiktoneHost;
  if (!rig || !host || typeof host.pushState !== "function" || host.kind === "browser") return;
  host.pushState(hostState(rig, macros, extra));
}

export function openNativeAudioSettings() {
  const host = window.epiktoneHost;
  if (host && typeof host.openAudioSettings === "function") host.openAudioSettings();
}

// `restored`: a saved scale, not a new choice. The editor then leaves more room around it.
export function setNativeUiScale(scale, restored = false) {
  const host = window.epiktoneHost;
  if (host && typeof host.setUiScale === "function") host.setUiScale(scale, restored);
}

let meterListener = function () {};

export function onNativeMeters(fn) {
  meterListener = fn || function () {};
}

export function installNativeBridge() {
  const backend = window.__JUCE__ && window.__JUCE__.backend;
  if (!backend || !isNativeHost() || backend.__epiktoneMeters) return;
  backend.__epiktoneMeters = true;
  backend.addEventListener("hostMeters", (event) => {
    if (!event) return;
    meterListener({
      restore: !!event.restore,
      library: event.library,
      state: event.state,
      device: event.device,
      dspLatency: event.dspLatency || 0,
      cpu: event.cpu,
      sampleRate: event.sampleRate || 0,
      inPeak: event.inPeak || 0,
      outPeak: event.outPeak || 0,
      inDb: event.inDb,
      outDb: event.outDb,
      compGrDb: event.compGrDb || 0,
      gateGain: event.gateGain != null ? event.gateGain : 1,
      gateOpen: event.gateOpen != null ? !!event.gateOpen : true,
      tuner: event.tuner || null,
      riff: event.riff || null
    });
  });
}
