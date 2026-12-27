// "Play the riff": record the dry input, render it through the suggested tone
// and correct what is still missing. Contract: docs/agents/analysis.md.
// `ctx` = { s, host, matcher, decode, cabName, play, refresh, say }.
import { hostState } from "../engine/host.js";
import { clone } from "../engine/rig.js";
import { applyLocks } from "./session.js";

export const RIFF_SECONDS = 20;
const MIN_SECONDS = 3;
const SILENT_DB = -55;
const CLIP_RATIO = 0.0005;
const NOISE_MARGIN_DB = 15;
const MIN_GAIN_DB = 0.2;
const MAX_EQ_DB = 6;
const MAX_FIR = 16384;

const NATIVE_ERRORS = ["riffBusy", "riffInput", "riffMemory", "riffTake", "riffRender", "riffCabinet"];
const ABORTS = { device: "riffDevice", hidden: "riffHidden" };
export const RIFF_ERRORS = [...NATIVE_ERRORS, ...Object.values(ABORTS),
  "riffShort", "riffSilent", "riffClipped", "riffNoGain", "riffMatched", "riffFailed"];
export const RIFF_NOTES = ["clipped", "noisy", "unsure", "different", "cabLocked", "level"];

export function blankRiff() {
  return { stage: "idle", step: "", error: "", notes: [], seconds: 0, peakDb: -90, clipped: false, heard: "", result: null, run: null };
}

export const riffActive = s => s.riff.stage !== "idle";

export function riffAvailability(kind, host, matcherReady) {
  if (kind === "browser") return "needsApp";
  return typeof host?.riff === "function" && matcherReady ? "ready" : "hidden";
}

const failure = code => Object.assign(new Error(code), { code });

async function call({ host }, request) {
  const reply = await host.riff(request);
  if (!reply || reply.error) throw failure(reply?.error);
  return reply;
}

function discard({ host }, takeId) {
  if (takeId) Promise.resolve(host.riff({ action: "discard", takeId })).catch(() => {});
}

function fail(ctx, run, error) {
  const { s } = ctx;
  if (s.riff.run !== run) return;
  discard(ctx, run.takeId);
  const code = RIFF_ERRORS.includes(error?.code) ? error.code : "riffFailed";
  s.riff = { ...blankRiff(), error: code };
  ctx.say(`error.${code}`);
  ctx.refresh();
}

// Cancel, discard, close, or a new reference. `silent`: the host already
// restored another tone, so do not publish over it.
export function resetRiff(ctx, silent = false) {
  const { s } = ctx;
  const { run, heard } = s.riff;
  s.riff = blankRiff();
  discard(ctx, run?.takeId);
  if (heard && !silent) ctx.play(s.slots[s.activeSlot], s.macros);
}

// Its window is the recording indicator: without it, nothing may record or play.
export function closeHiddenRiff(ctx) {
  if (riffActive(ctx.s) && ctx.s.modal !== "extract") resetRiff(ctx);
}

export async function startRiff(ctx) {
  const { s } = ctx;
  if (riffActive(s) || s.analyzing || !s.pendingMapped) return;
  const base = applyLocks(clone(s.pendingMapped.rig), s.slots[s.activeSlot], s.locks);
  // A second correction on top of the first would escape the EQ limit.
  if (base.irVoice) {
    s.riff.error = "riffMatched";
    ctx.say("error.riffMatched");
    ctx.refresh();
    return;
  }
  const macros = {
    inTrim: s.locks.inTrim ? s.macros.inTrim : 0,
    outGain: s.locks.params["macro.outGain"] ? s.macros.outGain : 0
  };
  const run = { takeId: null, base, macros };
  s.riff = { ...blankRiff(), stage: "starting", run };
  ctx.refresh();
  try {
    const { takeId } = await call(ctx, { action: "start", maxSeconds: RIFF_SECONDS });
    if (s.riff.run !== run) return discard(ctx, takeId);
    run.takeId = takeId;
    s.riff.stage = "recording";
    ctx.say("riff.recording");
    ctx.refresh();
  } catch (error) {
    fail(ctx, run, error);
  }
}

// `hostMeters.riff`, sent with the meters while a take is being recorded.
export function receiveRiff(ctx, report) {
  const { riff } = ctx.s;
  if (riff.stage !== "recording" || report.takeId !== riff.run.takeId) return;
  if (report.state === "aborted") return fail(ctx, riff.run, failure(ABORTS[report.reason]));
  riff.seconds = report.seconds || 0;
  riff.peakDb = report.peakDb ?? -90;
  riff.clipped = !!report.clipped;
  if (report.state === "full") return finishRiff(ctx);
}

