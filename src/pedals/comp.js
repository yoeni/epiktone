export const comp = {
  id: "comp",
  tag: "COMP",
  color: "#38bdf8",
  modes: ["FET 76", "Opto LA", "VCA Bus"],
  flags: ["SC HPF", "Air"],
  layout: [
    "thresh", "ratio", "attack",
    { k: "release", min: 30, max: 380, def: 205, unit: "ms" },
    "makeup", "blend"
  ],
  sections: [
    { label: "COMPRESSION", indices: [0, 1] },
    { label: "TIME CONSTANTS", indices: [2, 3] },
    { label: "OUTPUT STAGE", indices: [4, 5] }
  ],
  defaultOn: false,
  params: [
    { k: "thresh", min: -40, max: 0, def: -18, unit: "dB", hero: true },
    { k: "ratio", min: 1, max: 12, def: 3.5, unit: ":1" },
    { k: "attack", min: 1, max: 60, def: 14, unit: "ms", digits: 1 },
    { k: "blend", min: 0, max: 100, def: 70, unit: "%", hero: true },
    { k: "makeup", min: -6, max: 18, def: 3.5, unit: "dB", digits: 1 }
  ],
  copy: {
    en: {
      "short.comp": "Comp",
      "module.comp.title": "STUDIO COMPRESSOR",
      "module.comp.sub": "FET transient control with a parallel dry blend",
      "param.comp.thresh": "Threshold",
      "param.comp.ratio": "Ratio",
      "param.comp.attack": "Attack",
      "param.comp.release": "Release",
      "param.comp.blend": "Mix",
      "param.comp.makeup": "Makeup"
    },
    tr: {
      "short.comp": "Komp",
      "module.comp.title": "STÜDYO KOMPRESÖR",
      "module.comp.sub": "FET tarzı hızlı atak ve kuru sinyal karışımı",
      "param.comp.release": "Bırakış",
      "param.comp.thresh": "Eşik",
      "param.comp.ratio": "Oran",
      "param.comp.attack": "Atak",
      "param.comp.blend": "Karışım",
      "param.comp.makeup": "Seviye"
    }
  },
  traits: {
    en: {
      forceComp: ["“no compression”", "Compressor bypassed"],
      compressor: ["Compressor", "Compressor turned on"]
    },
    tr: {
      forceComp: ["“kompresör yok”", "Kompresör devre dışı"],
      compressor: ["Kompresör", "Kompresör açıldı"]
    }
  },
  chainStat(rig) {
    return `${Number(rig.values.comp.ratio).toFixed(1)}:1`;
  },
  createAudio(ctx) {
    const bypass = ctx.createGain();
    const align = ctx.createDelay(0.02);
    // Match the compressor's fixed 6 ms lookahead only in the parallel blend.
    align.delayTime.value = 0.006;
    const dry = ctx.createGain();
    dry.gain.value = 0;
    const pre = ctx.createBiquadFilter();
    const post = ctx.createBiquadFilter();
    // Web Audio has no external detector input. Inverse shelves de-weight bass
    // at the detector, then restore it to the compressed audio.
    pre.type = post.type = "lowshelf";
    pre.frequency.value = post.frequency.value = 130;
    const node = ctx.createDynamicsCompressor();
    const air = ctx.createBiquadFilter();
    air.type = "highshelf";
    air.frequency.value = 5500;
    const makeup = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const sum = ctx.createGain();
    bypass.connect(sum);
    align.connect(dry);
    dry.connect(sum);
    pre.connect(node);
    node.connect(post);
    post.connect(air);
    air.connect(makeup);
    makeup.connect(wet);
    wet.connect(sum);
    return { inputs: [bypass, align, pre], output: sum, bypass, dry, pre, comp: node, post, air, makeup, wet };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.comp;
    const mix = rig.enabled.comp ? Math.min(100, Math.max(0, v.blend)) / 100 : 0;
    kit.glide(block.bypass.gain, mix > 0 ? 0 : 1, 0.005);
    kit.glide(block.dry.gain, mix > 0 ? 1 - mix : 0, 0.005);
    kit.glide(block.wet.gain, mix, 0.005);
    kit.glide(block.comp.ratio, rig.enabled.comp ? Math.max(1, Math.min(12, v.ratio)) : 1);
    if (!rig.enabled.comp) return;

    const opto = v.mode === 1;
    const vca = v.mode === 2;
    const attack = v.attack * (opto ? 1.6 : vca ? 1 : 0.45);
    const release = (v.release ?? 205) * (opto ? 1.6 : vca ? 0.8 : 1);
    kit.glide(block.comp.attack, Math.min(1, Math.max(0.0001, attack / 1000)));
    kit.glide(block.comp.release, Math.min(1, Math.max(0.01, release / 1000)));
    kit.glide(block.comp.knee, opto ? 24 : vca ? 9 : 3);
    kit.glide(block.comp.threshold, v.thresh);
    kit.glide(block.pre.gain, v.scHpf ? -12 : 0);
    kit.glide(block.post.gain, v.scHpf ? 12 : 0);
    kit.glide(block.air.gain, v.air ? 3 : 0);
    kit.glide(block.makeup.gain, kit.dbToGain(Math.max(-6, Math.min(18, v.makeup))));
  },
  fromText(rig, text, api) {
    if (text.includes("kompresor") || text.includes("compress")) {
      rig.enabled.comp = true;
      api.set(rig, "comp", "blend", Math.max(rig.values.comp.blend, 65));
      api.say("compressor");
    }
  },
  applyNegation(rig, force, api) {
    if (force.comp === false) {
      rig.enabled.comp = false;
      api.say("forceComp");
    }
  }
};
