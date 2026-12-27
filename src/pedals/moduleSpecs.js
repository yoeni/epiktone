import { PEDALS } from "./index.js";

export const MODULE_SPECS = Object.fromEntries(PEDALS.map((pedal) => {
  const knobs = pedal.layout.map((item) =>
    pedal.params.find((param) => param.k === (typeof item === "string" ? item : item.k)));
  return [pedal.id, { ...pedal, knobs }];
}));
