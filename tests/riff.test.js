// "Play the riff": capture, offline render, correction, compare, apply.
import test from "node:test";
import assert from "node:assert/strict";
import { hostAudio, hostState } from "../src/engine/host.js";
import { clone, ensureRigDefaults } from "../src/engine/rig.js";
import { makeI18n } from "../src/i18n.js";
import { applyLocks, createSession, editorState, restoreHostState, toneDiffers } from "../src/state/session.js";
import { storedPreset } from "../src/state/presets.js";
import {
  acceptDifferent, blankRiff, closeHiddenRiff, finishRiff, hearRiff, receiveRiff, resetRiff, RIFF_ERRORS, RIFF_NOTES, riffActive,
  riffAvailability, startRiff
} from "../src/state/riff.js";

const take = { takeId: "t1", sampleRate: 48000, durationSec: 9, peakDb: -9, activeDb: -20, noiseDb: -70, clipRatio: 0 };
const good = { verdict: "same", similarity: 0.9, errorDb: 2.9, gainsDb: [{ hz: 250, db: 3 }], fir: new Float32Array([1, 0.1]) };

function setup({ replies = {}, match = good, compare = { beforeDb: 2.9, afterDb: 1.1, levelDb: -1.5 } } = {}) {
  const s = createSession();
  s.pendingMapped = { rig: clone(s.presets[4]), audio: { reference: true } };
  s.modal = "extract";
  const calls = [];
  const heard = [];
  const decoded = [];
  const host = { riff: async request => {
    calls.push(request);
    const reply = replies[request.action];
    if (reply) return typeof reply === "function" ? reply(request) : reply;
    return { start: { takeId: "t1" }, stop: take, render: { wavUrl: "https://juce.backend/audio/1" }, correct: { irId: "ir_user_fit", name: "fit" }, discard: {} }[request.action];
  } };
  const ctx = {
    s, host, refresh() {}, say() {}, play: (rig, macros) => heard.push([rig.irId, macros]),
    cabName: () => "Riff match", decode: async url => { decoded.push(url); return { rendered: true }; },
    matcher: { matchRiff: async () => match, compareRiff: async () => compare }
  };
  const actions = () => calls.map(item => item.action);
  return { s, calls, heard, decoded, ctx, actions };
}

async function record(env) {
  await startRiff(env.ctx);
  receiveRiff(env.ctx, { takeId: "t1", state: "recording", seconds: 9, peakDb: -9, clipped: false });
  await finishRiff(env.ctx);
}

test("engine audio is read part by part, once; an emptied address is an error", async t => {
  const parts = [[82, 73], [70, 70]];
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, options) => { seen.push([url, options.cache]); return new Response(new Uint8Array(parts.shift() || [])); });
  const audio = await hostAudio("https://juce.backend/audio/1/4");
  assert.deepEqual([...new Uint8Array(await audio.arrayBuffer())], [82, 73, 70, 70]);
  assert.equal(seen.length, 2);
  await assert.rejects(hostAudio("https://juce.backend/audio/1/4"));
  assert.deepEqual(seen[0], ["https://juce.backend/audio/1/4", "no-store"]);
});

test("only an app that can record offers it", () => {
  assert.equal(riffAvailability("browser", undefined, true), "needsApp");
  assert.equal(riffAvailability("vst3", {}, true), "hidden");
  assert.equal(riffAvailability("standalone", { riff() {} }, false), "hidden");
  assert.equal(riffAvailability("standalone", { riff() {} }, true), "ready");
});

test("a good take ends in a comparison and leaves the session alone", async () => {
  const env = setup();
  const before = JSON.stringify(env.s.slots);
  await record(env);
  const { riff } = env.s;
  assert.equal(riff.stage, "compare");
  assert.deepEqual([riff.result.beforeDb, riff.result.afterDb], [2.9, 1.1]);
  assert.deepEqual(env.actions(), ["start", "stop", "render", "render", "correct", "render", "discard"]);
  assert.equal(JSON.stringify(env.s.slots), before);
  assert.deepEqual(env.decoded, Array(3).fill("https://juce.backend/audio/1"));
  const [dry, wet, , ] = env.calls.filter(item => item.action === "render");
  assert.equal(dry.state.bypass, true);
  assert.equal(wet.state.bypass, false);
  const base = env.s.pendingMapped.rig;
  assert.equal(wet.state.irId, base.irId);
  const after = riff.result.after;
  assert.equal(after.irId, "ir_user_fit");
  assert.equal(after.irVoice, base.irId, "keeps the voicing of the factory cabinet");
  assert.equal(after.values.cab.level, base.values.cab.level - 1.5);
  assert.equal(env.heard.at(-1)[0], "ir_user_fit");
  hearRiff(env.ctx, "before");
  assert.equal(env.heard.at(-1)[0], base.irId);
});

