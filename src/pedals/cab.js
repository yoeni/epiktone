function makeCabImpulse(ctx, ir) {
  // WAVs are decoded in this context. Bound the copy to one second and
  // normalize both channels together without modifying the user's buffer.
  const source = ir.buffer;
  const length = source ? Math.min(source.length, ctx.sampleRate)
    : Math.floor(ctx.sampleRate * (ir.decay ?? 0.05));
  const channels = source ? Math.min(2, source.numberOfChannels) : 2;
  const buf = ctx.createBuffer(channels, length, ctx.sampleRate);
  let maxEnergy = 0;
  for (let ch = 0; ch < channels; ch++) {
    const data = buf.getChannelData(ch);
    if (source) {
      data.set(source.getChannelData(ch).subarray(0, length));
    } else {
      // Repeatable profile: direct sound plus a short, coloured diffuse tail.
      let seed = 41 + ch;
      let lp = 0;
      const air = 0.1 + (ir.air ?? 0.5) * 0.72;
      const body = ir.body ?? 0.4;
      data[0] = 1;
      for (let i = 1; i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        lp += (seed / 2147483648 - 1 - lp) * air;
        data[i] = lp * Math.exp(-5 * i / length) * (2 + body * 4) / Math.sqrt(length);
      }
    }
    let energy = 0;
    for (let i = 0; i < length; i++) energy += data[i] * data[i];
    maxEnergy = Math.max(maxEnergy, energy);
  }
  const scale = 0.85 / Math.sqrt(Math.max(1e-6, maxEnergy));
  for (let ch = 0; ch < channels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] *= scale;
  }
  return buf;
}

function createMic(ctx, source, bus) {
  const axis = ctx.createBiquadFilter();
  axis.type = "highshelf";
  axis.frequency.value = 2200;
  const proximity = ctx.createBiquadFilter();
  proximity.type = "lowshelf";
  proximity.frequency.value = 260;
  const delay = ctx.createDelay(0.001);
  const gain = ctx.createGain();
  gain.gain.value = 0;
  source.connect(axis);
  axis.connect(proximity);
  proximity.connect(delay);
  delay.connect(gain);
  gain.connect(bus);
  return { axis, proximity, delay, gain };
}

function setMic(mic, glide, ribbon, axis, dist, weight) {
  glide(mic.axis.gain, (ribbon ? -2 : 3) - axis * 9);
  glide(mic.proximity.gain, (ribbon ? 4 : 1) - dist * 6);
  glide(mic.delay.delayTime, (0.01 + 0.09 * dist) / 343);
  glide(mic.gain.gain, weight * (1 - 0.24 * dist));
}

