// Relative delay, rate, signed excursion and contribution of each tap.
const voicings = [
  [[1, 1, 1, 0.58], [1.12, 1, -0.78, 0.42], [1, 1, 0, 0]],
  [[1.6, 0.72, 0.46, 0.5], [2.1, 0.72, -0.46, 0.5], [1, 1, 0, 0]],
  [[1.2, 0.83, 0.85, 0.34], [1.9, 1.17, -0.8, 0.34], [1.55, 1, 0.65, 0.32]]
];

function createVoice(ctx, source, wet) {
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = 0.006;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.8;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  lfo.connect(depth);
  depth.connect(delay.delayTime);
  lfo.start();
  const pan = ctx.createStereoPanner();
  const level = ctx.createGain();
  level.gain.value = 0;
  source.connect(delay);
  delay.connect(pan);
  pan.connect(level);
  level.connect(wet);
  return { delay, lfo, depth, pan, level };
}

export const chorus = {
  id: "chorus",
  tag: "CHORUS",
  color: "#a855f7",
  modes: ["CE-Vintage", "Dimensional", "Tri-Stereo"],
  flags: ["Warm", "Wide"],
  layout: [
    "rate", "depth",
    { k: "tone", def: 62 },
    { k: "predelay", min: 2, max: 17, def: 5.9, unit: "ms" },
    "width", "mix"
  ],
  sections: [
    { label: "LFO ENGINE", indices: [0, 1] },
    { label: "BBD CHARACTER", indices: [2, 3, 4] },
    { label: "OUTPUT", indices: [5] }
  ],
  defaultOn: false,
  params: [
    { k: "rate", min: 0.1, max: 5, def: 0.8, unit: "Hz", hero: true, digits: 2 },
    { k: "depth", min: 0, max: 100, def: 46, unit: "%", hero: true },
    { k: "width", min: 0, max: 100, def: 85, unit: "%" },
    { k: "mix", min: 0, max: 100, def: 38, unit: "%" }
  ],
  copy: {
    en: {
      "short.chorus": "Chorus",
      "module.chorus.title": "ANALOG BBD CHORUS",
      "module.chorus.sub": "Bucket-brigade stereo modulation with a wide spread",
      "param.chorus.tone": "Tone",
      "param.chorus.predelay": "Pre-Delay",
      "param.chorus.rate": "Rate",
      "param.chorus.depth": "Depth",
      "param.chorus.width": "Spread",
      "param.chorus.mix": "Mix"
    },
    tr: {
      "short.chorus": "Korus",
      "module.chorus.title": "ANALOG BBD CHORUS",
      "module.chorus.sub": "BBD tarzı stereo modülasyon ve genişlik",
      "param.chorus.tone": "Ton",
      "param.chorus.predelay": "Ön gecikme",
      "param.chorus.rate": "Hız",
      "param.chorus.depth": "Derinlik",
      "param.chorus.width": "Genişlik",
      "param.chorus.mix": "Karışım"
    }
  },
  traits: {
    en: {
      chorusLight: ["Light chorus", "Chorus on, mix 24%"],
      chorus: ["Chorus", "Chorus turned on"],
      forceChorus: ["“no chorus”", "Chorus bypassed"]
    },
    tr: {
      chorusLight: ["Hafif korus", "Korus açık, karışım %24"],
      chorus: ["Korus", "Korus açıldı"],
      forceChorus: ["“korus yok”", "Korus devre dışı"]
    }
  },
  chainStat(rig, lang) {
    const num = String(Math.round(rig.values.chorus.mix));
    return lang === "tr" ? `%${num}` : `${num}%`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.Q.value = -3;
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const sum = ctx.createGain();
    const voices = Array.from({ length: 3 }, () => createVoice(ctx, tone, wet));
    dry.connect(sum);
    wet.connect(sum);
    return { inputs: [dry, tone], output: sum, dry, tone, voices, wet };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.chorus;
    const mix = rig.enabled.chorus ? (v.mix ?? 38) / 100 : 0;
    kit.glide(block.dry.gain, 1 - mix, 0.008);
    kit.glide(block.wet.gain, mix, 0.008);
    if (!mix) return;
    const taps = voicings[v.mode] ?? voicings[0];
    const base = Math.max(2, Math.min(17, v.predelay ?? 5.9)) / 1000;
    const excursion = Math.min(0.0045, base * 0.8) * (v.depth ?? 46) / 100;
    const spread = (v.width ?? 85) / 100 * (v.wide ? 1 : 0.64);
    const cutoff = 1200 + (v.tone ?? 62) * 108;
    kit.glide(block.tone.frequency, cutoff * (v.warm ? 0.48 : 1));
    block.voices.forEach((voice, index) => {
      const [time, rate, depth, weight] = taps[index];
      const side = index === 0 ? -1 : index === 1 ? 1 : 0;
      kit.glide(voice.delay.delayTime, base * time + (side === 1 ? spread * 0.003 : 0));
      kit.glide(voice.lfo.frequency, (v.rate ?? 0.8) * rate);
      kit.glide(voice.depth.gain, excursion * depth);
      kit.glide(voice.pan.pan, side * spread);
      kit.glide(voice.level.gain, weight);
    });
  },
  fromText(rig, text, api) {
    if (/\bchorus\b|\bkorus\b/.test(text)) {
      rig.enabled.chorus = true;
      if (/\bhafif chorus\b|\baz chorus\b|\bince chorus\b|\bhafif korus\b|\baz korus\b|\blight chorus\b|\bsubtle chorus\b|\bmild chorus\b/.test(text)) {
        api.set(rig, "chorus", "mix", 24);
        api.say("chorusLight");
      } else {
        api.set(rig, "chorus", "mix", Math.max(rig.values.chorus.mix, 36));
        api.say("chorus");
      }
    }
  },
  applyNegation(rig, force, api) {
    if (force.chorus === false) {
      rig.enabled.chorus = false;
      api.say("forceChorus");
    }
  }
};
