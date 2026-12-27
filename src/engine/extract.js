import { hostAudio } from "./host.js";

// Sends a WAV excerpt (excerpt.js) to the local analyzer and returns the guitar.
// In the app the host runs the analyzer. In `npm run dev` the Vite server proxies
// /analyzer to `python extractor/extract_tone.py --dev`. Matching stays in match.js.

const CODES = {
  "demucs-missing": "demucsMissing",
  "stem-weak": "stemWeak",
  "stem-missing": "stemMissing",
  "bad-audio": "decode"
};
const HOST_CODES = ["analyzerMissing", "analyzerTimeout", "analyzerCrashed", "helper", "big"];

function coded(error, detail = "") {
  const err = new Error(error || "demucs");
  err.code = CODES[error] || (HOST_CODES.includes(error) ? error : "demucs");
  err.detail = detail || "";
  return err;
}

export function bytesFromBase64(value) {
  return new Blob([Uint8Array.from(atob(value), char => char.charCodeAt(0))], { type: "audio/wav" });
}

async function resultFromJson(data) {
  if (!data || data.ok === false) throw coded(data?.error, data?.message);
  if (data.wavUrl) return { blob: await hostAudio(data.wavUrl).catch(() => { throw coded("helper"); }) };
  if (!data.wavBase64) throw coded("stem-missing");
  return { blob: bytesFromBase64(data.wavBase64) };
}

async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

const PIECE = 192 * 1024; // bytes; a multiple of three, so every piece is whole Base64

// The host reads messages on its interface thread. Short ones with pauses keep the
// window moving. A hidden page gets no pause: its timers may fire once a second.
async function sendAudio(host, wav, signal) {
  for (let at = 0; at < wav.size; at += PIECE) {
    if (at && !globalThis.document?.hidden) await new Promise(done => setTimeout(done, 10));
    const piece = await base64(wav.slice(at, at + PIECE));
    if (signal?.aborted) return;
    host.sendAudio(piece);
  }
}

// Stops waiting at once; releasing the analyzer afterwards ends the work itself.
function abortable(promise, signal) {
  if (!signal) return promise;
  const aborted = () => new DOMException("Cancelled", "AbortError");
  if (signal.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(aborted()), { once: true });
    promise.then(resolve, reject);
  });
}

async function separateOnHost(host, wav, signal, onProgress) {
  const unsubscribe = host.onAnalyzerProgress?.(event => { if (!signal?.aborted) onProgress?.(event); });
  try {
    const prep = await abortable(host.prepareAnalyzer(), signal);
    if (!prep?.ok) throw Object.assign(coded(prep?.error || "helper", prep?.message), { canInstall: !!prep?.canInstall });
    await abortable(sendAudio(host, wav, signal), signal);
    const reply = await abortable(host.startToneExtract({ size: wav.size }), signal);
    return await abortable(resultFromJson(reply), signal);
  } finally {
    unsubscribe?.();
    host.releaseAnalyzer();
  }
}

export async function separateMix(wav, signal, onProgress) {
  const host = window.epiktoneHost;
  if (host?.startToneExtract) return separateOnHost(host, wav, signal, onProgress);
  let data;
  try {
    const response = await fetch("/analyzer/extract", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav, signal });
    data = await response.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw coded("helper");
  }
  return resultFromJson(data);
}
