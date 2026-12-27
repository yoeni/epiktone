import { IR_LIBRARY } from "../catalog/cabinets.js";
import { PEDALS, PEDAL_BY_ID } from "../pedals/index.js";

const CAB_VOICES = ["neutral", ...IR_LIBRARY.map((ir) => ir.id)];

export const DEFAULT_CHAIN_ORDER = PEDALS.map((pedal) => pedal.id);

export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function quantize(def, value) {
  const span = def.max - def.min;
  const decimals = def.step != null ? (def.step < 0.1 ? 2 : def.step < 1 ? 1 : 0) : def.digits ?? (span <= 20 ? 1 : 0);
  const n = Math.min(def.max, Math.max(def.min, Number(value)));
  if (!Number.isFinite(n)) return def.def;
  return Number(n.toFixed(decimals));
}

export function defaultValues() {
  const values = {};
  PEDALS.forEach((pedal) => {
    values[pedal.id] = {};
    pedal.params.forEach((def) => { values[pedal.id][def.k] = def.def; });
  });
  return values;
}

export function defaultEnabled() {
  const enabled = {};
  PEDALS.forEach((pedal) => { enabled[pedal.id] = !!pedal.defaultOn; });
  return enabled;
}

export function normalizeChainOrder(order) {
  if (!Array.isArray(order)) return [...DEFAULT_CHAIN_ORDER];
  const valid = [];
  const seen = new Set();
  order.forEach((id) => {
    if (PEDAL_BY_ID[id] && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
    }
  });
  DEFAULT_CHAIN_ORDER.forEach((id) => {
    if (!seen.has(id)) valid.push(id);
  });
  return valid;
}

export function ensureRigDefaults(rig) {
  if (!rig) return rig;
  if (!rig.values) rig.values = defaultValues();
  if (!rig.enabled) rig.enabled = defaultEnabled();
  PEDALS.forEach((pedal) => {
    if (!rig.values[pedal.id]) rig.values[pedal.id] = {};
    pedal.params.forEach((def) => {
      if (rig.values[pedal.id][def.k] == null || !Number.isFinite(Number(rig.values[pedal.id][def.k]))) {
        rig.values[pedal.id][def.k] = def.def;
      }
    });
    if (rig.enabled[pedal.id] == null) rig.enabled[pedal.id] = !!pedal.defaultOn;
  });
  rig.chainOrder = normalizeChainOrder(rig.chainOrder);
  // Set only on a cabinet made by the riff match: the voicing of its base.
  if (!CAB_VOICES.includes(rig.irVoice) || !String(rig.irId).startsWith("ir_user_")) delete rig.irVoice;
  return rig;
}

export function paramDef(id, key) {
  const pedal = PEDAL_BY_ID[id];
  return pedal ? pedal.params.find((def) => def.k === key) : null;
}

export function setParam(rig, mod, key, value) {
  ensureRigDefaults(rig);
  const def = paramDef(mod, key);
  rig.values[mod][key] = def ? quantize(def, value) : value;
}

export function clampRig(rig) {
  ensureRigDefaults(rig);
  PEDALS.forEach((pedal) => {
    pedal.params.forEach((def) => {
      rig.values[pedal.id][def.k] = quantize(def, rig.values[pedal.id][def.k]);
    });
  });
  if (!["Clean", "Crunch", "Lead"].includes(rig.ampChannel)) rig.ampChannel = "Clean";
  return rig;
}
