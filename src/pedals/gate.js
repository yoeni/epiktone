export const gate = {
  id: "gate",
  tag: "GATE",
  color: "#10b981",
  modes: ["Natural", "Fast", "Surgical"],
  flags: ["Hiss Cut", "Lookahead"],
  layout: [
    "thresh", "attack", "hold", "release",
    { k: "hysteresis", max: 12, def: 4.3, unit: "dB" },
    { k: "range", def: 86, hero: true }
  ],
  sections: [
    { label: "DETECTOR", indices: [0] },
    { label: "ENVELOPE TIMING", indices: [1, 2, 3, 4] },
    { label: "ATTENUATION", indices: [5] }
  ],
  defaultOn: true,
  params: [
    { k: "thresh", min: -80, max: -15, def: -54, unit: "dB", hero: true },
    { k: "attack", min: 0.5, max: 30, def: 1.5, unit: "ms", digits: 1 },
    { k: "hold", min: 5, max: 150, def: 25, unit: "ms" },
    { k: "release", min: 15, max: 350, def: 85, unit: "ms" }
  ],
  copy: {
    en: {
      "short.gate": "Gate",
      "module.gate.title": "NOISE GATE",
      "module.gate.sub": "Fast VCA threshold and hysteresis for a clean noise floor",
      "param.gate.hysteresis": "Hysteresis",
      "param.gate.range": "Range",
      "param.gate.thresh": "Threshold",
      "param.gate.attack": "Attack",
      "param.gate.release": "Release",
      "param.gate.hold": "Hold"
    },
    tr: {
      "short.gate": "Kapı",
      "module.gate.title": "GÜRÜLTÜ KAPISI",
      "module.gate.sub": "Çalmadığında dip gürültüsünü kısar",
      "param.gate.hysteresis": "Histerezis",
      "param.gate.range": "Aralık",
      "param.gate.thresh": "Eşik",
      "param.gate.attack": "Atak",
      "param.gate.release": "Bırakış",
      "param.gate.hold": "Tutma"
    }
  },
  traits: {
    en: {
      forceGate: ["“no gate”", "Noise gate bypassed"],
      gateHard: ["Hard gate", "Gate threshold −40 dB, release shortened"],
      gateSoft: ["Soft gate", "Gate threshold −68 dB"],
      noise: ["Gate threshold is not measured", "{gate} dB, from the {model} character"]
    },
    tr: {
      forceGate: ["“kapı yok”", "Kapı devre dışı"],
      gateHard: ["Sert kapı", "Kapı eşiği −40 dB, bırakış kısaldı"],
      gateSoft: ["Hafif kapı", "Kapı eşiği −68 dB"],
      noise: ["Kapı eşiği ölçülmez", "{gate} dB, {model} karakterinden"]
    }
  },
  chainStat(rig) {
    return `${Math.round(rig.values.gate.thresh)} dB`;
  },
  createAudio(ctx) {
    const hiss = ctx.createBiquadFilter();
    hiss.type = "highshelf";
    hiss.frequency.value = 4800;
    const node = ctx.createGain();
    hiss.connect(node);
    // Measure here, before attenuation, even when the gate is moved after another pedal.
    // Separate taps prevent phase-opposed stereo signals from cancelling in the detector.
    const split = ctx.createChannelSplitter(2);
    hiss.connect(split);
    const detectors = [0, 1].map((channel) => {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2 ** Math.ceil(Math.log2(ctx.sampleRate * 0.02));
      split.connect(analyser, channel);
      return analyser;
    });
    const samples = new Float32Array(detectors[0].fftSize);
    return { input: hiss, output: node, hiss, gate: node, detectors, samples, open: true, holdUntil: 0 };
  },
  updateAudio(block, rig, kit) {
    kit.glide(block.hiss.gain, rig.enabled.gate && rig.values.gate.hissCut ? -7 : 0, 0.005);
    if (!rig.enabled.gate) {
      block.open = true;
      block.holdUntil = 0;
      kit.glide(block.gate.gain, 1, 0.005);
    }
  },
  tick(block, rig, playing, _inPeak, kit) {
    if (!playing || !rig?.enabled.gate) {
      if (!block.open) kit.glide(block.gate.gain, 1, 0.005);
      block.open = true;
      block.holdUntil = 0;
      return;
    }

    let peak = 0;
    for (const detector of block.detectors) {
      detector.getFloatTimeDomainData(block.samples);
      for (let i = 0; i < block.samples.length; i++) peak = Math.max(peak, Math.abs(block.samples[i]));
    }
    const v = rig.values.gate;
    const now = performance.now();
    const hysteresis = Math.max(0, Math.min(12, v.hysteresis ?? 4.3));
    const threshold = v.thresh - (block.open && block.holdUntil > 0 ? hysteresis : 0);
    if (20 * Math.log10(peak + 1e-9) >= threshold) {
      block.open = true;
      block.holdUntil = now + v.hold;
    } else if (now >= block.holdUntil) block.open = false;

    const speed = v.mode === 2 ? 0.25 : v.mode === 1 ? 0.5 : 1;
    const ms = block.open ? v.attack : v.release;
    const floor = 1 - Math.min(100, Math.max(0, v.range ?? 86)) / 100;
    kit.glide(block.gate.gain, block.open ? 1 : floor, Math.max(0.0001, ms * speed / 2500));
  },
  fromText(rig, text, api) {
    if (/\bkapi sert\b|\bgate sert\b|\bser t kapi\b|\bagresif kapi\b|\bhard gate\b|\btight gate\b|\baggressive gate\b/.test(text)) {
      rig.enabled.gate = true;
      api.set(rig, "gate", "thresh", -40);
      api.set(rig, "gate", "release", 45);
      api.say("gateHard");
    } else if (/\bkapi hafif\b|\bgevsek kapi\b|\bsoft gate\b|\bloose gate\b/.test(text)) {
      rig.enabled.gate = true;
      api.set(rig, "gate", "thresh", -68);
      api.say("gateSoft");
    }
  },
  applyNegation(rig, force, api) {
    if (force.gate === false) {
      rig.enabled.gate = false;
      api.say("forceGate");
    }
  },
  // The gate works on the player's own DI, so the reference says nothing about
  // the right threshold.
  fromMeasurement(_rig, _ctx, api) {
    api.say("noise");
  }
};
