import { eqDb, setCurve, shaperCurve } from "../engine/dsp.js";

export const amp = {
  id: "amp",
  tag: "AMP",
  color: "#e59934",
  modes: ["Clean", "Crunch", "Lead"],
  flags: ["Tight", "Bright"],
  layout: ["gain", "bass", "mid", "treble", "presence", "master"],
  sections: [
    { label: "PREAMP", indices: [0] },
    { label: "PASSIVE TONE STACK", indices: [1, 2, 3, 4] },
    { label: "POWER AMP", indices: [5] }
  ],
  defaultOn: true,
  params: [
    { k: "gain", min: 0, max: 100, def: 42, unit: "%", hero: true },
    { k: "bass", min: 0, max: 100, def: 52, unit: "%" },
    { k: "mid", min: 0, max: 100, def: 48, unit: "%" },
    { k: "treble", min: 0, max: 100, def: 62, unit: "%" },
    { k: "presence", min: 0, max: 100, def: 55, unit: "%" },
    { k: "master", min: 0, max: 100, def: 72, unit: "%", hero: true }
  ],
  copy: {
    en: {
      "short.amp": "Amp",
      "module.amp.title": "AMP HEAD",
      "module.amp.sub": "Channel, gain and tone stack: the core of the sound",
      "amp.channel": "Amp channel",
      "flag.tight": "Tight",
      "flag.bright": "Bright",
      "param.amp.gain": "Pre Gain",
      "param.amp.bass": "Bass",
      "param.amp.mid": "Middle",
      "param.amp.treble": "Treble",
      "param.amp.presence": "Presence",
      "param.amp.master": "Master"
    },
    tr: {
      "short.amp": "Amfi",
      "module.amp.title": "AMFİ KAFASI",
      "module.amp.sub": "Kanal, kazanç ve EQ: tonun temeli",
      "amp.channel": "Amfi kanalı",
      "flag.tight": "Sıkı",
      "flag.bright": "Parlak",
      "param.amp.gain": "Ön kazanç",
      "param.amp.bass": "Bas",
      "param.amp.mid": "Orta",
      "param.amp.treble": "Tiz",
      "param.amp.presence": "Parlak uç",
      "param.amp.master": "Ana ses"
    }
  },
  traits: {
    en: {
      dark: ["Dark", "Treble, presence and the cabinet high cut lowered"],
      bright: ["Bright", "Treble and presence raised; Bright is on"],
      warm: ["Warm", "Bass raised; treble and presence lowered"],
      thickBass: ["Thick bass", "Bass knob raised"],
      lowGain: ["Low gain", "Pre Gain lowered"],
      highGain: ["High gain", "Pre Gain raised; a Clean channel moves to Crunch"],
      ampKept: ["Distortion fits the {model} preset", "{channel} channel, pre gain {gain}"],
      ampMoved: ["Distortion differs from the {model} preset", "{channel} channel, pre gain {gain}"],
      toneMoved: ["Spectrum differs from the {model} preset", "Bass {bass}, middle {mid}, treble {treble}, presence {presence}"]
    },
    tr: {
      dark: ["Koyu", "Tiz ve parlak uç kısıldı, kabinin üst kesiti düşürüldü"],
      bright: ["Parlak", "Tiz ve parlak uç arttı, Parlak anahtarı açıldı"],
      warm: ["Sıcak", "Bas arttı, tiz ve parlak uç kısıldı"],
      thickBass: ["Kalın bas", "Bas arttı"],
      lowGain: ["Az kazanç", "Ön kazanç düştü"],
      highGain: ["Yüksek kazanç", "Ön kazanç arttı, daha yüksek kazançlı kanal seçildi"],
      ampKept: ["Bozulma {model} presetine uyuyor", "{channel} kanal, ön kazanç {gain}"],
      ampMoved: ["Bozulma {model} presetinden farklı", "{channel} kanal, ön kazanç {gain}"],
      toneMoved: ["Spektrum {model} presetinden farklı", "Bas {bass}, orta {mid}, tiz {treble}, parlak uç {presence}"]
    }
  },
  chainStat(rig, _lang, t) {
    return `${t(`channel.${rig.ampChannel}`)} · ${Math.round(rig.values.amp.gain)}%`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const sum = ctx.createGain();
    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.Q.value = -3;
    const bright = ctx.createBiquadFilter();
    bright.type = "highshelf";
    bright.frequency.value = 2400;
    const shaper = ctx.createWaveShaper();
    shaper.oversample = "2x";
    const bass = ctx.createBiquadFilter();
    bass.type = "lowshelf";
    bass.frequency.value = 140;
    const mid = ctx.createBiquadFilter();
    mid.type = "peaking";
    mid.frequency.value = 780;
    mid.Q.value = 0.85;
    const treble = ctx.createBiquadFilter();
    treble.type = "highshelf";
    treble.frequency.value = 2600;
    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 3900;
    presence.Q.value = 0.7;
    const master = ctx.createGain();
    master.gain.value = 0;
    hpf.connect(bright);
    bright.connect(shaper);
    shaper.connect(bass);
    bass.connect(mid);
    mid.connect(treble);
    treble.connect(presence);
    presence.connect(master);
    master.connect(sum);
    dry.connect(sum);
    return { inputs: [dry, hpf], output: sum, dry, hpf, bright, shaper, bass, mid, treble, presence, master };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.amp;
    const on = rig.enabled.amp;
    // The dry path must skip both the high-pass and the oversampled shaper.
    if (block.on == null) block.dry.gain.value = on ? 0 : 1;
    if (block.on !== on) kit.glide(block.dry.gain, on ? 0 : 1, 0.005);
    block.on = on;
    kit.glide(block.master.gain, on ? Math.min(100, Math.max(0, v.master)) / 100 : 0, 0.005);
    if (!on) return;

    kit.glide(block.hpf.frequency, (v.tight ?? rig.tight) ? 150 : 45);
    kit.glide(block.bright.gain, (v.bright ?? rig.bright) ? 4.5 : 0);
    const channel = v.channel ?? v.mode ?? rig.ampChannel ?? "Clean";
    const drive = channel === "Clean" || channel === 0
      ? 0.35 + (v.gain / 100) * 1.5
      : channel === "Crunch" || channel === 1
        ? 1.1 + (v.gain / 100) * 4.5
        : 2.2 + (v.gain / 100) * 8;
    const key = `${channel}:${v.gain}`;
    if (block.shaper.__key !== key) {
      const curve = shaperCurve(drive);
      // The even-length asymmetric curve must still map silence to exactly zero.
      const mid = curve.length / 2;
      curve[mid - 1] = -curve[mid];
      setCurve(block.shaper, key, curve);
    }
    kit.glide(block.bass.gain, eqDb(v.bass));
    kit.glide(block.mid.gain, eqDb(v.mid));
    kit.glide(block.treble.gain, eqDb(v.treble));
    kit.glide(block.presence.gain, eqDb(v.presence));
  },
  fromText(rig, text, api) {
    if (/\bkoyu\b|\bkaranlik\b|\bdark\b|\bboguk\b|\blofi\b|\blo fi\b/.test(text)) {
      api.set(rig, "amp", "treble", rig.values.amp.treble - 14);
      api.set(rig, "amp", "presence", rig.values.amp.presence - 12);
      rig.bright = false;
      api.say("dark");
    }
    if (/\bparlak\b|\bbright\b|\bglass\b/.test(text)) {
      api.set(rig, "amp", "treble", rig.values.amp.treble + 12);
      api.set(rig, "amp", "presence", rig.values.amp.presence + 10);
      rig.bright = true;
      api.say("bright");
    }
    if (/\bsicak\b|\bwarm\b|\byumusak\b/.test(text)) {
      api.set(rig, "amp", "bass", rig.values.amp.bass + 8);
      api.set(rig, "amp", "treble", rig.values.amp.treble - 8);
      api.set(rig, "amp", "presence", rig.values.amp.presence - 6);
      api.say("warm");
    }
    if (/\bkalin bas\b|\bbasli\b|\bthick bass\b|\bfat bass\b|\bheavy bass\b|\bthick\b/.test(text)) {
      api.set(rig, "amp", "bass", rig.values.amp.bass + 12);
      api.say("thickBass");
    }
    if (/\baz gain\b|\bdusuk gain\b|\bhafif gain\b|\blow gain\b|\bless gain\b/.test(text)) {
      api.set(rig, "amp", "gain", rig.values.amp.gain - 18);
      if (rig.ampChannel === "Lead") rig.ampChannel = "Crunch";
      api.say("lowGain");
    } else if (/\bcok gain\b|\byuksek gain\b|\bhigh gain\b|\bmore gain\b|\bhi gain\b/.test(text)) {
      api.set(rig, "amp", "gain", rig.values.amp.gain + 16);
      if (rig.ampChannel === "Clean") rig.ampChannel = "Crunch";
      api.say("highGain");
    }
    if (/\bsiki\b|\btight\b|\bpalm mute\b/.test(text)) {
      rig.tight = true;
      api.set(rig, "amp", "bass", rig.values.amp.bass - 6);
    }
  },
  fromMeasurement(rig, { amp: found }, api) {
    if (!found) {
      api.say("ampKept");
      return;
    }
    const { channel, ...knobs } = found;
    rig.ampChannel = channel;
    for (const [key, value] of Object.entries(knobs)) api.set(rig, "amp", key, value);
    api.say("ampMoved");
    api.say("toneMoved");
  }
};
