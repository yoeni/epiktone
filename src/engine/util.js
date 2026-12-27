export function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

export function blend(modelVal, measured, weight) {
  return modelVal * (1 - weight) + measured * weight;
}