test("nothing records until the player starts, and only once", async () => {
  const env = setup();
  receiveRiff(env.ctx, { takeId: "t1", state: "recording", seconds: 1 });
  assert.equal(env.s.riff.stage, "idle");
  env.s.pendingMapped = null;
  await startRiff(env.ctx);
  assert.deepEqual(env.calls, []);
  env.s.pendingMapped = setup().s.pendingMapped;
  await Promise.all([startRiff(env.ctx), startRiff(env.ctx)]);
  assert.deepEqual(env.actions(), ["start"]);
});

test("cancelling at any step discards the take and ignores late answers", async () => {
  let release;
  const env = setup({ replies: { start: () => new Promise(done => { release = done; }) } });
  const job = startRiff(env.ctx);
  resetRiff(env.ctx);
  release({ takeId: "late" });
  await job;
  assert.equal(env.s.riff.stage, "idle");
  assert.deepEqual(env.calls.at(-1), { action: "discard", takeId: "late" }, "a late start must not keep recording");

  const slow = setup({ replies: { render: () => new Promise(done => { release = done; }) } });
  const running = record(slow);
  await new Promise(done => setTimeout(done, 5));
  resetRiff(slow.ctx);
  release({ wavUrl: "https://juce.backend/audio/1" });
  await running;
  assert.equal(slow.s.riff.stage, "idle");
  assert.equal(slow.actions().at(-1), "discard");
  assert.ok(!slow.actions().includes("correct"));
});

test("recording stops however its window disappears", async () => {
  for (const modal of [null, "new", "palette"]) {
    const env = setup();
    await startRiff(env.ctx);
    closeHiddenRiff(env.ctx);
    assert.equal(env.s.riff.stage, "recording");
    env.s.modal = modal;
    closeHiddenRiff(env.ctx);
    assert.equal(env.s.riff.stage, "idle");
    assert.equal(env.actions().at(-1), "discard");
  }
});

test("leaving the comparison brings the current tone back", async () => {
  const env = setup();
  await record(env);
  resetRiff(env.ctx);
  assert.equal(env.heard.at(-1)[0], env.s.slots.A.irId);
  const count = env.heard.length;
  resetRiff(env.ctx);
  assert.equal(env.heard.length, count);
});

test("the full buffer finishes by itself; a device change drops the take", async () => {
  const env = setup();
  await startRiff(env.ctx);
  await receiveRiff(env.ctx, { takeId: "t1", state: "full", seconds: 20 });
  assert.equal(env.s.riff.stage, "compare");

  for (const [reason, code] of [["device", "riffDevice"], ["hidden", "riffHidden"], ["odd", "riffFailed"]]) {
    const other = setup();
    await startRiff(other.ctx);
    receiveRiff(other.ctx, { takeId: "old", state: "aborted", reason });
    assert.equal(other.s.riff.stage, "recording", "another take's report is ignored");
    receiveRiff(other.ctx, { takeId: "t1", state: "aborted", reason });
    assert.deepEqual([other.s.riff.stage, other.s.riff.error], ["idle", code]);
  }
});

test("unusable takes stop before the match", async () => {
  for (const [change, code] of [
    [{ durationSec: 1 }, "riffShort"], [{ activeDb: -70 }, "riffSilent"], [{ clipRatio: 0.01 }, "riffClipped"]
  ]) {
    const env = setup({ replies: { stop: { ...take, ...change } } });
    await record(env);
    assert.deepEqual([env.s.riff.stage, env.s.riff.error], ["idle", code]);
    assert.deepEqual(env.actions(), ["start", "stop", "discard"]);
  }
  const noisy = setup({ replies: { stop: { ...take, noiseDb: -30, clipRatio: 0.0001 } } });
  await record(noisy);
  assert.equal(noisy.s.riff.stage, "compare");
  assert.deepEqual(noisy.s.riff.notes, ["clipped", "noisy"]);
});

test("a different riff needs a decision; an unsure one is marked", async () => {
  const env = setup({ match: { ...good, verdict: "different", similarity: 0.1 } });
  await record(env);
  assert.equal(env.s.riff.stage, "differs");
  assert.ok(!env.actions().includes("correct"));
  await acceptDifferent(env.ctx);
  assert.equal(env.s.riff.stage, "compare");
  assert.ok(env.s.riff.notes.includes("different"));
  const unsure = setup({ match: { ...good, verdict: "unsure" } });
  await record(unsure);
  assert.ok(unsure.s.riff.notes.includes("unsure"));
});

