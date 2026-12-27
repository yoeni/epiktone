import { amp } from "./amp.js";
import { cab } from "./cab.js";
import { chorus } from "./chorus.js";
import { comp } from "./comp.js";
import { delay } from "./delay.js";
import { drive } from "./drive.js";
import { gate } from "./gate.js";
import { reverb } from "./reverb.js";

export const PEDALS = [gate, comp, drive, amp, cab, chorus, delay, reverb];

// Null entries are editor controls only. Amp switches and delaySync retain
// their original top-level preset keys; all other switches are numeric DSP values.
const switches = {
  gate: ["hissCut", "lookahead"], comp: ["scHpf", "air"], drive: ["fat", "hiVolt"],
  amp: ["tight", "bright"], cab: [null, "hiRes"], chorus: ["warm", "wide"],
  delay: ["delaySync", "ducking"], reverb: ["preHpf", "freeze"]
};
export function flagActive(rig, pedal, index, ui) {
  const key = pedal.flagKeys[index];
  if (!key) return !!ui?.[index];
  return !!(pedal.id === "amp" || key === "delaySync" ? rig[key] : rig.values[pedal.id][key]);
}

PEDALS.forEach((pedal, index) => {
  pedal.order = index;
  pedal.flagKeys = switches[pedal.id];
  // Inline dial definitions extend the original schema without shifting legacy indices.
  for (const item of pedal.layout) {
    if (typeof item !== "string") pedal.params.push({ min: 0, max: 100, unit: "%", ...item });
  }
  if (pedal.id === "amp") return;
  for (const k of ["mode", ...pedal.flagKeys]) {
    if (!k || k === "delaySync") continue;
    pedal.params.push({ k, min: 0, max: k === "mode" ? 2 : 1, def: 0, step: 1, hiddenKnob: true });
  }
});

export const PEDAL_BY_ID = Object.fromEntries(PEDALS.map((pedal) => [pedal.id, pedal]));

export const pedalUi = { en: {}, tr: {} };
export const pedalTraits = { en: {}, tr: {} };
export const pedalParams = { en: {}, tr: {} };

PEDALS.forEach((pedal) => {
  ["en", "tr"].forEach((lang) => {
    Object.entries(pedal.copy[lang]).forEach(([key, value]) => {
      if (key.startsWith("param.")) pedalParams[lang][key.slice(6)] = value;
      else pedalUi[lang][key] = value;
    });
    Object.assign(pedalTraits[lang], pedal.traits[lang]);
  });
});
