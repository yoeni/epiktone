// Benchmark of the "play the riff" matcher (src/engine/riffMatch.js): is the
// right riff accepted and another one refused, and does the filter help.
//
//   node scripts/tone/riffs.mjs run --set tune|held --label <name> [--jobs n] [--resume yes]
//   node scripts/tone/riffs.mjs report <name>
//
// Verdict limits were chosen on `tune`; `held` is only for the final check.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MODELS, rigFromModel } from "../../src/catalog/palette.js";
import { fftInPlace, measure } from "../../src/engine/measure.js";
import { mapFeaturesToRig } from "../../src/engine/match.js";
import * as matcher from "../../src/engine/riffMatch.js";
import { WORK, buildRenderer, render } from "./renderer.mjs";
import { describe, spectralError } from "./score.mjs";
import { RATE, STYLES, makeDi, perform, random, randomRig } from "./signals.mjs";

// Held seeds, and the held families, are not looked at while tuning.
const SETS = {
  tune: { families: ["pluck"], seeds: [11, 12, 13, 14] },
  held: { families: ["pluck", "bright", "modal"], seeds: [8001, 8002, 8003] }
};
const groups = set => SETS[set].seeds.flatMap(seed => SETS[set].families.flatMap(family => STYLES.map(style => ({ family, style, seed }))));

// The same riff as somebody else would play it.
function replay(notes, r, { timing = 0.012, tempo = 1, miss = 0, dynamics = 0.2, from = 0, to = 99 } = {}) {
  const gauss = () => (r() + r() + r() - 1.5) * 1.8;
  return notes.filter(note => note.at >= from && note.at < to && r() >= miss).map(note => ({ ...note,
    at: Math.max(0, 0.1 + (note.at - from) * tempo + timing * gauss()), length: note.length * tempo * (0.9 + 0.2 * r()),
    velocity: Math.max(0.2, note.velocity * (1 + dynamics * (2 * r() - 1))) }));
}

const TAKES = {
  close: {}, sloppy: { timing: 0.035, dynamics: 0.4 }, slower: { tempo: 1.12 }, faster: { tempo: 0.88 },
  missed: { miss: 0.12, timing: 0.02 }, part: { from: 5 }, soft: { dynamics: 0.7 }
};
const DAMAGE = {
  noisy(x, r) { for (let i = 0; i < x.length; i++) x[i] += (r() - 0.5) * 0.012 + 0.004 * Math.sin(2 * Math.PI * 50 * i / RATE); },
  clipped(x) { for (let i = 0; i < x.length; i++) x[i] = Math.max(-0.42, Math.min(0.42, x[i])); }
};

function band(level, r, bass) {
  const out = new Float32Array(14 * RATE);
  const hit = (at, tau, sound) => { for (let i = 0, n = tau * 7 * RATE; i < n; i++) { const k = Math.round(at * RATE) + i; if (k < out.length) out[k] += Math.exp(-i / tau / RATE) * sound(i / RATE); } };
  for (let beat = 0, t = 0.1; t < 13.5; beat++, t += 0.25) {
    if (beat % 4 === 0) hit(t, 0.09, s => Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-s * 40)) * s));
    if (beat % 4 === 2) hit(t, 0.06, s => 0.5 * (r() * 2 - 1) + 0.4 * Math.sin(2 * Math.PI * 190 * s));
    let old = 0;
    hit(t, 0.025, () => { const n = r() * 2 - 1, y = n - old; old = n; return 0.18 * y; });
    if (bass && beat % 2 === 0) hit(t, 0.25, s => 0.5 * Math.sin(2 * Math.PI * bass * s));
  }
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  return out.map(x => x * level / peak);
}

function buffer(source, change) {
  const channels = [0, 1].map(c => source.getChannelData(c));
  let peak = 0;
  for (const x of channels) for (const v of x) peak = Math.max(peak, Math.abs(v));
  const out = channels.map(x => x.map((v, i) => change(v / peak * 0.7, i)));
  return { ...source, getChannelData: c => out[c] };
}

function joined(buffers) {
  const length = buffers.reduce((sum, item) => sum + item.length, 0);
  const out = [0, 1].map(c => { const all = new Float32Array(length); let at = 0; for (const item of buffers) { all.set(item.getChannelData(c), at); at += item.length; } return all; });
  return { ...buffers[0], length, getChannelData: c => out[c] };
}

