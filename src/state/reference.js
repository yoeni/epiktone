import { excerptWav } from "../engine/excerpt.js";
import { errorCode } from "../engine/measure.js";
import { ensureRigDefaults } from "../engine/rig.js";
import { blankSteps } from "./session.js";

// The file is decoded in memory: about ten minutes of CD audio, or a long MP3.
const MAX_BYTES = 100 * 1024 * 1024;

export function openReference(s) {
  s.modal = "extract";
  s.refUnseen = false;
}

// For the toolbar: work that continues, or finished, behind a closed window.
export function referenceStatus(s) {
  if (s.analyzing) return "busy";
  return s.refUnseen ? "ready" : "";
}

// A new file or source type makes the old measurement meaningless.
export function clearReference(s) {
  s.refError = "";
  s.refErrorDetail = "";
  s.refNotice = "";
  s.refCanInstall = false;
  s.refSteps = blankSteps();
  s.refProgress = null;
  s.pendingMapped = null;
  s.pendingFeatures = null;
  s.riff.error = "";
  s.refUnseen = false;
}

function stopSteps(s) {
  for (const step of Object.values(s.refSteps)) {
    if (step.state === "run") Object.assign(step, { state: "", label: "stopped" });
  }
}

export function cancelReference(s) {
  if (!s.refRun) return false;
  s.refRun.abort();
  s.refRun = null;
  s.analyzing = false;
  s.refNotice = "";
  s.refProgress = null;
  stopSteps(s);
  return true;
}

export async function runReference({ s, refresh, say, native, deps }) {
  if (s.analyzing) return;
  if (!s.pendingFile) {
    s.refError = "needSource";
    say("ref.needSource");
    refresh();
    return;
  }
  clearReference(s);
  const run = new AbortController();
  s.refRun = run;
  s.analyzing = true;
  const file = s.pendingFile;
  const guitarOnly = s.sourceMode !== "mix";
  const live = () => s.refRun === run;
  // Each step yields so the page can paint and a cancel can land.
  async function step(key, running, done, work) {
    s.refSteps[key] = { state: "run", label: running };
    refresh();
    await deps.wait();
    if (!live()) return undefined;
    const result = await work();
    if (live()) s.refSteps[key] = { state: "done", label: done };
    return result;
  }
  try {
    if (file.size > MAX_BYTES) throw Object.assign(new Error("big"), { code: "big" });
    let audio = await step("read", "reading", "decoded", () => deps.decode(file));
    if (!live()) return;
    if (guitarOnly) {
      s.refSteps.stem = { state: "skip", label: "skippedGuitar" };
    } else {
      audio = await step("stem", "separating", "stemReady", async () => {
        const progress = event => {
          if (!live()) return;
          s.refProgress = event;
          refresh();
        };
        const excerpt = await (deps.excerpt || excerptWav)(audio);
        if (!live()) return undefined;
        const stem = await deps.separate(excerpt, run.signal, progress);
        return live() ? deps.decode(stem.blob) : undefined;
      });
      s.refProgress = null;
      if (!live()) return;
    }
    const features = await step("measure", "measuring", "measured", () => deps.measure(audio));
    if (!live()) return;
    const mapped = await step("map", "mapping", "mapped", () => deps.map(features, {
      fileName: guitarOnly ? file.name : `guitar-${file.name || "stem.wav"}`,
      source: "reference",
      honestyKey: guitarOnly ? "honesty.guitar" : "honesty.mix"
    }));
    if (!live()) return;
    s.refNotice = guitarOnly ? "guitar" : "";
    s.pendingFeatures = features;
    s.pendingMapped = { rig: ensureRigDefaults(mapped.rig), audio };
    s.refUnseen = s.modal !== "extract";
    say("ref.ready");
  } catch (err) {
    if (!live()) return;
    s.refProgress = null;
    stopSteps(s);
    s.refCanInstall = !!err?.canInstall && native;
    s.refErrorDetail = err?.detail || "";
    s.refError = errorCode(err);
    say(`error.${s.refError}`);
  } finally {
    if (live()) {
      s.refRun = null;
      s.analyzing = false;
      refresh();
    }
  }
}

/** Installs the analyzer through the host. Runs beside the page, so it can be cancelled. */
export async function installAnalyzer({ s, refresh, say, host }) {
  if (s.installingAnalyzer || s.analyzing) return;
  s.installingAnalyzer = true;
  s.refError = "";
  s.refErrorDetail = "";
  s.refProgress = null;
  const unsubscribe = host.onAnalyzerProgress?.(event => {
    s.refProgress = event;
    refresh();
  });
  refresh();
  try {
    const result = await host.installAnalyzer();
    if (result?.ok) {
      s.refCanInstall = false;
      say("ref.installDone");
    } else if (result?.error === "cancelled") {
      say("ref.installCancelled");
    } else {
      s.refError = result?.error || "installFailed";
      s.refErrorDetail = result?.message || "";
      say(`error.${s.refError}`);
    }
  } finally {
    unsubscribe?.();
    s.installingAnalyzer = false;
    s.refProgress = null;
    refresh();
  }
}
