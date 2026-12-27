// Seeded synthetic guitar DI and random rigs. No recordings: results say how
// the mapper behaves on this material, not how it does on a real guitar.
import { MODELS, rigFromModel } from "../../src/catalog/palette.js";
import { clampRig, setParam } from "../../src/engine/rig.js";

export const RATE = 48000;
export const STYLES = ["lead", "strum", "riff", "arp", "stops", "mixed"];
// pluck: Karplus-Strong string, pickup resonance and tilt. bright: the same
// string without the pickup. modal: decaying inharmonic partials with another
// pickup model. acoustic: the same partials heard through a resonant body.
// Signatures use pluck only; tuning uses pluck and bright.
export const FAMILIES = ["pluck", "bright", "modal", "acoustic"];
const SECONDS = 14;

export function random(seed) {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PENTATONIC = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
const CHORDS = [[0, 7, 12, 16, 19, 24], [5, 12, 17, 21, 24], [3, 10, 15, 19, 22, 27]];

// Notes as { at, semi, length, mute, velocity }.
export function perform(style, r, key) {
  const notes = [];
  const any = Math.floor(r() * 6), root = key ?? any;
  const pick = list => list[Math.floor(r() * list.length)];
  const velocity = () => 0.65 + 0.35 * r();
  const add = (at, semi, length, mute = false, v = velocity()) => notes.push({ at, semi: semi + root, length, mute, velocity: v });
  const strum = (at, length, chord) => {
    const v = velocity();
    chord.forEach((semi, i) => add(at + i * 0.009, semi, length, false, v));
  };
  const end = SECONDS - 1;
  let t = 0.1;
  if (style === "lead") while (t < end) { const d = pick([0.25, 0.375, 0.5, 0.75, 1]); add(t, 12 + pick(PENTATONIC), d * 0.97); t += d; }
  if (style === "strum") while (t < end) { const d = pick([0.5, 1, 1, 2]); strum(t, d, pick(CHORDS)); t += d; }
  if (style === "riff") while (t < end) {
    const muted = r() < 0.65;
    const d = muted ? 0.1875 : 0.375 * (1 + Math.floor(r() * 3));
    const semi = muted ? 0 : pick(PENTATONIC.slice(0, 4));
    add(t, semi, muted ? 0.16 : d * 0.95, muted);
    add(t + 0.003, semi + 7, muted ? 0.16 : d * 0.95, muted, 0.8);
    t += d;
  }
  if (style === "arp") for (let i = 0; t < end - 0.5; i++, t += 0.3) add(t, [0, 7, 12, 16, 19, 16, 12, 7][i % 8], 1.4);
  if (style === "stops") while (t < end) {
    const d = 0.25 + 0.35 * r();
    const semi = pick(PENTATONIC.slice(0, 8));
    add(t, semi, d);
    add(t + 0.004, semi + 7, d, false, 0.8);
    t += d + 0.5 + 0.5 * r();
  }
  if (style === "mixed") {
    for (; t < 4.3; t += 0.47) add(t, 12 + pick(PENTATONIC), 0.45);
    for (; t < 9; t += 1) strum(t, 1, CHORDS[0]);
    for (; t < end; t += 0.1875) add(t, 0, 0.16, true);
  }
  return notes;
}

function resonance(x, hz, q) {
  const w = 2 * Math.PI * hz / RATE, alpha = Math.sin(w) / (2 * q), cos = Math.cos(w), a0 = 1 + alpha;
  const b = (1 - cos) / 2 / a0;
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b * x[i] + z1;
    z1 = 2 * b * x[i] + 2 * cos / a0 * y + z2;
    z2 = b * x[i] - (1 - alpha) / a0 * y;
    x[i] = y;
  }
}

function pluckString(out, note, guitar, r) {
  const period = Math.round(RATE / (82.41 * 2 ** (note.semi / 12)));
  let smooth = 0;
  const noise = Float32Array.from({ length: period }, () => { smooth += guitar.pick * (r() * 2 - 1 - smooth); return smooth * note.velocity; });
  const comb = Math.max(1, Math.round(period * guitar.position));
  const line = noise.map((x, i) => x - noise[(i - comb + period) % period]);
  const damping = note.mute ? 0.95 : note.semi >= 12 ? 0.9988 : 0.9984;
  const start = Math.round(note.at * RATE), count = Math.round(note.length * RATE);
  for (let i = 0, p = 0; i < count && start + i < out.length; i++) {
    const next = p + 1 === period ? 0 : p + 1;
    const y = line[p];
    line[p] = damping * 0.5 * (y + line[next]);
    p = next;
    out[start + i] += y * Math.min(1, (count - i) / 600);
  }
}

