// Builds and drives render.cpp: rigs through the real Chain.h without JUCE.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const WORK = process.env.EPIKTONE_TONE_WORK || join(ROOT, "engine/build-tone");
const EXE = join(WORK, process.platform === "win32" ? "render.exe" : "render");
const VS_CMAKE = "C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe";

// Comments and spacing do not change the sound.
const code = path => readFileSync(join(ROOT, path), "utf8")
  .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").replace(/\s+/g, "");

// Everything that decides how a rig sounds in this renderer.
export function soundHash() {
  const factory = readFileSync(join(ROOT, "engine/src/CabinetIR.cpp"), "utf8").match(/Buffer factoryImpulse[\s\S]*?\n}/)[0];
  return createHash("sha256").update(code("engine/src/Chain.h")).update(factory.replace(/\/\/[^\n]*|\s+/g, ""))
    .update(readState().map(String).join()).digest("hex").slice(0, 16);
}

// [field, group, pedal, parameter] for every number and switch that
// EpiktoneProcessor::readState copies into ChainState.
export function readState() {
  const source = readFileSync(join(ROOT, "engine/src/PluginProcessor.cpp"), "utf8")
    .match(/ChainState EpiktoneProcessor::readState[\s\S]*?\n}/)[0];
  const rows = [];
  for (const [, field, pedal, key] of source.matchAll(/next\.(\w+) = nested\(state, "values", "(\w+)", "(\w+)"/g)) rows.push([field, "values", pedal, key]);
  for (const [, field, pedal] of source.matchAll(/next\.(\w+) = mode\("(\w+)"\)/g)) rows.push([field, "values", pedal, "mode"]);
  for (const [, field, pedal] of source.matchAll(/next\.(\w+) = flag\(state, "enabled", "(\w+)"/g)) rows.push([field, "enabled", pedal]);
  for (const field of ["tight", "bright", "phaseInvert"]) rows.push([field, field]);
  if (rows.length < 70) throw new Error("readState has a new form: update scripts/tone/renderer.mjs");
  return rows;
}

const CABS = ["ir_open_bright", "ir_2x12_room", "ir_4x12_mid", "ir_4x12_tight", "ir_dark_cab"];
let fields = null;
function stateLine(rig) {
  fields ??= readState();
  const words = ["ampChannel", ["Clean", "Crunch", "Lead"].indexOf(rig.ampChannel), "cabModel", CABS.indexOf(rig.irId)];
  for (const [field, group, pedal, key] of fields) {
    const value = group === "values" ? rig.values[pedal][key] : pedal ? rig.enabled[pedal] : rig[group];
    if (value != null) words.push(field, Number(value));
  }
  return words.join(" ");
}

export function buildRenderer() {
  const stamp = join(WORK, "built.txt");
  const want = soundHash() + createHash("sha256").update(code("scripts/tone/render.cpp")).digest("hex").slice(0, 8);
  if (existsSync(EXE) && existsSync(stamp) && readFileSync(stamp, "utf8") === want) return;
  mkdirSync(WORK, { recursive: true });
  const names = [...new Set(["ampChannel", "cabModel", ...readState().map(([field]) => field)])];
  writeFileSync(join(WORK, "fields.inc"), names.map(name => `FIELD(${name})\n`).join(""));
  const cmake = process.platform === "win32" && existsSync(VS_CMAKE) ? VS_CMAKE : "cmake";
  execFileSync(cmake, ["-S", join(ROOT, "scripts/tone"), "-B", WORK, "-DCMAKE_BUILD_TYPE=Release"], { stdio: "inherit" });
  execFileSync(cmake, ["--build", WORK, "--config", "Release"], { stdio: "inherit" });
  writeFileSync(stamp, want);
}

// Renders each rig with the DI `samples`. Returns AudioBuffer-like objects.
export function render(samples, rigs, threads = 1) {
  const head = `${samples.length} ${rigs.length}\n${rigs.map(rig => `${stateLine(rig)}\n`).join("")}`;
  const bytes = execFileSync(EXE, [String(threads)], {
    input: Buffer.concat([Buffer.from(head), Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]),
    maxBuffer: 2 ** 31 - 1, stdio: ["pipe", "pipe", "inherit"]
  });
  const all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  return rigs.map((_, job) => {
    const n = samples.length;
    const channels = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0, at = 2 * n * job; i < n; i++) { channels[0][i] = all[at + 2 * i]; channels[1][i] = all[at + 2 * i + 1]; }
    return { sampleRate: 48000, length: n, numberOfChannels: 2, getChannelData: c => channels[c] };
  });
}
