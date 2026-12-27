import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dictionaryKeys, makeI18n } from "../src/i18n.js";
import { mapFeaturesToRig, matchText } from "../src/engine/match.js";
import { MODULE_SPECS } from "../src/pedals/moduleSpecs.js";
import { suggestionReasons } from "../src/state/reasons.js";

const { en, tr } = dictionaryKeys;

test("both languages define the same texts", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
});

test("module switches and section titles have a text in both languages", () => {
  for (const { flags, sections = [] } of Object.values(MODULE_SPECS)) {
    for (const key of [...flags.map(name => `toggle.${name}`), ...sections.map(({ label }) => `section.${label}`)]) {
      assert.ok(en[key] && tr[key], key);
    }
  }
});

test("texts named in components exist", () => {
  const dir = fileURLToPath(new URL("../src/components/", import.meta.url));
  const { t } = makeI18n("en");
  for (const file of readdirSync(dir).filter(name => name.endsWith(".jsx"))) {
    for (const [, key] of readFileSync(dir + file, "utf8").matchAll(/\bt\("([\w.]+)"/g)) {
      assert.notEqual(t(key), key, `${file}: ${key}`);
    }
  }
});

test("every reason behind a suggestion is readable", () => {
  const cases = JSON.parse(readFileSync(new URL("./fixtures/toneCases.json", import.meta.url), "utf8"));
  const rigs = cases.map(({ features }) => mapFeaturesToRig(features, { source: "reference" }).rig);
  for (const text of ["metal, no gate, no compression, no delay", "blues, distortion olmasın", "caz, reverb yok korus yok drive yok"]) {
    rigs.push(matchText(text).rig);
  }
  for (const lang of ["en", "tr"]) {
    const { trait } = makeI18n(lang);
    for (const rig of rigs) for (const item of suggestionReasons(rig, rig, { params: {} }, "")) {
      const { cue, effect } = trait(item);
      assert.ok(!/^trait\.|\{\w+\}|undefined|NaN/.test(`${cue} ${effect}`), `${lang} ${item.id}: ${cue} / ${effect}`);
    }
  }
});

test("every code and stage the analyzer reports has a text", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const host = read("../engine/src/AnalyzerHost.cpp");
  const sources = [host, read("../extractor/extract_tone.py"), read("../extractor/setup_analyzer.ps1")].join("\n");
  const stages = [...sources.matchAll(/EPIKTONE-STAGE (\w+)"|report\("STAGE", "(\w+)"\)|= \{ "(\w+)", \{\}, -1 \}|callback\(\{ "(\w+)"/g)].map(match => match.slice(1).find(Boolean));
  const codes = [...host.matchAll(/failure\("(\w+)"|[?:] "(\w+)"/g)].map(match => match[1] || match[2]).filter(code => code !== "cancelled");
  assert.ok(stages.length >= 9 && codes.length >= 9, `${stages} / ${codes}`);
  for (const key of [...stages.map(name => `refStage.${name}`), ...codes.map(name => `error.${name}`)]) assert.ok(en[key] && tr[key], key);
});
