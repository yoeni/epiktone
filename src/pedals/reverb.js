// A short stereo diffuser provides density; feedback lines provide the decay.
// The impulse is built once, independent of the selected RT60.
function makeDiffuser(ctx) {
  const length = Math.round(ctx.sampleRate * 0.095);
  const buf = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let seed = 97 + ch;
    const scale = 3.4 / Math.sqrt(length);
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * scale * (1 - i / length);
    }
  }
  return buf;
}

function createLine(ctx, source, bus, seconds) {
  const delay = ctx.createDelay(0.1);
  const time = Math.round(ctx.sampleRate * seconds) / ctx.sampleRate;
  delay.delayTime.value = time;
  const loss = ctx.createBiquadFilter();
  loss.type = "highshelf";
  loss.frequency.value = 3200;
  const feedback = ctx.createGain();
  feedback.gain.value = 0;
  const input = ctx.createGain();
  input.gain.value = 0;
  source.connect(input);
  input.connect(delay);
  delay.connect(loss);
  loss.connect(feedback);
  feedback.connect(delay);
  delay.connect(bus);
  return { time, input, feedback, loss };
}

// A delay decreasing by one sample per sample reads at double speed.
// Overlap two Hann windows so the ramp resets at zero contribution.
function createOctave(ctx, source, bus) {
  const length = 2 * Math.round(ctx.sampleRate * 0.025);
  const control = ctx.createBuffer(2, length, ctx.sampleRate);
  const ramp = control.getChannelData(0);
  const window = control.getChannelData(1);
  for (let i = 0; i < length; i++) {
    ramp[i] = (length - i) / ctx.sampleRate;
    window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / length);
  }
  const shimmer = ctx.createGain();
  shimmer.gain.value = 0;
  shimmer.connect(bus);
  const start = ctx.currentTime + 0.01;
  for (let phase = 0; phase < 2; phase++) {
    const lfo = ctx.createBufferSource();
    lfo.buffer = control;
    lfo.loop = true;
    const split = ctx.createChannelSplitter(2);
    const delay = ctx.createDelay(0.06);
    const fade = ctx.createGain();
    fade.gain.value = 0;
    lfo.connect(split);
    split.connect(delay.delayTime, 0);
    split.connect(fade.gain, 1);
    source.connect(delay);
    delay.connect(fade);
    fade.connect(shimmer);
    lfo.start(start, phase * length / (2 * ctx.sampleRate));
  }
  return shimmer;
}

const TAIL_OFFSET_DB = 2.4;

// What the recording says about reverb: "wet", "dry", or "none" when too few
// notes stop to hear what is left after them.
export function reverbEvidence({ reverbEvents, reverbTailDb }) {
  if (!(reverbEvents >= 3) || !Number.isFinite(reverbTailDb)) return "none";
  return reverbTailDb > -40 ? "wet" : "dry";
}