function checkTake(take) {
  if (!(take.durationSec >= MIN_SECONDS)) throw failure("riffShort");
  if (!(take.activeDb > SILENT_DB)) throw failure("riffSilent");
  if (take.clipRatio > CLIP_RATIO) throw failure("riffClipped");
  const notes = [];
  if (take.clipRatio > 0) notes.push("clipped");
  if (take.activeDb - take.noiseDb < NOISE_MARGIN_DB) notes.push("noisy");
  return notes;
}

function checkMatch({ fir, gainsDb }) {
  const taps = Array.from(fir);
  if (!taps.length || taps.length > MAX_FIR || !taps.every(Number.isFinite) ||
      !gainsDb.every(({ db }) => Math.abs(db) <= MAX_EQ_DB + 0.01)) throw failure("riffFailed");
  return taps;
}

async function work(ctx, job) {
  const { s } = ctx;
  const { run } = s.riff;
  const live = () => s.riff.run === run;
  // Every step stops quietly once the run was cancelled.
  async function step(name, task) {
    if (!live()) throw failure("stale");
    s.riff.step = name;
    ctx.refresh();
    const result = await task();
    if (!live()) throw failure("stale");
    return result;
  }
  async function render(rig, bypass = false) {
    const state = hostState(rig, run.macros, { bypass });
    const { wavUrl } = await call(ctx, { action: "render", takeId: run.takeId, state });
    return ctx.decode(wavUrl);
  }
  s.riff.stage = "working";
  try {
    await job({ run, step, render });
  } catch (error) {
    fail(ctx, run, error);
  }
}

export function finishRiff(ctx) {
  const { s } = ctx;
  if (s.riff.stage !== "recording") return;
  return work(ctx, async tools => {
    const { run, step, render } = tools;
    const take = await step("render", () => call(ctx, { action: "stop", takeId: run.takeId }));
    s.riff.notes = checkTake(take);
    const dry = await step("render", () => render(run.base, true));
    run.wet = await step("render", () => render(run.base));
    run.sampleRate = take.sampleRate;
    run.match = await step("match", () => ctx.matcher.matchRiff({
      reference: s.pendingMapped.audio, dry, wet: run.wet, firRate: take.sampleRate
    }));
    run.fir = checkMatch(run.match);
    if (run.match.verdict === "different") {
      s.riff.stage = "differs";
      ctx.say("riff.differs");
      ctx.refresh();
      return;
    }
    if (run.match.verdict !== "same") s.riff.notes.push("unsure");
    await correct(ctx, tools);
  });
}

export function acceptDifferent(ctx) {
  const { riff } = ctx.s;
  if (riff.stage !== "differs") return;
  riff.notes.push("different");
  return work(ctx, tools => correct(ctx, tools));
}

function matchLevel(rig, levelDb, locks) {
  const wanted = rig.values.cab.level + levelDb;
  if (!locks.params["cab.level"]) rig.values.cab.level = Number(Math.min(6, Math.max(-18, wanted)).toFixed(1));
  return Math.abs(rig.values.cab.level - wanted) <= 0.5;
}

async function correct(ctx, { run, step, render }) {
  const { s } = ctx;
  const { base, wet, fir, sampleRate, match } = run;
  const cabinet = await step("correct", () => call(ctx, {
    action: "correct", irId: base.irId, sampleRate, fir, name: ctx.cabName(base)
  }));
  const after = clone(base);
  after.irId = cabinet.irId;
  after.irName = cabinet.name;
  after.irVoice = base.irId.startsWith("ir_user_") ? "neutral" : base.irId;
  const rendered = await step("verify", () => render(after));
  const { beforeDb, afterDb, levelDb } = await step("verify", () => ctx.matcher.compareRiff({
    reference: s.pendingMapped.audio, before: wet, after: rendered
  }));
  if (![beforeDb, afterDb, levelDb].every(Number.isFinite)) throw failure("riffFailed");
  if (beforeDb - afterDb < MIN_GAIN_DB) throw failure("riffNoGain");
  // Cab Level is linear, so the renders do not need repeating.
  if (!matchLevel(after, levelDb, s.locks)) s.riff.notes.push("level");
  if (s.locks.cab) s.riff.notes.push("cabLocked");
  // The recording has done its job; only the two tones and the numbers stay.
  discard(ctx, run.takeId);
  s.riff = {
    ...s.riff, stage: "compare", step: "", run: null,
    result: { before: base, after, macros: run.macros, beforeDb, afterDb, gainsDb: match.gainsDb }
  };
  ctx.say("riff.ready");
  hearRiff(ctx, "after");
}

// Plays one side through the live chain. The A/B slots stay untouched.
export function hearRiff(ctx, side) {
  const { riff } = ctx.s;
  if (riff.stage !== "compare") return;
  riff.heard = side;
  ctx.play(riff.result[side], riff.result.macros);
  ctx.refresh();
}
