/* Browser preview graph. Not a VST3 process block. The microphone feeds the tuner only. */
import { IR_LIBRARY } from "../catalog/cabinets.js";
import { dbToGain, glide } from "./dsp.js";
import { pushNativeState } from "./host.js";
import { PEDALS, PEDAL_BY_ID } from "../pedals/index.js";
import { normalizeChainOrder } from "./rig.js";
import { detectPitch } from "./tuner.js";

let ctx = null;
let graph = null;
let buffer = null;
let source = null;
let playing = false;
let rigNow = null;
let macrosNow = { inTrim: 0, outGain: 0 };
let tunerMuted = false;
let chainBypass = false;
let outputMuted = false;
let tunerListen = false;
let resolveIr = function () { return null; };
let editorState = function () { return undefined; };
let meterTimer = 0;
let onMeter = function () {};
let onEnded = function () {};
let tuner = null;
let tunerRequest = 0;
let currentOrderKey = "";
const meterScratch = new Float32Array(4096);

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
  }
  if (!graph) graph = build(ctx);
  return ctx;
}

function connectInto(from, block) {
  (block.inputs || [block.input]).forEach((node) => from.connect(node));
}

function kit() {
  return {
    ctx,
    glide: (param, value, seconds) => glide(ctx, param, value, seconds),
    dbToGain,
    resolveIr,
    fallbackIr: IR_LIBRARY[0]
  };
}

function wireOrder(g, orderIds) {
  const order = normalizeChainOrder(orderIds);
  const key = chainBypass ? "dry" : order.join(",");
  if (key === currentOrderKey) return;
  currentOrderKey = key;
  try { g.inAnalyser.disconnect(); } catch (err) { /* noop */ }
  PEDALS.forEach((pedal) => {
    try { g.blocks[pedal.id].output.disconnect(); } catch (err) { /* noop */ }
  });
  let upstream = g.inAnalyser;
  if (chainBypass) {
    upstream.connect(g.dry);
    return;
  }
  order.forEach((id) => {
    const block = g.blocks[id];
    if (block) {
      connectInto(upstream, block);
      upstream = block.output;
    }
  });
  upstream.connect(g.master);
}

function meterTaps(audioCtx, node) {
  const split = audioCtx.createChannelSplitter(2);
  node.connect(split);
  return [0, 1].map(channel => {
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = meterScratch.length;
    split.connect(analyser, channel);
    return analyser;
  });
}

function build(audioCtx) {
  const g = { blocks: {} };
  g.input = audioCtx.createGain();
  g.inTaps = meterTaps(audioCtx, g.input);
  g.inAnalyser = audioCtx.createAnalyser();
  g.inAnalyser.fftSize = 2048;
  g.input.connect(g.inAnalyser);
  PEDALS.forEach((pedal) => {
    g.blocks[pedal.id] = pedal.createAudio(audioCtx);
  });
  g.master = audioCtx.createGain();
  g.dry = audioCtx.createGain();
  g.dry.gain.value = 0;
  g.safety = audioCtx.createDynamicsCompressor();
  g.safety.threshold.value = -2.5;
  g.safety.knee.value = 8;
  g.safety.ratio.value = 6;
  g.safety.attack.value = 0.004;
  g.safety.release.value = 0.14;
  g.outAnalyser = audioCtx.createAnalyser();
  g.outAnalyser.fftSize = 2048;
  currentOrderKey = "";
  wireOrder(g, PEDALS.map((p) => p.id));
  g.master.connect(g.safety);
  g.monitor = audioCtx.createGain();
  g.monitor.gain.value = 0;
  g.safety.connect(g.monitor);
  g.dry.connect(g.monitor);
  g.monitor.connect(g.outAnalyser);
  g.outTaps = meterTaps(audioCtx, g.outAnalyser);
  g.outAnalyser.connect(audioCtx.destination);
  return g;
}

// The final switch also silences feedback tails when playback or monitoring stops.
function syncMonitor() {
  const muted = tunerMuted || outputMuted || (!chainBypass && rigNow?.enabled.amp && !rigNow.values.amp.master);
  if (graph) graph.monitor.gain.value = playing && !muted ? 1 : 0;
}

function apply(rig, macros, notify = true) {
  if (!rig) return;
  rigNow = rig;
  macrosNow = macros || macrosNow;
  if (notify) pushNativeState(rigNow, macrosNow, { tunerMuted, bypass: chainBypass, outputMuted, tunerListen, editor: editorState() });
  if (!ctx || !graph) return;
  wireOrder(graph, rig.chainOrder);
  const audio = kit();
  glide(ctx, graph.input.gain, chainBypass ? 1 : dbToGain(macrosNow.inTrim || 0));
  PEDALS.forEach((pedal) => pedal.updateAudio(graph.blocks[pedal.id], rig, audio));
  const masterDb = macrosNow.outGain || 0;
  const master = chainBypass ? 0 : dbToGain(masterDb) * 0.85;
  glide(ctx, graph.master.gain, master);
  glide(ctx, graph.dry.gain, chainBypass ? 1 : 0);
  syncMonitor();
}

