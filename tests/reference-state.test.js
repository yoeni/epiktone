import test from "node:test";
import assert from "node:assert/strict";
import { separateMix } from "../src/engine/extract.js";
import { createSession } from "../src/state/session.js";
import { cancelReference, installAnalyzer, openReference, referenceStatus, runReference } from "../src/state/reference.js";

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function setup(over = {}) {
  const s = createSession();
  s.pendingFile = { name: "song.wav", size: 10 };
  s.sourceMode = "mix";
  const stem = deferred();
  const signals = [];
  const deps = {
    separate: (file, signal) => { signals.push(signal); return stem.promise; },
    decode: async () => ({}), excerpt: () => new Blob(["wav"]), measure: () => ({ bands: {} }), wait: async () => {},
    map: () => ({ rig: structuredClone(s.presets[2]) }), ...over
  };
  const run = () => runReference({ s, refresh() {}, say() {}, native: false, deps });
  return { s, stem, signals, run };
}
const ready = { blob: new Blob(["x"]) };

test("a finished suggestion survives closing the window", async () => {
  const { s, stem, run } = setup();
  openReference(s);
  const job = run();
  s.modal = null;
  stem.resolve(ready);
  await job;
  const result = s.pendingMapped;
  assert.ok(result);
  assert.equal(referenceStatus(s), "ready");
  openReference(s);
  assert.equal(s.pendingMapped, result);
  assert.equal(s.refSteps.map.state, "done");
  assert.equal(referenceStatus(s), "");
});

test("reopening during a run shows the real step", async () => {
  const { s, stem, run } = setup();
  openReference(s);
  const job = run();
  s.modal = null;
  await new Promise(done => setTimeout(done, 5));
  openReference(s);
  assert.equal(s.refSteps.stem.state, "run");
  assert.equal(referenceStatus(s), "busy");
  stem.resolve(ready);
  await job;
});

test("cancel aborts the split and a late answer changes nothing", async () => {
  const { s, stem, signals, run } = setup();
  const job = run();
  await new Promise(done => setTimeout(done, 5));
  cancelReference(s);
  assert.ok(signals[0].aborted);
  assert.equal(s.analyzing, false);
  assert.equal(s.refSteps.stem.label, "stopped");
  s.sourceMode = "guitar";
  await run();
  const second = s.pendingMapped;
  assert.ok(second);
  stem.resolve(ready);
  await job;
  assert.equal(s.pendingMapped, second);
  assert.equal(s.refError, "");
});

test("cancel while the excerpt is chosen never starts the analyzer", async () => {
  const excerpt = deferred();
  const { s, signals, run } = setup({ excerpt: () => excerpt.promise });
  const job = run();
  await new Promise(done => setTimeout(done, 5));
  cancelReference(s);
  excerpt.resolve(new Blob(["wav"]));
  await job;
  assert.equal(signals.length, 0);
});

test("a failed run keeps its error for the next opening", async () => {
  const { s, run } = setup({ separate: async () => { throw Object.assign(new Error("x"), { code: "stemWeak" }); } });
  const job = run();
  s.modal = null;
  await job;
  openReference(s);
  assert.equal(s.refError, "stemWeak");
});

test("the split gets the excerpt and its progress is shown", async () => {
  const excerpt = new Blob(["wav"]);
  const decoded = [];
  const { s, run } = setup({
    decode: async file => { decoded.push(file); return { from: file }; },
    excerpt: audio => { assert.equal(audio.from, s.pendingFile); return excerpt; },
    separate: async (wav, signal, progress) => {
      assert.equal(wav, excerpt);
      progress({ stage: "split", percent: 40 });
      assert.equal(s.refProgress.percent, 40);
      return ready;
    }
  });
  await run();
  assert.deepEqual(decoded, [s.pendingFile, ready.blob]);
  assert.equal(s.pendingMapped.audio.from, ready.blob);
  assert.equal(s.refProgress, null);
});

function fakeHost(over = {}) {
  const calls = [];
  const host = {
    calls,
    pieces: [],
    sendAudio: piece => { host.pieces.push(piece); },
    prepareAnalyzer: async () => { calls.push("prepare"); return { ok: true }; },
    startToneExtract: async () => { calls.push("extract"); return { ok: true, wavBase64: "AAAA" }; },
    releaseAnalyzer: () => { calls.push("release"); }, ...over
  };
  globalThis.window = { epiktoneHost: host };
  return host;
}
const wav = () => new Blob(["x"], { type: "audio/wav" });