export const cab = {
  id: "cab",
  tag: "CAB",
  color: "#d97706",
  modes: ["Dual 57+121", "Solo DYN 57", "Solo RIB 121"],
  flags: ["Room Air", "Hi-Res IR"],
  layout: [
    "lowcut", "highcut",
    { k: "level", min: -18, max: 6, def: 0, unit: "dB", digits: 1, step: 0.1 }
  ],
  defaultOn: true,
  params: [
    { k: "mix", min: 0, max: 100, def: 100, unit: "%" },
    { k: "lowcut", min: 20, max: 250, def: 80, unit: "Hz" },
    { k: "highcut", min: 3500, max: 16000, def: 9400, unit: "Hz", displayUnit: "kHz" },
    { k: "room", min: 0, max: 100, def: 18, unit: "%" },
    { k: "micAAxis", min: 0, max: 1, def: 0.22, step: 0.01, unit: "", hiddenKnob: true },
    { k: "micADist", min: 0, max: 1, def: 0.18, step: 0.01, unit: "", hiddenKnob: true },
    { k: "micBAxis", min: 0, max: 1, def: 0.64, step: 0.01, unit: "", hiddenKnob: true },
    { k: "micBDist", min: 0, max: 1, def: 0.36, step: 0.01, unit: "", hiddenKnob: true },
    { k: "micBlend", min: 0, max: 100, def: 35, unit: "%", hiddenKnob: true }
  ],
  copy: {
    en: {
      "short.cab": "Cab",
      "module.cab.title": "DUAL-MIC CABINET STAGE",
      "module.cab.sub": "Mic placement on a 12\" cone, two-mic blend and studio filters",
      "param.cab.level": "Cab Level",
      "flag.phase": "Ø Phase",
      "param.cab.mix": "IR Mix",
      "param.cab.lowcut": "Low Cut",
      "param.cab.highcut": "High Cut",
      "param.cab.room": "Room Air",
      "param.cab.micBlend": "Mic A/B Blend"
    },
    tr: {
      "short.cab": "Kabin",
      "module.cab.title": "ÇİFT MİKROFON KABİN SAHNESİ",
      "module.cab.sub": "12\" hoparlör önünde iki mikrofonun yeri, karışımı ve filtreler",
      "param.cab.level": "Kabin ses",
      "flag.phase": "Ø Faz",
      "param.cab.mix": "IR karışım",
      "param.cab.lowcut": "Alt kesit",
      "param.cab.highcut": "Üst kesit",
      "param.cab.room": "Oda",
      "param.cab.micBlend": "Mik A/B Karışım"
    }
  },
  traits: {
    en: {
      cabKept: ["Cabinet is not measured", "{cab}, from the {model} character"],
      cabLocked: ["Cabinet is locked", "{cab}"]
    },
    tr: {
      cabKept: ["Kabin ölçülmez", "{cab}, {model} karakterinden"],
      cabLocked: ["Kabin kilitli", "{cab}"]
    }
  },
  chainStat(rig) {
    const blend = Math.round((rig.values.cab && rig.values.cab.micBlend != null) ? rig.values.cab.micBlend : 35);
    return `57/${blend}%`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const send = ctx.createGain();
    send.gain.value = 0;
    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    const lpf = ctx.createBiquadFilter();
    lpf.type = "lowpass";
    hpf.Q.value = lpf.Q.value = -3;
    const conv = ctx.createConvolver();
    conv.normalize = false;
    const bus = ctx.createGain();
    const micA = createMic(ctx, conv, bus);
    const micB = createMic(ctx, conv, bus);
    const reflection = ctx.createDelay(0.04);
    reflection.delayTime.value = 0.017;
    const room = ctx.createGain();
    room.gain.value = 0;
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = new Float32Array([-0.94, -0.5, 0, 0.5, 0.94]);
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const sum = ctx.createGain();
    send.connect(hpf);
    hpf.connect(lpf);
    lpf.connect(conv);
    bus.connect(ceiling);
    bus.connect(reflection);
    reflection.connect(room);
    room.connect(reflection);
    room.connect(ceiling);
    ceiling.connect(wet);
    dry.connect(sum);
    wet.connect(sum);
    return { inputs: [dry, send], output: sum, hpf, lpf, dry, send, conv, micA, micB, room, wet };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.cab;
    const enabled = rig.enabled.cab;
    const mix = enabled ? (v.mix ?? 100) / 100 : 0;
    const level = enabled ? kit.dbToGain(Math.max(-18, Math.min(6, v.level ?? 0))) : 1;
    kit.glide(block.dry.gain, level * (1 - mix), 0.008);
    kit.glide(block.wet.gain, level * mix * (rig.phaseInvert ? -1 : 1), 0.008);
    kit.glide(block.send.gain, mix ? 1 : 0, 0.008);
    kit.glide(block.room.gain, mix ? Math.min(0.38, Math.max(0, (v.room ?? 18) * 0.0038)) : 0);
    if (!mix) return;
    const blend = v.mode === 1 ? 0 : v.mode === 2 ? 1 : (v.micBlend ?? 35) / 100;
    setMic(block.micA, kit.glide, false, v.micAAxis ?? 0.22, v.micADist ?? 0.18, 1 - blend);
    setMic(block.micB, kit.glide, true, v.micBAxis ?? 0.64, v.micBDist ?? 0.36, blend);
    kit.glide(block.hpf.frequency, v.lowcut ?? 80);
    kit.glide(block.lpf.frequency, v.highcut ?? 9400);
    const ir = kit.resolveIr(rig.irId) || kit.fallbackIr;
    if (block.irId !== ir.id || block.source !== ir.buffer || !block.conv.buffer) {
      block.conv.buffer = makeCabImpulse(kit.ctx, ir);
      block.irId = ir.id;
      block.source = ir.buffer;
    }
  },
  fromText(rig, text, api) {
    if (/\bkoyu\b|\bkaranlik\b|\bdark\b|\bboguk\b|\blofi\b|\blo fi\b/.test(text)) {
      api.set(rig, "cab", "highcut", rig.values.cab.highcut - 1800);
      api.set(rig, "cab", "micBlend", 68);
      if (rig.values.cab.highcut < 7000) rig.irId = "ir_dark_cab";
    }
  },
  // The spectrum alone cannot separate a cabinet from the guitar and the tone
  // knobs, so the cabinet stays with the preset.
  fromMeasurement(_rig, _ctx, api) {
    api.say("cabKept");
  }
};
