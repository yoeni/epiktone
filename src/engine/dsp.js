export function shaperCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = Math.max(0.15, amount);
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = x >= 0 ? Math.tanh(k * x) : Math.tanh(k * 0.7 * x);
  }
  return curve;
}

export function setCurve(node, key, curve) {
  if (node.__key === key) return;
  node.curve = curve;
  node.__key = key;
}

export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

export function glide(ctx, param, value, seconds) {
  const time = ctx.currentTime;
  param.cancelScheduledValues(time);
  param.setTargetAtTime(value, time, seconds || 0.03);
}

export function eqDb(knob) {
  return ((Number(knob) - 50) / 50) * 10;
}