test("a split prepares, sends the bytes and releases", async () => {
  let sent;
  const host = fakeHost({ startToneExtract: async request => { sent = request; return { ok: true, wavBase64: "AAAA" }; } });
  const { blob } = await separateMix(wav());
  assert.equal(blob.size, 3);
  assert.deepEqual(sent, { size: 1 });
  assert.deepEqual(host.pieces, [btoa("x")]);
  assert.deepEqual(host.calls, ["prepare", "release"]);
});

test("a long excerpt travels in pieces, the guitar comes back by address", async t => {
  const song = Uint8Array.from({ length: 500000 }, (_, i) => i * 7);
  const parts = [[1, 2], [3]];
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(parts.shift() || [])));
  let sent;
  const host = fakeHost({ startToneExtract: async request => { sent = request; return { ok: true, wavUrl: "https://juce.backend/audio/1/3" }; } });
  const { blob } = await separateMix(new Blob([song]));
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3]);
  assert.equal(host.pieces.length, 3);
  assert.ok(Buffer.concat(host.pieces.map(piece => Buffer.from(piece, "base64"))).equals(Buffer.from(song)));
  assert.deepEqual(sent, { size: song.length });

  const control = new AbortController();
  let count = 0;
  const cancelled = fakeHost({ sendAudio: () => { if (++count === 2) control.abort(); } });
  await assert.rejects(separateMix(new Blob([song]), control.signal), { name: "AbortError" });
  await new Promise(done => setTimeout(done, 60));
  assert.equal(count, 2, "no piece follows a cancel");
  assert.deepEqual(cancelled.calls, ["prepare", "release"]);
});

test("cancelling ends the analyzer at once and never starts a late split", async () => {
  const running = fakeHost({ startToneExtract: () => new Promise(() => {}) });
  const control = new AbortController();
  const job = separateMix(wav(), control.signal);
  await new Promise(done => setTimeout(done, 20));
  control.abort();
  await assert.rejects(job, { name: "AbortError" });
  assert.deepEqual(running.calls, ["prepare", "release"]);

  const prep = deferred();
  const starting = fakeHost({ prepareAnalyzer: () => prep.promise });
  const early = new AbortController();
  const second = separateMix(wav(), early.signal);
  early.abort();
  await assert.rejects(second, { name: "AbortError" });
  assert.deepEqual(starting.calls, ["release"], "the host stops a helper that is still starting");
  prep.resolve({ ok: true });
  await new Promise(done => setTimeout(done, 5));
  assert.deepEqual(starting.calls, ["release"]);
});

test("host errors keep their code, reason and setup offer", async () => {
  fakeHost({ prepareAnalyzer: async () => ({ ok: false, error: "analyzerCrashed", message: "ImportError", canInstall: true }) });
  await assert.rejects(separateMix(wav()), { code: "analyzerCrashed", detail: "ImportError", canInstall: true });
  const host = fakeHost({ startToneExtract: async () => ({ ok: false, error: "stem-weak", message: "-30 dB" }) });
  await assert.rejects(separateMix(wav()), { code: "stemWeak", detail: "-30 dB" });
  assert.deepEqual(host.calls, ["prepare", "release"]);
});

test("a failed setup shows the reason, a cancelled one does not alarm", async () => {
  const s = createSession();
  const said = [];
  const install = answer => installAnalyzer({ s, refresh() {}, say: key => said.push(key), host: { installAnalyzer: async () => answer } });
  s.refCanInstall = true;
  await install({ ok: false, error: "diskSpace", message: "C: 1.0 GB / 2.5 GB" });
  assert.deepEqual([s.refError, s.refErrorDetail, s.refCanInstall, s.installingAnalyzer], ["diskSpace", "C: 1.0 GB / 2.5 GB", true, false]);
  await install({ ok: false, error: "cancelled" });
  assert.equal(s.refError, "");
  await install({ ok: true });
  assert.equal(s.refCanInstall, false);
  assert.deepEqual(said, ["error.diskSpace", "ref.installCancelled", "ref.installDone"]);
});
