export function latencyMs(cfg) {
  const overhead = cfg.driver === "ASIO" ? 1.5 : cfg.driver === "CoreAudio" ? 1.8 : 3.2;
  return (cfg.buf / cfg.sr) * 1000 + overhead;
}

export function formatValue(def, val, lang) {
  const span = def.max - def.min;
  const decimals = def.step != null ? (def.step < 0.1 ? 2 : def.step < 1 ? 1 : 0) : (span <= 20 ? 1 : 0);
  const safe = Number.isFinite(Number(val)) ? Number(val) : def.def;
  const num = decimals === 2 ? safe.toFixed(2) : decimals === 1 ? safe.toFixed(1) : String(Math.round(safe));
  if (!def.unit) return num;
  if (def.unit === "%") return lang === "tr" ? `%${num}` : `${num}%`;
  if (def.unit === ":1") return `${num}:1`;
  return `${num} ${def.unit}`;
}
