// Keep the exact beat between toggles: rounding dotted milliseconds or BPM is lossy.
function setBeat(rig, beat, timeDef, quantize) {
  const v = rig.values.delay;
  rig.bpm = Math.round(60000 / beat);
  v.time = quantize(timeDef, rig.delaySync ? beat * 0.75 : beat);
  if (rig.delaySync) rig.delayBeatMs = beat;
  else delete rig.delayBeatMs;
}

function createLine(ctx, lfo, merger, channel) {
  const input = ctx.createGain();
  const delay = ctx.createDelay(2);
  const depth = ctx.createGain();
  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.Q.value = -3.01;
  const color = ctx.createWaveShaper();
  const fb = ctx.createGain();
  const cross = ctx.createGain();
  depth.gain.value = fb.gain.value = cross.gain.value = 0;
  input.connect(delay);
  lfo.connect(depth);
  depth.connect(delay.delayTime);
  delay.connect(damp);
  damp.connect(color);
  color.connect(merger, 0, channel);
  color.connect(fb);
  fb.connect(delay);
  color.connect(cross);
  return { input, delay, depth, damp, color, fb, cross };
}

// Cap the feedback loop's small-signal gain at unity, including the colored modes.
const colors = [0.9, 1.7, 0.1].map((k) =>
  Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(k * (i / 512 - 1)) / k)
);

