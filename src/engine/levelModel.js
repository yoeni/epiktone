// Approximate output loudness of a rig, relative to another rig on the same
// factory base. Factory presets are calibrated to one target (docs/agents/dsp.md),
// so an edited rig can ask for the amp Master that keeps it near that target.
//
// The model replays the static gain stages of engine/src/Chain.h (drive
// pedal waveshaper, amp pre-gain + tanh, Lead's second tanh) on a sine whose
// amplitude decays over DEPTH_DB, and averages the output power. Master and
// Cab Level are linear dB. Filters, EQ, compressor, gate and time effects are
// treated as unchanged between the two rigs.
//
// Fitted to EpiktoneProcessorSmoke --levels renders (153 channel / gain /
// drive variants of studio-clean, blues-mid and doom-slow at the nominal DI,
// peak -6 dBFS): RMS error 0.25 dB below -8 LUFS. Near the output limiter and
// at very different DI levels the prediction is rougher.
const DI_PEAK = 0.1485;
const DRIVE_FIT = 1.3185;
const DEPTH_DB = 40.75;
const PHASES = 48;
const STEPS = 24;
const SINES = Array.from({ length: PHASES }, (_, i) => Math.sin(2 * Math.PI * (i + 0.5) / PHASES));

const pct = v => Math.min(100, Math.max(0, Number(v) || 0)) / 100;
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function driveStage(values) {
  const mode = Math.trunc(num(values.mode, 0));
  const amount = pct(num(values.drive, 32));
  const hiVolt = num(values.hiVolt, 0) > 0;
  const gain = (mode === 1 ? 0.75 + 3 * amount : mode === 2 ? 1 + 7 * amount : 0.6 + 4 * amount)
    * (hiVolt ? 0.65 : 1) * DRIVE_FIT;
  const level = pct(num(values.level, 64));
  const clean = pct(num(values.cleanMix, 12));
  const out = hiVolt ? 1 : 0.8;
  return x => {
    const v = x * gain;
    // Symmetric average of the 1.65 / 2.2 asymmetric tanh slopes.
    const wet = mode === 1 ? 1.5 * v / (1 + 0.5 * Math.abs(v))
      : mode === 2 ? Math.min(0.92, Math.max(-0.92, 2.8 * v))
      : Math.tanh(v * 1.9);
    return level * ((1 - clean) * wet * out + clean * x);
  };
}

function ampStage(rig) {
  const g = pct(num(rig.values?.amp?.gain, 42));
  const channel = rig.ampChannel;
  const pre = channel === "Lead" ? 2.2 + 8 * g : channel === "Crunch" ? 1.1 + 4.5 * g : 0.35 + 1.5 * g;
  return x => {
    const z = Math.tanh(x * pre);
    return channel === "Lead" ? Math.tanh(1.55 * z) : z;
  };
}

// Saturation stages only: loudness in dB with Master at 100 % and Cab Level 0.
function stageLevelDb(rig) {
  const on = rig.enabled || {};
  const drive = on.drive ? driveStage(rig.values?.drive || {}) : null;
  const amp = on.amp !== false ? ampStage(rig) : null;
  let sum = 0;
  for (let step = 0; step < STEPS; step++) {
    const a = DI_PEAK * 10 ** (-DEPTH_DB * (step + 0.5) / STEPS / 20);
    for (const s of SINES) {
      let x = a * s;
      if (drive) x = drive(x);
      if (amp) x = amp(x);
      sum += x * x;
    }
  }
  return 10 * Math.log10(Math.max(sum / (STEPS * PHASES), 1e-20));
}

function linearDb(rig, withMaster) {
  const on = rig.enabled || {};
  let db = 0;
  if (withMaster && on.amp !== false) db += 20 * Math.log10(Math.max(pct(num(rig.values?.amp?.master, 72)), 1e-5));
  if (on.cab !== false) db += Math.min(6, Math.max(-18, num(rig.values?.cab?.level, 0)));
  return db;
}

// Relative loudness (dB, arbitrary offset). Compare only rigs on the same base.
export function predictLevelDb(rig) {
  return stageLevelDb(rig) + linearDb(rig, true);
}

// Predicted loudness of `rig` minus `baseRig` in dB.
export function levelDeltaDb(rig, baseRig) {
  return predictLevelDb(rig) - predictLevelDb(baseRig);
}

// Amp Master (integer, 8..100) that keeps `rig` near the loudness of
// `baseRig`, normally the calibrated factory preset it was derived from.
// With the amp off Master does nothing, so the rig's own value is returned.
export function levelCompensatedMaster(rig, baseRig) {
  const own = num(rig?.values?.amp?.master, 72);
  if (!rig || !baseRig || rig.enabled?.amp === false) return own;
  const db = predictLevelDb(baseRig) - stageLevelDb(rig) - linearDb(rig, false);
  const master = 100 * 10 ** (db / 20);
  return Math.round(Math.min(100, Math.max(8, master)));
}