// The page decodes at the output device's rate, which can be 96 kHz.
function doubled(source) {
  const taps = Array.from({ length: 32 }, (_, k) => {
    const x = k - 15.5;
    return Math.sin(Math.PI * x) / (Math.PI * x) * (0.5 + 0.5 * Math.cos(Math.PI * x / 16));
  });
  const out = [0, 1].map(c => {
    const x = source.getChannelData(c), y = new Float32Array(2 * x.length);
    for (let i = 0; i < x.length; i++) {
      y[2 * i] = x[i];
      let sum = 0;
      for (let k = 0; k < 32; k++) sum += taps[k] * (x[i + k - 15] || 0);
      y[2 * i + 1] = sum;
    }
    return y;
  });
  return { ...source, sampleRate: 2 * source.sampleRate, length: 2 * source.length, getChannelData: c => out[c] };
}

function filtered(source, fir) {
  const size = 16384, step = size - fir.length;
  const spectrum = [new Float64Array(size), new Float64Array(size)];
  spectrum[0].set(fir);
  fftInPlace(...spectrum);
  // Left and right travel as one complex signal.
  const [left, right] = [0, 1].map(c => source.getChannelData(c));
  const out = [new Float32Array(left.length), new Float32Array(left.length)];
  for (let at = 0; at < left.length; at += step) {
    const re = new Float64Array(size), im = new Float64Array(size);
    re.set(left.subarray(at, at + step));
    im.set(right.subarray(at, at + step));
    fftInPlace(re, im);
    for (let k = 0; k < size; k++) {
      const a = re[k] * spectrum[0][k] - im[k] * spectrum[1][k];
      im[k] = -(re[k] * spectrum[1][k] + im[k] * spectrum[0][k]);
      re[k] = a;
    }
    fftInPlace(re, im);
    for (let i = 0; i < size && at + i < left.length; i++) { out[0][at + i] += re[i] / size; out[1][at + i] -= im[i] / size; }
  }
  return { ...source, getChannelData: c => out[c] };
}

async function runGroup({ family, style, seed }) {
  const r = random(seed * 91 + STYLES.indexOf(style) * 13 + family.length);
  const key = Math.floor(r() * 6);
  const compose = (n, k = key, s = style) => perform(s, random(n * 131 + STYLES.indexOf(s)), k);
  const notes = compose(seed);
  const own = makeDi({ family, style, riff: seed, guitar: seed, notes });
  const rows = [];
  const truths = [rigFromModel(MODELS[Math.floor(r() * MODELS.length)]), randomRig(r)];
  // The player's guitar differs; every other one is another kind of string.
  const guitar = seed + 700;
  const di = (played, other = family) => makeDi({ family: other, style, riff: seed + 1, guitar, notes: played });
  const otherFamily = { pluck: "modal", bright: "pluck", modal: "pluck" }[family];
  const takes = [
    ...Object.entries(TAKES).map(([name, how]) => ({ name, same: true, di: di(replay(notes, r, how)) })),
    ...Object.entries(DAMAGE).map(([name, damage]) => { const x = di(replay(notes, r)); damage(x, r); return { name, same: true, di: x }; }),
    { name: "other pickup", same: true, di: di(replay(notes, r), otherFamily) },
    ...["drums", "residue"].map(name => ({ name, same: true, di: di(replay(notes, r)), reference: name })),
    { name: "inside a song", same: true, di: di(replay(notes, r)), reference: "song" },
    { name: "96 kHz file", same: true, di: di(replay(notes, r)), reference: "96k" },
    { name: "another song", same: false, di: di(replay(notes, r)), reference: "elsewhere" },
    // An arpeggio in the same key is the same riff, and "mixed" shares its end.
    ...["arp", "mixed"].includes(style) ? [] : [1, 2, 3].map(n => ({ name: "same key and tempo", same: false, di: di(replay(compose(seed + 300 * n), r)) })),
    { name: "other key", same: false, di: di(replay(compose(seed + 1300, (key + 3) % 6), r)) },
    { name: "other style", same: false, di: di(replay(compose(seed, key, STYLES[(STYLES.indexOf(style) + 1) % 6]), r)) }
  ];
  const drums = band(0.35, r, 0), residue = band(0.09, r, 62);
  const heldNotes = compose(seed + 2000);
  const heldOwn = makeDi({ family, style, riff: seed + 2, guitar: seed, notes: heldNotes });
  const heldUser = makeDi({ family, style, riff: seed + 2, guitar, notes: heldNotes });
  for (const [t, truth] of truths.entries()) {
    const [raw] = render(own, [truth]);
    const goal = describe(raw), [heldGoal] = render(heldOwn, [truth]).map(describe);
    const clean = buffer(raw, v => v);
    // Three other riffs in the same key, tempo and tone.
    const around = [1, 2, 3].map(n => buffer(render(makeDi({ family, style, riff: seed, guitar: seed, notes: compose(seed + 400 * n) }), [truth])[0], v => v));
    const { rig } = mapFeaturesToRig(measure(clean), { source: "reference" });
    const [heldBefore] = render(heldUser, [rig]);
    const heldError = spectralError(describe(heldBefore), heldGoal);
    for (const take of takes) {
      if (take.name === "another song" && ["arp", "mixed"].includes(style)) continue;
      const extra = { drums, residue }[take.reference];
      const reference = extra ? buffer(clean, (v, i) => v + extra[i]) : take.reference === "song" ? joined([around[0], clean, ...around.slice(1)])
        : take.reference === "elsewhere" ? joined(around) : take.reference === "96k" ? doubled(clean) : clean;
      const [wet] = render(take.di, [rig]);
      const dry = { sampleRate: RATE, length: take.di.length, numberOfChannels: 1, getChannelData: () => take.di };
      const started = performance.now();
      const match = await matcher.matchRiff({ reference, dry, wet, firRate: RATE });
      const ms = performance.now() - started;
      const fixed = filtered(wet, match.fir);
      const { beforeDb, afterDb } = await matcher.compareRiff({ reference, before: wet, after: fixed });
      rows.push({ family, style, seed, truth: t ? "random" : "preset", take: take.name, same: take.same, ms,
        verdict: match.verdict, similarity: match.similarity, cost: match.cost, chance: match.chance, gains: match.gainsDb.map(g => g.db),
        beforeDb, afterDb, before: spectralError(describe(wet), goal), after: spectralError(describe(fixed), goal),
        heldBefore: heldError, heldAfter: spectralError(describe(filtered(heldBefore, match.fir)), heldGoal) });
    }
  }
  return rows;
}