function peakOf(taps) {
  let peak = 0;
  for (const analyser of taps) {
    analyser.getFloatTimeDomainData(meterScratch);
    for (let i = 0; i < meterScratch.length; i++) peak = Math.max(peak, Math.abs(meterScratch[i]));
  }
  return peak;
}

function tick() {
  if (!playing && meterTimer) {
    window.clearInterval(meterTimer);
    meterTimer = 0;
  }
  if (!graph) return;
  const inPeak = playing ? peakOf(graph.inTaps) : 0;
  const muted = tunerMuted || outputMuted || (!chainBypass && rigNow?.enabled.amp && !rigNow.values.amp.master);
  const active = playing && !chainBypass && !muted;
  const outPeak = playing && !muted ? peakOf(graph.outTaps) : 0;
  PEDAL_BY_ID.gate.tick(graph.blocks.gate, rigNow, active, inPeak, kit());
  const compNode = graph.blocks.comp && graph.blocks.comp.comp;
  const rawGr = (active && rigNow && rigNow.enabled.comp && compNode && typeof compNode.reduction === "number")
    ? Math.abs(compNode.reduction)
    : 0;
  const gateOpen = rigNow && rigNow.enabled.gate
    ? (playing ? !!graph.blocks.gate.open : true)
    : true;
  onMeter({
    inPeak,
    outPeak,
    inDb: inPeak > 0.0001 ? 20 * Math.log10(inPeak) : -60,
    outDb: outPeak > 0.0001 ? 20 * Math.log10(outPeak) : -60,
    compGrDb: rawGr,
    gateOpen,
    active: playing
  });
}

function startMeters() {
  if (meterTimer) return;
  meterTimer = window.setInterval(tick, 20);
}

async function play() {
  if (!buffer) return { ok: false, code: "noBuffer" };
  ensure();
  if (ctx.state === "suspended") await ctx.resume();
  if (rigNow) apply(rigNow, macrosNow);
  if (source) {
    try { source.stop(); } catch (err) { /* already stopped */ }
    source.disconnect();
  }
  source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(graph.input);
  source.onended = function () {
    if (source !== this) return;
    source.disconnect();
    source = null;
    playing = false;
    syncMonitor();
    tick();
    onEnded();
  };
  source.start();
  playing = true;
  syncMonitor();
  startMeters();
  return { ok: true };
}

function stop() {
  playing = false;
  syncMonitor();
  if (source) {
    try { source.stop(); } catch (err) { /* already stopped */ }
    source.disconnect();
    source = null;
  }
  tick();
}

export const preview = {
  ensure,
  setIrResolver(fn) { resolveIr = fn; },
  setEditorState(fn) { editorState = fn; },
  restoreRig(rig, session) {
    tunerListen = tunerMuted = false;
    chainBypass = session.chainBypass;
    outputMuted = session.outputMuted;
    apply(rig, session.macros, false);
  },
  setRig(rig, macros) { apply(rig, macros); },
  setMacros(macros) { macrosNow = macros; if (rigNow) apply(rigNow, macros); },
  setTunerMuted(muted) { tunerMuted = !!muted; if (rigNow) apply(rigNow, macrosNow); },
  setBypass(on) { chainBypass = !!on; if (rigNow) apply(rigNow, macrosNow); },
  isBypassed() { return chainBypass; },
  setOutputMuted(on) { outputMuted = !!on; if (rigNow) apply(rigNow, macrosNow); },
  setTunerListen(on) { tunerListen = !!on; if (rigNow) apply(rigNow, macrosNow); },
  setBuffer(audioBuffer) { buffer = audioBuffer || null; },
  clearBuffer() { buffer = null; stop(); },
  hasBuffer() { return !!buffer; },
  play,
  stop,
  isPlaying() { return playing; },
  onMeter(fn) { onMeter = fn || function () {}; },
  onEnded(fn) { onEnded = fn || function () {}; },
  liveInfo() {
    return {
      sampleRate: ctx ? ctx.sampleRate : 0,
      baseLatencyMs: ctx && ctx.baseLatency ? ctx.baseLatency * 1000 : null,
      state: ctx ? ctx.state : "closed"
    };
  },
  async decodeFile(file) {
    ensure();
    if (rigNow) apply(rigNow, macrosNow);
    if (ctx.state === "suspended") await ctx.resume();
    const raw = await file.arrayBuffer();
    return ctx.decodeAudioData(raw);
  },
  async startTuner(onFrame) {
    this.stopTuner();
    const request = tunerRequest;
    ensure();
    if (ctx.state === "suspended") await ctx.resume();
    if (request !== tunerRequest) return false;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      if (request !== tunerRequest) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = Math.min(32768, 2048 * 2 ** Math.max(0, Math.ceil(Math.log2(ctx.sampleRate / 24000))));
      src.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        onFrame(detectPitch(data, ctx.sampleRate));
      }, 50);
      tuner = { stream, src, timer };
      return true;
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      if (request === tunerRequest) throw error;
      return false;
    }
  },
  stopTuner() {
    tunerRequest++;
    if (!tuner) return;
    window.clearInterval(tuner.timer);
    try { tuner.src.disconnect(); } catch (err) { /* noop */ }
    tuner.stream.getTracks().forEach((track) => track.stop());
    tuner = null;
  },
  tunerActive() { return !!tuner; }
};