export const reverb = {
  id: "reverb",
  tag: "REVERB",
  color: "#6366f1",
  modes: ["Plate 140", "Concert Hall", "Shimmer"],
  flags: ["Pre-HPF", "Freeze"],
  layout: [
    "decay", "predelay", "damp",
    { k: "lowcut", min: 60, max: 360, def: 168, unit: "Hz" },
    { k: "mod", def: 32 }, "mix"
  ],
  sections: [
    { label: "TANK DECAY", indices: [0] },
    { label: "ACOUSTIC CONTOUR", indices: [1, 2, 3, 4] },
    { label: "BLEND", indices: [5] }
  ],
  defaultOn: false,
  params: [
    { k: "decay", min: 0.3, max: 10, def: 3.8, unit: "s", hero: true },
    { k: "predelay", min: 0, max: 120, def: 24, unit: "ms" },
    { k: "damp", min: 0, max: 100, def: 42, unit: "%" },
    { k: "mix", min: 0, max: 100, def: 32, unit: "%", hero: true }
  ],
  copy: {
    en: {
      "short.reverb": "Reverb",
      "module.reverb.title": "STUDIO PLATE & HALL",
      "module.reverb.sub": "Plate dispersion with a natural decay tail",
      "param.reverb.lowcut": "Low Cut",
      "param.reverb.mod": "Mod",
      "param.reverb.decay": "Decay",
      "param.reverb.predelay": "Pre-Delay",
      "param.reverb.damp": "Damping",
      "param.reverb.mix": "Mix"
    },
    tr: {
      "short.reverb": "Oda",
      "module.reverb.title": "STÜDYO PLAKA & SALON",
      "module.reverb.sub": "Plaka reverb ve doğal salon sönümü",
      "param.reverb.lowcut": "Alt kesit",
      "param.reverb.mod": "Mod",
      "param.reverb.decay": "Sönüm",
      "param.reverb.predelay": "Ön gecikme",
      "param.reverb.damp": "Sönümleme",
      "param.reverb.mix": "Karışım"
    }
  },
  traits: {
    en: {
      shortRoom: ["Short room", "Reverb is on, with less mix and a shorter decay"],
      longHall: ["Long hall", "Reverb mix and decay raised"],
      forceReverb: ["“no reverb”", "Reverb bypassed"],
      roomOn: ["Tail {tail} dB after notes stop", "Reverb {decay} s, mix {mix}%"],
      roomOff: ["No tail after notes stop", "Reverb bypassed"],
      roomUnknown: ["Reverb could not be measured: too few notes stop", "Off; add it by ear if you hear a room"]
    },
    tr: {
      shortRoom: ["Kısa oda", "Oda açık, karışım az, sönüm kısa"],
      longHall: ["Uzun salon", "Oda karışımı arttı, sönüm uzadı"],
      forceReverb: ["“oda yok”", "Oda devre dışı"],
      roomOn: ["Nota kesilince {tail} dB kuyruk", "Oda {decay} s, karışım %{mix}"],
      roomOff: ["Nota kesilince kuyruk yok", "Oda devre dışı"],
      roomUnknown: ["Oda ölçülemedi: yeterince kesilen nota yok", "Kapalı; oda duyuyorsan kulakla ekle"]
    }
  },
  chainStat(rig) {
    return `${Number(rig.values.reverb.decay).toFixed(1)} s`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const send = ctx.createGain();
    send.gain.value = 0;
    const preHpf = ctx.createBiquadFilter();
    preHpf.type = "highpass";
    preHpf.frequency.value = 0;
    preHpf.Q.value = -3;
    const predelay = ctx.createDelay(0.2);
    predelay.delayTime.value = 0.024;
    const diffuser = ctx.createConvolver();
    diffuser.normalize = false;
    diffuser.buffer = makeDiffuser(ctx);
    const early = ctx.createGain();
    early.gain.value = 0;
    const tank = ctx.createGain();
    const lines = [0.0311, 0.0437, 0.0593, 0.0739].map(time => createLine(ctx, diffuser, tank, time));
    const modDelay = ctx.createDelay(0.01);
    modDelay.delayTime.value = 0.003;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.5;
    const mod = ctx.createGain();
    mod.gain.value = 0;
    lfo.connect(mod);
    mod.connect(modDelay.delayTime);
    lfo.start();
    const lowcut = ctx.createBiquadFilter();
    lowcut.type = "highpass";
    lowcut.Q.value = -3;
    const damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.Q.value = -3;
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = new Float32Array([-0.94, -0.5, 0, 0.5, 0.94]);
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const sum = ctx.createGain();
    send.connect(preHpf);
    preHpf.connect(predelay);
    predelay.connect(diffuser);
    diffuser.connect(early);
    early.connect(tank);
    tank.connect(modDelay);
    modDelay.connect(lowcut);
    lowcut.connect(damp);
    damp.connect(ceiling);
    ceiling.connect(wet);
    dry.connect(sum);
    wet.connect(sum);
    return {
      inputs: [dry, send], output: sum, dry, send, preHpf, predelay, early, lines,
      modDelay, lfo, mod, lowcut, damp, wet
    };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.reverb;
    const enabled = rig.enabled.reverb;
    const mix = enabled ? (v.mix ?? 32) / 100 : 0;
    const hall = v.mode === 1;
    const shimmer = v.mode === 2;
    const freeze = enabled && v.freeze;
    const feed = enabled && !freeze;
    const decay = Math.max(0.3, Math.min(10, v.decay ?? 3.8));
    const damp = (v.damp ?? 42) / 100;
    kit.glide(block.dry.gain, 1 - mix, 0.008);
    kit.glide(block.wet.gain, mix, 0.008);
    kit.glide(block.send.gain, feed ? 1 : 0, 0.008);
    kit.glide(block.early.gain, feed ? (hall ? 0.15 : 0.42) : 0, 0.008);
    for (const line of block.lines) {
      // -60 dB at decay seconds. Freeze closes the input and holds existing
      // samples with a small safety loss, without recirculating modulation.
      const feedback = Math.pow(0.001, line.time / decay);
      const input = Math.sqrt(1 - feedback * feedback) * (hall ? 0.41 : 0.34);
      kit.glide(line.input.gain, feed ? input : 0, 0.008);
      kit.glide(line.feedback.gain, enabled ? (freeze ? 0.9998 : feedback) : 0, 0.008);
      kit.glide(line.loss.gain, freeze ? 0 : -damp * (hall ? 6 : 3));
    }
    if (!enabled) return;
    kit.glide(block.preHpf.frequency, v.preHpf ? 280 : 0);
    kit.glide(block.lowcut.frequency, v.lowcut ?? 168);
    kit.glide(block.predelay.delayTime, (v.predelay ?? 24) / 1000);
    kit.glide(block.damp.frequency, (11500 - damp * 9200) * (hall ? 0.72 : 1));
    kit.glide(block.lfo.frequency, hall ? 0.31 : shimmer ? 0.83 : 0.57);
    kit.glide(block.mod.gain, (v.mod ?? 32) * 0.000024);
    if (shimmer && !block.octave) block.octave = createOctave(kit.ctx, block.modDelay, block.lowcut);
    if (block.octave) kit.glide(block.octave.gain, shimmer ? 0.55 : 0);
  },
  fromText(rig, text, api) {
    if (/\baz reverb\b|\bkisa oda\b|\bkucuk oda\b|\baz oda\b|\bsmall room\b|\bshort room\b|\blittle room\b|\blittle reverb\b|\bless reverb\b/.test(text)) {
      rig.enabled.reverb = true;
      api.set(rig, "reverb", "mix", Math.min(rig.values.reverb.mix, 16));
      api.set(rig, "reverb", "decay", Math.min(rig.values.reverb.decay, 1.6));
      api.say("shortRoom");
    } else if (/\bcok reverb\b|\bbuyuk reverb\b|\buzun hall\b|\buzun reverb\b|\bdev reverb\b|\bbuyuk salon\b|\buzun salon\b|\bbuyuk oda\b|\bhall\b|\blong hall\b|\bbig reverb\b|\bhuge reverb\b|\blong reverb\b|\bcathedral\b/.test(text)) {
      rig.enabled.reverb = true;
      api.set(rig, "reverb", "mix", rig.values.reverb.mix + 22);
      api.set(rig, "reverb", "decay", rig.values.reverb.decay + 2.2);
      api.say("longHall");
    }
  },
  applyNegation(rig, force, api) {
    if (force.reverb === false) {
      rig.enabled.reverb = false;
      api.say("forceReverb");
    }
  },
  fromMeasurement(rig, { features }, api) {
    const evidence = reverbEvidence(features);
    rig.enabled.reverb = evidence === "wet";
    if (evidence !== "wet") {
      api.say(evidence === "dry" ? "roomOff" : "roomUnknown");
      return;
    }
    const decay = Number.isFinite(features.reverbDecaySec)
      ? Math.min(8, Math.max(0.6, features.reverbDecaySec * 1.1)) : rig.values.reverb.decay;
    api.set(rig, "reverb", "decay", decay);
    // The tail is read about 0.2 s after a note stops. Undo that much decay
    // to get wet / (1 - wet); the constant was fitted on benchmark tuning rigs.
    const ratio = 10 ** ((features.reverbTailDb + 12 / decay + TAIL_OFFSET_DB) / 20);
    api.set(rig, "reverb", "mix", Math.min(60, 100 * ratio / (1 + ratio)));
    api.say("roomOn", { tail: Math.round(features.reverbTailDb) });
  }
};
