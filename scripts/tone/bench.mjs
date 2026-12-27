// Closed-loop tone benchmark: render a known rig, analyse the audio, map it to
// a rig, render that and compare. See docs/agents/analysis.md.
//
//   node scripts/tone/bench.mjs run --set held --label after [--jobs 5] [--resume yes] [--src <checkout>/src]
//   node scripts/tone/bench.mjs report before after
//
// `tune` may be looked at while changing the mapper. `held` is frozen: other
// riffs, guitars and rigs, and two DI families that tuning never sees.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MODELS, rigFromModel } from "../../src/catalog/palette.js";
import { WORK, buildRenderer, render } from "./renderer.mjs";
import { FAMILIES, STYLES, makeDi, random, randomRig } from "./signals.mjs";
import { describe, spectralError } from "./score.mjs";

const RANDOM_RIGS = 20;
const SETS = {
  tune: { families: ["pluck", "bright"], seeds: [1, 2, 3, 4] },
  // 9001-9003 were used to judge the first version and are spent.
  held: { families: FAMILIES, seeds: [9101, 9102, 9103] }
};
const EFFECTS = ["delay", "reverb", "chorus", "comp", "drive"];
const KNOBS = [["amp", "gain"], ["amp", "bass"], ["amp", "mid"], ["amp", "treble"], ["amp", "presence"],
  ["cab", "highcut"], ["cab", "lowcut"], ["cab", "micBlend"], ["reverb", "mix"], ["reverb", "decay"],
  ["delay", "time"], ["delay", "mix"], ["delay", "fb"]];

// Seed by seed, so an interrupted run is still a balanced sample.
const groupsOf = set => SETS[set].seeds.flatMap(seed => SETS[set].families.flatMap(family => STYLES.flatMap(style =>
  ["presets", "random"].map(part => ({ family, style, seed, part })))));

const summary = rig => ({
  model: rig.ampModelId, channel: rig.ampChannel, cab: rig.irId, enabled: rig.enabled,
  knobs: Object.fromEntries(KNOBS.map(([pedal, key]) => [`${pedal}.${key}`, rig.values[pedal][key]]))
});

// Recordings arrive near full scale; a rig with a low Master does not.
function normalized(buffer) {
  const channels = [0, 1].map(c => buffer.getChannelData(c));
  const peak = channels.reduce((top, x) => x.reduce((a, b) => Math.max(a, Math.abs(b)), top), 0);
  const scaled = channels.map(x => x.map(v => v * 0.7 / peak));
  return { ...buffer, getChannelData: c => scaled[c] };
}

async function runGroup({ family, style, seed, part }, src) {
  const { measure } = await import(new URL("engine/measure.js", src));
  const { mapFeaturesToRig } = await import(new URL("engine/match.js", src));
  const own = makeDi({ family, style, riff: seed, guitar: seed });
  // Another riff, played on the reference's guitar and on the user's guitar.
  const other = makeDi({ family, style, riff: seed + 500, guitar: seed });
  const user = makeDi({ family, style, riff: seed + 500, guitar: seed + 700 });
  const presets = MODELS.map(rigFromModel);
  const isPreset = part === "presets";
  const r = random(seed * 37 + FAMILIES.indexOf(family) * 7 + STYLES.indexOf(style));
  const truths = isPreset ? presets : Array.from({ length: RANDOM_RIGS }, () => randomRig(r));
  const references = render(own, truths);
  const presetSounds = (isPreset ? references : render(own, presets)).map(describe);
  const presetPlayed = render(user, presets).map(describe);
  const targets = isPreset ? presetSounds : references.map(describe);
  const heard = render(other, truths).map(describe);
  const ideal = isPreset ? presetPlayed : render(user, truths).map(describe);
  const mapped = references.map(reference => {
    const features = measure(normalized(reference));
    return { features, ...mapFeaturesToRig(features, { source: "reference", fileName: "x.wav" }) };
  });
  const results = render(own, mapped.map(item => item.rig)).map(describe);
  const played = render(user, mapped.map(item => item.rig)).map(describe);
  const rows = [];
  for (const [i, truth] of truths.entries()) {
    const { features, rig, model, axes, confidence } = mapped[i];
    const target = targets[i], result = results[i];
    const base = MODELS.findIndex(item => item.id === model.id);
    const errors = presetSounds.map(sound => spectralError(sound, target));
    rows.push({
      set: part, family, style, seed, truth: summary(truth), mapped: summary(rig),
      sat: axes?.sat, confidence,
      error: spectralError(result, target), baseError: errors[base],
      presetErrors: errors, presetCrests: presetSounds.map(sound => sound.crest), crest: target.crest,
      bestError: Math.min(...errors.filter((_, k) => !isPreset || k !== i)),
      crestError: Math.abs(result.crest - target.crest), baseCrestError: Math.abs(presetSounds[base].crest - target.crest),
      tilt: target.bands.map((v, k) => result.bands[k] - v),
      user: spectralError(played[i], heard[i]), userBase: spectralError(presetPlayed[base], heard[i]), userIdeal: spectralError(ideal[i], heard[i]),
      features
    });
  }
  return rows;
}