async function run({ set, label, jobs = 5, resume }) {
  buildRenderer();
  const dir = join(WORK, "riffs", label);
  if (resume !== "yes") rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const count = groups(set).length;
  let next = 0;
  await Promise.all(Array.from({ length: Number(jobs) }, async () => {
    while (next < count) {
      const shard = next++;
      if (existsSync(join(dir, `${shard}.json`))) continue;
      await new Promise((done, fail) => spawn(process.execPath,
        [fileURLToPath(import.meta.url), "shard", "--set", set, "--index", String(shard), "--out", join(dir, `${shard}.json`)], { stdio: "inherit" })
        .on("exit", code => code ? fail(new Error(`shard ${shard} failed`)) : done()));
    }
  }));
}

export function load(label) {
  const dir = join(WORK, "riffs", label);
  return readdirSync(dir).flatMap(name => JSON.parse(readFileSync(join(dir, name), "utf8")));
}

const mean = list => list.reduce((a, b) => a + b, 0) / (list.length || 1);

function report(label) {
  const rows = load(label);
  const line = (name, list) => {
    const count = verdict => list.filter(row => row.verdict === verdict).length;
    const of = key => mean(list.map(row => row[key])).toFixed(2);
    console.log(`| ${name} | ${list.length} | ${count("same")}/${count("unsure")}/${count("different")} | ${of("before")} → ${of("after")} | ${of("heldBefore")} → ${of("heldAfter")} | ${list.filter(row => row.heldAfter > row.heldBefore + 0.2).length} |`);
  };
  for (const family of new Set(rows.map(row => row.family))) {
    const own = rows.filter(row => row.family === family);
    console.log(`\n## ${family}\n\n| take | cases | same/unsure/different | played riff, dB | other riff, dB | other riff worse by >0.2 dB |\n|---|---|---|---|---|---|`);
    for (const same of [true, false]) {
      const list = own.filter(row => row.same === same);
      line(same ? "**right riff**" : "**wrong riff**", list);
      for (const take of new Set(list.map(row => row.take))) line(take, list.filter(row => row.take === take));
    }
    for (const truth of ["preset", "random"]) line(`right riff, ${truth} tone`, own.filter(row => row.same && row.truth === truth));
  }
  console.log(`\nmatching takes ${mean(rows.map(row => row.ms)).toFixed(0)} ms on average`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(...process.argv.slice(2));

async function main(command, ...rest) {
  const options = {};
  if (command !== "report") for (let i = 0; i < rest.length; i += 2) options[rest[i].replace(/^--/, "")] = rest[i + 1];
  if (command === "run") await run(options);
  else if (command === "report") report(rest[0]);
  else if (command === "shard") writeFileSync(options.out, JSON.stringify(await runGroup(groups(options.set)[Number(options.index)])));
}