test("failures keep the current tone and report a known error", async () => {
  for (const [options, code] of [
    [{ replies: { start: { error: "riffInput" } } }, "riffInput"],
    [{ replies: { render: { error: "riffRender" } } }, "riffRender"],
    [{ replies: { correct: { error: "something" } } }, "riffFailed"],
    [{ replies: { render: () => { throw new Error("x"); } } }, "riffFailed"],
    [{ match: { ...good, fir: new Float32Array([NaN]) } }, "riffFailed"],
    [{ match: { ...good, gainsDb: [{ hz: 100, db: 9 }] } }, "riffFailed"],
    [{ compare: { beforeDb: 2, afterDb: 1.9, levelDb: 0 } }, "riffNoGain"],
    [{ compare: { beforeDb: 2, afterDb: NaN, levelDb: 0 } }, "riffFailed"]
  ]) {
    const env = setup(options);
    await record(env);
    assert.deepEqual([env.s.riff.stage, env.s.riff.error, env.heard.length], ["idle", code, 0], code);
  }
});

test("a locked cabinet stays as the base and is never corrected twice", async () => {
  const env = setup();
  const rig = env.s.slots.A;
  Object.assign(rig, { irId: "ir_user_mine" });
  env.s.locks.cab = true;
  await record(env);
  assert.equal(env.calls.find(item => item.action === "correct").irId, "ir_user_mine");
  assert.equal(env.s.riff.result.after.irVoice, "neutral");
  assert.ok(env.s.riff.notes.includes("cabLocked"));

  const again = setup();
  Object.assign(again.s.slots.A, { irId: "ir_user_fit", irVoice: "ir_4x12_mid" });
  again.s.locks.cab = true;
  await startRiff(again.ctx);
  assert.equal(again.s.riff.error, "riffMatched");
  assert.deepEqual(again.calls, []);
});

test("level that cannot be matched is reported, locked level is kept", async () => {
  const env = setup({ compare: { beforeDb: 3, afterDb: 1, levelDb: 12 } });
  await record(env);
  assert.equal(env.s.riff.result.after.values.cab.level, 6);
  assert.ok(env.s.riff.notes.includes("level"));
  const locked = setup();
  locked.s.locks.params["cab.level"] = true;
  await record(locked);
  assert.equal(locked.s.riff.result.after.values.cab.level, locked.s.slots.A.values.cab.level);
  assert.ok(locked.s.riff.notes.includes("level"));
});

test("the cabinet voicing travels with presets, projects and locks", () => {
  const rig = clone(createSession().slots.A);
  Object.assign(rig, { irId: "ir_user_fit", irVoice: "ir_4x12_mid", irName: "fit" });
  assert.equal(hostState(rig, {}).irVoice, "ir_4x12_mid");
  assert.equal(storedPreset(rig).irVoice, "ir_4x12_mid");
  assert.equal(storedPreset({ ...rig, irVoice: "bad" }).irVoice, undefined);
  assert.equal(ensureRigDefaults({ ...rig, irId: "ir_dark_cab" }).irVoice, undefined, "only for user WAVs");
  const s = createSession();
  s.slots.A = rig;
  assert.ok(toneDiffers(s, rig, { ...rig, irVoice: "neutral" }));
  const next = createSession();
  restoreHostState(next, JSON.parse(JSON.stringify({ ...hostState(rig, {}), irName: "fit", editor: editorState(s) })));
  assert.equal(next.slots.A.irVoice, "ir_4x12_mid");
  const locks = { cab: true, inTrim: false, params: {} };
  assert.equal(applyLocks(clone(createSession().slots.B), rig, locks).irVoice, "ir_4x12_mid");
  assert.equal(applyLocks(clone(rig), createSession().slots.B, locks).irVoice, undefined);
});

test("every riff error and note has a text", () => {
  for (const lang of ["en", "tr"]) {
    const { t } = makeI18n(lang);
    for (const key of [...RIFF_ERRORS.map(code => `error.${code}`), ...RIFF_NOTES.map(id => `riff.note.${id}`)]) {
      assert.notEqual(t(key), key, `${lang} ${key}`);
    }
  }
  assert.equal(riffActive(createSession()), false);
  assert.deepEqual(createSession().riff, blankRiff());
});