function modalString(out, note, guitar, r) {
  const f0 = 82.41 * 2 ** (note.semi / 12);
  const start = Math.round(note.at * RATE), count = Math.round(note.length * RATE);
  for (let k = 1; k <= 40; k++) {
    const hz = f0 * k * Math.sqrt(1 + guitar.stiffness * k * k);
    if (hz > 9000) break;
    const amp = note.velocity * Math.abs(Math.sin(Math.PI * k * guitar.position) * (guitar.body ? 1 : Math.sin(Math.PI * k * guitar.pickup))) / k ** guitar.tilt;
    const tau = (note.mute ? 0.05 : 1.6) / (1 + 0.0006 * hz) * (110 / f0) ** 0.3;
    const decay = Math.exp(-1 / (tau * RATE));
    const phase = 2 * Math.PI * r(), step = 2 * Math.PI * hz / RATE;
    const c = 2 * decay * Math.cos(step);
    let y1 = amp * Math.sin(phase), y2 = amp * Math.sin(phase - step) / decay;
    for (let i = 0; i < count && start + i < out.length; i++) {
      out[start + i] += y1 * Math.min(1, i / 40, (count - i) / 600);
      const y = c * y1 - decay * decay * y2;
      y2 = y1;
      y1 = y;
    }
  }
}

// `riff` selects the notes and `guitar` the instrument, so the same riff can
// be played on another guitar; `notes` replaces the riff. Loudest sample at -6 dBFS (nominal DI).
export function makeDi({ family, style, riff, guitar, notes }) {
  const g = random(guitar * 77 + 5);
  const model = { pick: 0.35 + 0.5 * g(), position: 0.1 + 0.15 * g(), pickup: 0.08 + 0.15 * g(),
    tilt: 0.7 + 0.5 * g(), stiffness: 1e-4 * (0.3 + g()), hz: 2500 + 2500 * g(), q: 1.2 + g() };
  if (family === "acoustic") model.body = [95 + 25 * g(), 190 + 50 * g(), 380 + 120 * g(), 2200 + 1500 * g()];
  const r = random(riff * 131 + STYLES.indexOf(style));
  const out = new Float32Array(SECONDS * RATE);
  const string = family === "modal" || family === "acoustic" ? modalString : pluckString;
  for (const note of notes || perform(style, r)) string(out, note, model, r);
  if (family === "pluck") {
    const a = 1 - Math.exp(-2 * Math.PI * 350 / RATE);
    for (let i = 0, y = 0; i < out.length; i++) out[i] = y += a * (out[i] - y);
  }
  if (family === "pluck" || family === "modal") resonance(out, model.hz, model.q);
  if (model.body) {
    const dry = out.slice();
    for (const hz of model.body) {
      const mode = dry.slice();
      resonance(mode, hz, 5);
      for (let i = 0; i < out.length; i++) out[i] += 0.35 * mode[i];
    }
  }
  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  const gain = 10 ** (-6 / 20) / peak;
  for (let i = 0; i < out.length; i++) out[i] = out[i] * gain + (r() - 0.5) * 2e-5;
  return out;
}

export function randomRig(r) {
  const between = (a, b) => a + (b - a) * r();
  const rig = rigFromModel(MODELS[Math.floor(r() * MODELS.length)]);
  const set = (pedal, key, a, b) => setParam(rig, pedal, key, between(a, b));
  rig.ampChannel = ["Clean", "Crunch", "Lead"][Math.floor(r() * 3)];
  rig.irId = ["ir_open_bright", "ir_2x12_room", "ir_4x12_mid", "ir_4x12_tight", "ir_dark_cab"][Math.floor(r() * 5)];
  set("amp", "gain", 10, 95);
  for (const key of ["bass", "mid", "treble", "presence"]) set("amp", key, 20, 80);
  set("cab", "highcut", 5000, 13000); set("cab", "lowcut", 60, 130); set("cab", "micBlend", 0, 100); set("cab", "room", 0, 45);
  set("drive", "drive", 10, 80); set("chorus", "mix", 20, 55);
  set("delay", "time", 120, 700); set("delay", "mix", 12, 45); set("delay", "fb", 10, 60);
  set("reverb", "mix", 12, 50); set("reverb", "decay", 0.8, 6);
  rig.bright = r() < 0.4;
  rig.tight = r() < 0.4;
  for (const [pedal, chance] of Object.entries({ drive: 0.45, comp: 0.4, chorus: 0.3, delay: 0.5, reverb: 0.5 })) rig.enabled[pedal] = r() < chance;
  return clampRig(rig);
}