export const delay = {
  id: "delay",
  tag: "DELAY",
  color: "#06b6d4",
  modes: ["Tape 201", "Analog BBD", "Ping-Pong"],
  flags: ["Dotted 8th", "Ducking"],
  layout: [
    "time", "fb", { k: "wow", def: 30 }, "damp", { k: "stereo", def: 68 }, "mix"
  ],
  sections: [
    { label: "DELAY LINE", indices: [0, 1] },
    { label: "TAPE & DAMPING", indices: [2, 3, 4] },
    { label: "BLEND", indices: [5] }
  ],
  defaultOn: false,
  params: [
    { k: "time", min: 40, max: 1400, def: 430, unit: "ms", hero: true },
    { k: "fb", min: 0, max: 92, def: 38, unit: "%" },
    { k: "damp", min: 1500, max: 12000, def: 4800, unit: "Hz" },
    { k: "mix", min: 0, max: 100, def: 26, unit: "%", hero: true }
  ],
  copy: {
    en: {
      "short.delay": "Delay",
      "module.delay.title": "TAPE & DIGITAL ECHO",
      "module.delay.sub": "Tape saturation, flutter and a tap-tempo delay line",
      "param.delay.wow": "Wow/Flut",
      "param.delay.stereo": "Stereo",
      "delay.sync": "Dotted 1/8 · {bpm} BPM",
      "delay.tap": "Tap tempo",
      "param.delay.time": "Time",
      "param.delay.fb": "Feedback",
      "param.delay.damp": "Hi Damp",
      "param.delay.mix": "Mix"
    },
    tr: {
      "short.delay": "Yankı",
      "module.delay.title": "TEYP & DİJİTAL EKO",
      "module.delay.sub": "Bant doygunluğu, dalgalanma ve tempoya bağlı yankı",
      "param.delay.wow": "Wow/Flut",
      "param.delay.stereo": "Stereo",
      "delay.sync": "1/8 nokta · {bpm} BPM",
      "delay.tap": "Tempo vur",
      "param.delay.time": "Süre",
      "param.delay.fb": "Geri besleme",
      "param.delay.damp": "Üst kesit",
      "param.delay.mix": "Karışım"
    }
  },
  traits: {
    en: {
      slapback: ["Slapback", "Delay at 130 ms, low feedback"],
      dotted: ["Dotted delay", "Dotted 1/8 sync, {ms} ms @ {bpm} BPM"],
      shortDelay: ["Short delay", "Delay time at most 220 ms"],
      forceDelay: ["“no delay”", "Tape delay bypassed"],
      delayOn: ["Repeat period {ms} ms", "Delay {time} ms, mix {mix}%"],
      noDelay: ["Delay could not be measured", "Off; add it by ear if you hear repeats"]
    },
    tr: {
      slapback: ["Slapback", "Yankı 130 ms, düşük geri besleme"],
      dotted: ["Noktalı yankı", "1/8 nokta senkron, {ms} ms @ {bpm} BPM"],
      shortDelay: ["Kısa yankı", "Yankı süresi yaklaşık 220 ms oldu"],
      forceDelay: ["“yankı yok”", "Bant yankı devre dışı"],
      delayOn: ["Tekrar periyodu {ms} ms", "Yankı {time} ms, karışım %{mix}"],
      noDelay: ["Yankı ölçülemedi", "Kapalı; tekrar duyuyorsan kulakla ekle"]
    }
  },
  toggleSync({ s, rig, quantize, commitEdit }) {
    if (s.locks.params["delay.time"]) return;
    commitEdit(() => {
      const v = rig.values.delay;
      // Free time is the quarter note shown by the tap box. Loaded synced presets
      // have no cached beat, so recover it from the saved tempo.
      const beat = rig.delaySync
        ? rig.delayBeatMs ?? (rig.bpm > 0 ? 60000 / rig.bpm : v.time / 0.75)
        : v.time;
      rig.delaySync = !rig.delaySync;
      setBeat(rig, quantize(this.params[0], beat), this.params[0], quantize);
    });
  },
  tap({ s, rig, quantize, commitEdit }) {
    if (s.locks.params["delay.time"]) return;
    const now = performance.now();
    if (now - s.tapTimes.at(-1) < 80) return;
    s.tapTimes = s.tapTimes.filter((stamp) => now - stamp < 2500);
    s.tapTimes.push(now);
    if (s.tapTimes.length < 2) return;
    const avg = Math.min(this.params[0].max, (now - s.tapTimes[0]) / (s.tapTimes.length - 1));
    commitEdit(() => setBeat(rig, avg, this.params[0], quantize));
  },
  chainStat(rig) {
    return `${Math.round(rig.values.delay.time)} ms`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const send = ctx.createGain();
    send.channelCountMode = "explicit";
    send.channelCount = 1;
    const lfo = ctx.createOscillator();
    const merger = ctx.createChannelMerger(2);
    const left = createLine(ctx, lfo, merger, 0);
    const right = createLine(ctx, lfo, merger, 1);
    send.connect(left.input);
    send.connect(right.input);
    left.cross.connect(right.delay);
    right.cross.connect(left.delay);
    lfo.start();

    // Rectify the local input and smooth it to duck only the return, not the repeats.
    const rectifier = ctx.createWaveShaper();
    rectifier.curve = Float32Array.of(1, 0, 1);
    const envelope = ctx.createBiquadFilter();
    envelope.type = "lowpass";
    envelope.frequency.value = 6;
    envelope.Q.value = -6;
    const attenuation = ctx.createWaveShaper();
    attenuation.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = Math.max(0, i / 512 - 1);
      return -0.8 * x / (x + 0.08);
    });
    const amount = ctx.createGain();
    const duck = ctx.createGain();
    send.connect(rectifier);
    rectifier.connect(envelope);
    envelope.connect(attenuation);
    attenuation.connect(amount);
    amount.connect(duck.gain);
    const wet = ctx.createGain();
    const sum = ctx.createGain();
    send.gain.value = amount.gain.value = wet.gain.value = 0;
    merger.connect(duck);
    duck.connect(wet);
    dry.connect(sum);
    wet.connect(sum);
    return { inputs: [dry, send], output: sum, dry, send, lines: [left, right], lfo, amount, wet };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.delay;
    const mix = rig.enabled.delay ? Math.min(1, Math.max(0, v.mix / 100)) : 0;
    const mode = v.mode === 2 ? 2 : v.mode === 1 ? 1 : 0;
    const ping = mode === 2;
    const width = Math.min(1, Math.max(0, (v.stereo ?? 68) / 100));
    const depth = Math.min(1, Math.max(0, (v.wow ?? 30) / 100)) * [0.003, 0.0018, 0.001][mode];
    const time = Math.min(1.4, Math.max(0.04, v.time / 1000));
    const feedback = mix > 0 ? Math.min(0.92, Math.max(0, v.fb / 100)) * 0.9 : 0;
    // Seed the graph before the first transient; smooth subsequent edits only.
    const set = (param, target, seconds = 0.005) => {
      if (block.mode == null) param.value = target;
      else kit.glide(param, target, seconds);
    };
    set(block.dry.gain, 1 - mix);
    set(block.wet.gain, mix);
    set(block.send.gain, mix > 0 ? 1 : 0);
    set(block.amount.gain, v.ducking ? 1 : 0, 0.03);
    set(block.lfo.frequency, [0.65, 1.3, 0.4][mode], 0.03);
    block.lines.forEach((line, i) => {
      // With full width only the left line is seeded; each repeat changes sides.
      set(line.input.gain, ping && i ? 1 - width : 1);
      set(line.fb.gain, ping ? 0 : feedback);
      set(line.cross.gain, ping ? feedback : 0);
      set(line.depth.gain, depth * (i ? 1 - 2 * width : 1), 0.03);
      set(line.damp.frequency, v.damp * (mode === 1 ? 0.55 : 1), 0.03);
      if (mode !== block.mode) line.color.curve = colors[mode];
      set(line.delay.delayTime, time + (!ping && i ? width * 0.012 : 0), 0.05);
    });
    block.mode = mode;
  },
  fromText(rig, text, api) {
    if (/\bslapback\b/.test(text)) {
      rig.enabled.delay = true;
      rig.delaySync = false;
      api.set(rig, "delay", "time", 130);
      api.set(rig, "delay", "fb", 16);
      api.set(rig, "delay", "mix", 24);
      api.say("slapback");
    }
    if (/\bnoktali\b|\bdotted\b|\b1 8\b/.test(text)) {
      rig.enabled.delay = true;
      rig.delaySync = true;
      const dotted = Math.round((60000 / rig.bpm) * 0.75);
      api.set(rig, "delay", "time", dotted);
      api.say("dotted", { ms: dotted, bpm: rig.bpm });
    }
    if (/\bkisa delay\b|\bkisa yanki\b|\bshort delay\b/.test(text)) {
      rig.enabled.delay = true;
      api.set(rig, "delay", "time", Math.min(rig.values.delay.time, 220));
      api.set(rig, "delay", "fb", Math.min(rig.values.delay.fb, 30));
      api.say("shortDelay");
    }
  },
  applyNegation(rig, force, api) {
    if (force.delay === false) {
      rig.enabled.delay = false;
      rig.delaySync = false;
      api.say("forceDelay");
    }
  },
  // Repeats are often hidden under the next notes, so finding none is no proof
  // of a dry recording. It stays off then: a wrong echo is worse than a missing
  // one.
  fromMeasurement(rig, { features }, api) {
    const found = features.delayLagMs && features.delayStrength > 0.32;
    if (!found) {
      rig.enabled.delay = false;
      api.say("noDelay");
      return;
    }
    rig.enabled.delay = true;
    rig.delaySync = false;
    api.set(rig, "delay", "time", features.delayLagMs);
    // Chain.h mixes dry*(1-wet) + echo*wet: first repeat ratio r -> wet = r/(1+r).
    const ratio = Math.min(0.85, Math.max(0.1, features.delayRepeatRatio));
    api.set(rig, "delay", "mix", 100 * ratio / (1 + ratio));
    // A second repeat was not always audible; then the preset's feedback stays.
    if (features.delayFeedback > 0) api.set(rig, "delay", "fb", Math.min(70, Math.max(10, features.delayFeedback * 100)));
    api.say("delayOn", { ms: Math.round(features.delayLagMs) });
  }
};
