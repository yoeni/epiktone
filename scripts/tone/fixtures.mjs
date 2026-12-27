// Writes tests/fixtures/toneCases.json: compact measurements of tuning rigs for
// tests/reference-tone.test.js, so npm test needs no renderer.
//
//   node scripts/tone/fixtures.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { MODELS, rigFromModel } from "../../src/catalog/palette.js";
import { measure } from "../../src/engine/measure.js";
import { ROOT, buildRenderer, render } from "./renderer.mjs";
import { STYLES, makeDi, random, randomRig } from "./signals.mjs";

const round = (key, value) => typeof value === "number" ? Math.round(value * 1000) / 1000 : value;
buildRenderer();
const lines = ["pluck", "bright"].flatMap(family => STYLES.flatMap((style, k) => {
  const r = random(k + 1);
  const models = family === "bright" ? MODELS.filter(model => model.ampChannel === "Clean") : MODELS;
  const rigs = [...models.map(rigFromModel), ...Array.from({ length: 4 }, () => randomRig(r))];
  return render(makeDi({ family, style, riff: 201, guitar: 201 }), rigs, 4).map((sound, i) => JSON.stringify({
    family, style, preset: models[i]?.id, reverbMix: rigs[i].enabled.reverb ? rigs[i].values.reverb.mix : 0,
    features: measure(sound)
  }, round));
}));
writeFileSync(join(ROOT, "tests/fixtures/toneCases.json"), `[\n${lines.join(",\n")}\n]\n`);
console.log(`${lines.length} cases`);
