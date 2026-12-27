import { setCurve } from "../engine/dsp.js";

// Fixed transfer functions; moving Drive only changes the input gain.
const clipping = [0, 1, 2].map(mode => {
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const x = i / 1024 - 1;
    if (mode === 0) curve[i] = Math.tanh(x * (x < 0 ? 1.65 : 2.2));
    else if (mode === 1) curve[i] = x * 1.5 / (1 + Math.abs(x) * 0.5);
    else curve[i] = Math.max(-0.92, Math.min(0.92, x * 2.8));
  }
  return curve;
});

export const drive = {
  id: "drive",
  tag: "DRIVE",
  color: "#f97316",
  modes: ["Screamer", "Klone", "Rodent"],
  flags: ["Fat", "Hi-Volt"],
  layout: [
    "drive", "tone", "level", "lowcut",
    { k: "midHump", def: 54 },
    { k: "cleanMix", def: 12 }
  ],
  sections: [
    { label: "CLIPPING", indices: [0] },
    { label: "VOICING & EQ", indices: [1, 3, 4, 5] },
    { label: "BOOST", indices: [2] }
  ],
  defaultOn: false,
  params: [
    { k: "drive", min: 0, max: 100, def: 32, unit: "%", hero: true },
    { k: "tone", min: 0, max: 100, def: 56, unit: "%" },
    { k: "lowcut", min: 40, max: 350, def: 110, unit: "Hz" },
    { k: "level", min: 0, max: 100, def: 64, unit: "%", hero: true }
  ],
  copy: {
    en: {
      "short.drive": "Drive",
      "module.drive.title": "OVERDRIVE CIRCUIT",
      "module.drive.sub": "Asymmetrical analog clipping stage before the preamp tubes",
      "param.drive.midHump": "Mid Hump",
      "param.drive.cleanMix": "Clean Mix",
      "param.drive.drive": "Drive",
      "param.drive.tone": "Tone",
      "param.drive.lowcut": "Low Cut",
      "param.drive.level": "Output"
    },
    tr: {
      "short.drive": "Sürüş",
      "module.drive.title": "OVERDRIVE DEVRESİ",
      "module.drive.sub": "Amfiden önce asimetrik kırpma",
      "param.drive.midHump": "Orta vurgu",
      "param.drive.cleanMix": "Kuru miks",
      "param.drive.drive": "Sürüş",
      "param.drive.tone": "Ton",
      "param.drive.lowcut": "Alt kesit",
      "param.drive.level": "Çıkış"
    }
  },
  traits: {
    en: {
      drive: ["Drive", "Overdrive on, drive raised"],
      tight: ["Tight", "Tight is on; drive low cut raised"],
      forceDrive: ["“no drive”", "Overdrive bypassed"]
    },
    tr: {
      drive: ["Sürüş", "Sürüş açıldı ve arttı"],
      tight: ["Sıkı", "Sıkı açık, sürüş alt kesiti yükseldi"],
      forceDrive: ["“sürüş yok”", "Sürüş devre dışı"]
    }
  },
  chainStat(rig, lang) {
    const num = String(Math.round(rig.values.drive.drive));
    return lang === "tr" ? `%${num}` : `${num}%`;
  },
  createAudio(ctx) {
    const dry = ctx.createGain();
    const hpf = ctx.createBiquadFilter();
    hpf.type = "highpass";
    hpf.Q.value = -3;
    const bass = ctx.createBiquadFilter();
    bass.type = "lowshelf";
    bass.frequency.value = 280;
    const mids = ctx.createBiquadFilter();
    mids.type = "peaking";
    mids.Q.value = 0.85;
    const shelf = ctx.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 1400;
    const pre = ctx.createGain();
    pre.gain.value = 0;
    const shaper = ctx.createWaveShaper();
    shaper.oversample = "2x";
    const dc = ctx.createBiquadFilter();
    dc.type = "highpass";
    dc.frequency.value = 24;
    dc.Q.value = -3;
    const wet = ctx.createGain();
    wet.gain.value = 0;
    const sum = ctx.createGain();
    hpf.connect(bass);
    bass.connect(mids);
    mids.connect(shelf);
    shelf.connect(pre);
    pre.connect(shaper);
    shaper.connect(dc);
    dc.connect(wet);
    dry.connect(sum);
    wet.connect(sum);
    return { inputs: [dry, hpf], output: sum, dry, hpf, bass, mids, shelf, pre, shaper, wet };
  },
  updateAudio(block, rig, kit) {
    const v = rig.values.drive;
    const enabled = rig.enabled.drive;
    const mode = v.mode === 1 || v.mode === 2 ? v.mode : 0;
    const clean = Math.max(0, Math.min(1, (v.cleanMix ?? 12) / 100));
    const level = (v.level ?? 64) / 100;
    const drive = (v.drive ?? 32) / 100;
    const gain = mode === 1 ? 0.75 + drive * 3 : mode === 2 ? 1 + drive * 7 : 0.6 + drive * 4;
    kit.glide(block.dry.gain, enabled ? clean * level : 1, 0.008);
    kit.glide(block.wet.gain, enabled ? (1 - clean) * level * (v.hiVolt ? 1 : 0.8) : 0, 0.008);
    kit.glide(block.pre.gain, enabled ? gain * (v.hiVolt ? 0.65 : 1) : 0, 0.008);
    if (!enabled) return;
    kit.glide(block.hpf.frequency, (v.lowcut ?? 110) * (v.fat ? 0.65 : 1));
    kit.glide(block.bass.gain, v.fat ? 3 : 0);
    kit.glide(block.mids.frequency, mode === 1 ? 1100 : mode === 2 ? 1450 : 780);
    kit.glide(block.mids.gain, (v.midHump ?? 54) * (mode === 0 ? 0.09 : 0.06));
    kit.glide(block.shelf.gain, ((v.tone ?? 56) - 50) * 0.16);
    setCurve(block.shaper, mode, clipping[mode]);
  },
  fromText(rig, text, api) {
    if (/\bsiki\b|\btight\b|\bpalm mute\b/.test(text)) {
      api.set(rig, "drive", "lowcut", rig.values.drive.lowcut + 40);
      api.say("tight");
    }
    if (/\bcok drive\b|\bfazla drive\b|\boverdrive\b|\bmore drive\b|\blots of drive\b/.test(text)) {
      rig.enabled.drive = true;
      api.set(rig, "drive", "drive", rig.values.drive.drive + 18);
      api.say("drive");
    }
  },
  applyNegation(rig, force, api) {
    if (force.drive === false) {
      rig.enabled.drive = false;
      api.say("forceDrive");
    }
  }
};