async function run(options) {
  buildRenderer();
  const dir = join(WORK, "results", options.label);
  if (options.resume !== "yes") rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const groups = groupsOf(options.set);
  let next = 0;
  const started = Date.now();
  // One process per DI, each well under a minute.
  await Promise.all(Array.from({ length: Number(options.jobs || 5) }, async () => {
    while (next < groups.length) {
      const shard = next++;
      if (existsSync(join(dir, `${shard}.json`))) continue;
      await new Promise((done, fail) => {
        const args = [fileURLToPath(import.meta.url), "shard", "--set", options.set, "--index", shard,
          "--out", join(dir, `${shard}.json`), "--src", resolve(options.src || "src")];
        spawn(process.execPath, args.map(String), { stdio: "inherit" }).on("exit", code => code ? fail(new Error(`shard ${shard} failed`)) : done());
      });
    }
  }));
  console.log(`${options.label}: ${groups.length} shards in ${Math.round((Date.now() - started) / 1000)} s`);
}

export function load(label) {
  const dir = join(WORK, "results", label);
  if (!existsSync(dir)) throw new Error(`no results named ${label}`);
  return readdirSync(dir).flatMap(name => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

const mean = values => values.reduce((a, b) => a + b, 0) / (values.length || 1);

export function stats(rows) {
  const share = (list, test) => `${list.filter(test).length}/${list.length}`;
  const of = key => mean(rows.map(row => row[key])).toFixed(2);
  const out = {
    cases: rows.length,
    "error, mapped rig (dB)": of("error"),
    "error, its own preset (dB)": of("baseError"),
    "error, best preset in hindsight (dB)": of("bestError"),
    "mapped better than own preset": share(rows, row => row.error < row.baseError - 1e-9),
    "mapped worse than own preset by >0.5 dB": share(rows, row => row.error > row.baseError + 0.5),
    "crest error, mapped (dB)": of("crestError"),
    "crest error, own preset (dB)": of("baseCrestError"),
    "other guitar and riff, mapped (dB)": of("user"),
    "other guitar and riff, own preset (dB)": of("userBase"),
    "other guitar and riff, true rig (dB)": of("userIdeal"),
    "channel": share(rows, row => row.truth.channel === row.mapped.channel)
  };
  for (const channel of ["Clean", "Crunch", "Lead"]) {
    const list = rows.filter(row => row.truth.channel === channel);
    out[`  true ${channel} read as Clean/Crunch/Lead`] = ["Clean", "Crunch", "Lead"].map(to => list.filter(row => row.mapped.channel === to).length).join("/");
  }
  out.cab = share(rows, row => row.truth.cab === row.mapped.cab);
  for (const effect of EFFECTS) {
    out[`${effect} found, false`] = [true, false].map(on => share(rows.filter(row => !!row.truth.enabled[effect] === on), row => row.mapped.enabled[effect])).join(", ");
  }
  for (const [pedal, key] of KNOBS) {
    const list = pedal === "delay" || pedal === "reverb" ? rows.filter(row => row.truth.enabled[pedal] && row.mapped.enabled[pedal]) : rows;
    if (list.length) out[`${pedal}.${key} mean abs error`] = mean(list.map(row => Math.abs(row.truth.knobs[`${pedal}.${key}`] - row.mapped.knobs[`${pedal}.${key}`]))).toFixed(1);
  }
  const top = mean(rows.map(row => mean(row.tilt.slice(-3))));
  out["mean bias above 4.5 kHz (dB)"] = top.toFixed(1);
  for (const level of new Set(rows.map(row => row.confidence))) {
    const list = rows.filter(row => row.confidence === level);
    out[`confidence ${level}: channel right, error`] = `${share(list, row => row.truth.channel === row.mapped.channel)}, ${mean(list.map(row => row.error)).toFixed(2)}`;
  }
  return out;
}

function report(labels) {
  const all = labels.map(load);
  for (const set of ["presets", "random"]) for (const family of FAMILIES) {
    const tables = all.map(rows => rows.filter(row => row.set === set && row.family === family)).map(rows => rows.length ? stats(rows) : null);
    if (!tables.some(Boolean)) continue;
    console.log(`\n## ${family} DI, ${set === "presets" ? "factory presets" : "random rigs"}\n`);
    console.log(`| | ${labels.join(" | ")} |\n|---|${labels.map(() => "---|").join("")}`);
    for (const key of new Set(tables.flatMap(table => Object.keys(table || {})))) {
      console.log(`| ${key} | ${tables.map(table => table?.[key] ?? "").join(" | ")} |`);
    }
  }
}

function options(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, "")] = argv[i + 1];
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "run") await run(options(rest));
  else if (command === "report") report(rest);
  else if (command === "shard") {
    const { set, index, out, src } = options(rest);
    writeFileSync(out, JSON.stringify(await runGroup(groupsOf(set)[Number(index)], pathToFileURL(src + "/"))));
  } else {
    console.error("usage: bench.mjs run --set tune|held --label <name> [--jobs n] [--resume yes] [--src dir] | report <label>...");
    process.exitCode = 1;
  }
}
