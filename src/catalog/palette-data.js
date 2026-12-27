export const MODELS = [
  {
    "id": "studio-clean",
    "name": "Stüdyo temiz",
    "group": "clean",
    "blurb": "Sıkıştırılmış temiz, hafif chorus, açık kabin.",
    "tags": [
      "clean",
      "studio",
      "pop"
    ],
    "target": {
      "sat": 0.12,
      "bright": 0.62,
      "room": 0.28,
      "mid": 0.05
    },
    "irId": "ir_open_bright",
    "ampChannel": "Clean",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 108,
    "enabled": {
      "gate": true,
      "comp": true,
      "drive": false,
      "amp": true,
      "cab": true,
      "chorus": true,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -60,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -20,
        "ratio": 4,
        "attack": 12,
        "blend": 78,
        "makeup": 4
      },
      "drive": {
        "drive": 32,
        "tone": 56,
        "lowcut": 110,
        "level": 64
      },
      "amp": {
        "gain": 24,
        "bass": 54,
        "mid": 46,
        "treble": 66,
        "presence": 60,
        "master": 76
      },
      "cab": {
        "mix": 100,
        "lowcut": 75,
        "highcut": 11200,
        "room": 22,
        "level": 5.5
      },
      "chorus": {
        "rate": 0.7,
        "depth": 48,
        "width": 90,
        "mix": 40
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 2.2,
        "predelay": 16,
        "damp": 38,
        "mix": 26
      }
    }
  },
  {
    "id": "jazz-warm",
    "name": "Sıcak caz",
    "group": "clean",
    "blurb": "Koyu boyun manyetiği, az tiz, küçük oda.",
    "tags": [
      "jazz",
      "warm"
    ],
    "target": {
      "sat": 0.1,
      "bright": 0.18,
      "room": 0.22,
      "mid": 0.15
    },
    "irId": "ir_dark_cab",
    "ampChannel": "Clean",
    "tight": false,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 96,
    "enabled": {
      "gate": true,
      "comp": true,
      "drive": false,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -62,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -16,
        "ratio": 3,
        "attack": 22,
        "blend": 60,
        "makeup": 2.5
      },
      "drive": {
        "drive": 32,
        "tone": 56,
        "lowcut": 110,
        "level": 64
      },
      "amp": {
        "gain": 18,
        "bass": 62,
        "mid": 50,
        "treble": 40,
        "presence": 32,
        "master": 100
      },
      "cab": {
        "mix": 100,
        "lowcut": 70,
        "highcut": 6400,
        "room": 16,
        "level": 6
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 1.4,
        "predelay": 10,
        "damp": 55,
        "mix": 18
      }
    }
  },
  {
    "id": "country-twang",
    "name": "Country twang",
    "group": "clean",
    "blurb": "Parlak tele, slapback, kısa yay.",
    "tags": [
      "country",
      "twang",
      "bright"
    ],
    "target": {
      "sat": 0.2,
      "bright": 0.9,
      "room": 0.16,
      "mid": -0.15
    },
    "irId": "ir_open_bright",
    "ampChannel": "Clean",
    "tight": true,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 118,
    "enabled": {
      "gate": true,
      "comp": true,
      "drive": false,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": true,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 4.5,
        "attack": 8,
        "blend": 55,
        "makeup": 3
      },
      "drive": {
        "drive": 32,
        "tone": 56,
        "lowcut": 110,
        "level": 64
      },
      "amp": {
        "gain": 32,
        "bass": 46,
        "mid": 44,
        "treble": 78,
        "presence": 74,
        "master": 75
      },
      "cab": {
        "mix": 100,
        "lowcut": 100,
        "highcut": 12500,
        "room": 12,
        "level": 0.9
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 135,
        "fb": 16,
        "damp": 6200,
        "mix": 24
      },
      "reverb": {
        "decay": 1.3,
        "predelay": 8,
        "damp": 30,
        "mix": 16
      }
    }
  },
  {
    "id": "funk-chop",
    "name": "Funk vuruş",
    "group": "clean",
    "blurb": "Sert kompresör, kapı ve kısa chorus.",
    "tags": [
      "funk"
    ],
    "target": {
      "sat": 0.16,
      "bright": 0.55,
      "room": 0.12,
      "mid": 0.25
    },
    "irId": "ir_open_bright",
    "ampChannel": "Clean",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 112,
    "enabled": {
      "gate": true,
      "comp": true,
      "drive": false,
      "amp": true,
      "cab": true,
      "chorus": true,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -48,
        "attack": 0.8,
        "release": 60,
        "hold": 12
      },
      "comp": {
        "thresh": -22,
        "ratio": 6,
        "attack": 6,
        "blend": 85,
        "makeup": 5
      },
      "drive": {
        "drive": 32,
        "tone": 56,
        "lowcut": 110,
        "level": 64
      },
      "amp": {
        "gain": 22,
        "bass": 48,
        "mid": 58,
        "treble": 64,
        "presence": 58,
        "master": 78
      },
      "cab": {
        "mix": 100,
        "lowcut": 90,
        "highcut": 10800,
        "room": 10,
        "level": 3.3
      },
      "chorus": {
        "rate": 0.9,
        "depth": 28,
        "width": 70,
        "mix": 22
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 1.1,
        "predelay": 8,
        "damp": 48,
        "mix": 12
      }
    }
  },
  {
    "id": "brit-chime",
    "name": "İngiliz chime",
    "group": "edge",
    "blurb": "Parlak kırık, üst orta vurgu, 2×12.",
    "tags": [
      "chime",
      "indie",
      "jangle"
    ],
    "target": {
      "sat": 0.4,
      "bright": 0.78,
      "room": 0.32,
      "mid": 0.2
    },
    "irId": "ir_2x12_room",
    "ampChannel": "Crunch",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 124,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": true,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 34,
        "tone": 68,
        "lowcut": 100,
        "level": 70
      },
      "amp": {
        "gain": 46,
        "bass": 50,
        "mid": 56,
        "treble": 72,
        "presence": 68,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 85,
        "highcut": 10200,
        "room": 28,
        "level": -3.3
      },
      "chorus": {
        "rate": 0.6,
        "depth": 32,
        "width": 80,
        "mix": 18
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 2.4,
        "predelay": 18,
        "damp": 34,
        "mix": 24
      }
    }
  },
  {
    "id": "blues-mid",
    "name": "Blues kırığı",
    "group": "edge",
    "blurb": "Orta gain, orta frekans önde, az oda.",
    "tags": [
      "blues"
    ],
    "target": {
      "sat": 0.46,
      "bright": 0.42,
      "room": 0.2,
      "mid": 0.62
    },
    "irId": "ir_4x12_mid",
    "ampChannel": "Crunch",
    "tight": false,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 86,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 48,
        "tone": 52,
        "lowcut": 90,
        "level": 68
      },
      "amp": {
        "gain": 54,
        "bass": 56,
        "mid": 68,
        "treble": 52,
        "presence": 46,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 80,
        "highcut": 8600,
        "room": 18,
        "level": -5
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 1.8,
        "predelay": 12,
        "damp": 46,
        "mix": 18
      }
    }
  },
  {
    "id": "anatolian-crunch",
    "name": "Anadolu crunch",
    "group": "edge",
    "blurb": "Sıkı orta, kısa delay, 4×12.",
    "tags": [
      "anatolian",
      "grunge"
    ],
    "target": {
      "sat": 0.55,
      "bright": 0.38,
      "room": 0.24,
      "mid": 0.5
    },
    "irId": "ir_4x12_mid",
    "ampChannel": "Crunch",
    "tight": true,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 124,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": true,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -52,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 44,
        "tone": 54,
        "lowcut": 130,
        "level": 70
      },
      "amp": {
        "gain": 58,
        "bass": 52,
        "mid": 64,
        "treble": 58,
        "presence": 50,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 88,
        "highcut": 8800,
        "room": 16,
        "level": -3.2
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 340,
        "fb": 28,
        "damp": 4600,
        "mix": 18
      },
      "reverb": {
        "decay": 1.9,
        "predelay": 14,
        "damp": 52,
        "mix": 20
      }
    }
  },
  {
    "id": "classic-rock",
    "name": "Klasik rock",
    "group": "edge",
    "blurb": "Orta-yüksek kazanç, 4×12, kısa oda.",
    "tags": [
      "rock"
    ],
    "target": {
      "sat": 0.66,
      "bright": 0.48,
      "room": 0.16,
      "mid": 0.35
    },
    "irId": "ir_4x12_mid",
    "ampChannel": "Crunch",
    "tight": false,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 128,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 28,
        "tone": 58,
        "lowcut": 120,
        "level": 74
      },
      "amp": {
        "gain": 64,
        "bass": 54,
        "mid": 60,
        "treble": 58,
        "presence": 54,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 90,
        "highcut": 8400,
        "room": 12,
        "level": -4.3
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 1.5,
        "predelay": 12,
        "damp": 50,
        "mix": 14
      }
    }
  },
  {
    "id": "punk-edge",
    "name": "Punk kenar",
    "group": "edge",
    "blurb": "Hızlı, orta kazanç, kuru ve tiz.",
    "tags": [
      "punk"
    ],
    "target": {
      "sat": 0.58,
      "bright": 0.6,
      "room": 0.08,
      "mid": 0.3
    },
    "irId": "ir_4x12_mid",
    "ampChannel": "Crunch",
    "tight": true,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 176,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -50,
        "attack": 0.8,
        "release": 50,
        "hold": 10
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 52,
        "tone": 64,
        "lowcut": 140,
        "level": 72
      },
      "amp": {
        "gain": 62,
        "bass": 48,
        "mid": 60,
        "treble": 66,
        "presence": 62,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 100,
        "highcut": 9800,
        "room": 8,
        "level": -8.9
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 0.9,
        "predelay": 6,
        "damp": 40,
        "mix": 10
      }
    }
  },
  {
    "id": "ambient-post",
    "name": "Atmosferik post",
    "group": "atmosphere",
    "blurb": "Kırık kenar, noktalı delay, uzun hall.",
    "tags": [
      "ambient",
      "post"
    ],
    "target": {
      "sat": 0.42,
      "bright": 0.58,
      "room": 0.86,
      "mid": 0.15
    },
    "irId": "ir_2x12_room",
    "ampChannel": "Crunch",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": true,
    "bpm": 112,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": true,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 26,
        "tone": 62,
        "lowcut": 100,
        "level": 68
      },
      "amp": {
        "gain": 44,
        "bass": 52,
        "mid": 56,
        "treble": 64,
        "presence": 58,
        "master": 25
      },
      "cab": {
        "mix": 100,
        "lowcut": 82,
        "highcut": 9600,
        "room": 34
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 536,
        "fb": 46,
        "damp": 4100,
        "mix": 36
      },
      "reverb": {
        "decay": 5.6,
        "predelay": 32,
        "damp": 44,
        "mix": 44
      }
    }
  },
  {
    "id": "shoegaze",
    "name": "Shoegaze duvar",
    "group": "atmosphere",
    "blurb": "Chorus, büyük reverb, gömülü kırık.",
    "tags": [
      "shoegaze"
    ],
    "target": {
      "sat": 0.36,
      "bright": 0.5,
      "room": 0.94,
      "mid": 0.05
    },
    "irId": "ir_2x12_room",
    "ampChannel": "Crunch",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 96,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": true,
      "delay": true,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 22,
        "tone": 58,
        "lowcut": 90,
        "level": 66
      },
      "amp": {
        "gain": 36,
        "bass": 56,
        "mid": 48,
        "treble": 60,
        "presence": 52,
        "master": 45
      },
      "cab": {
        "mix": 100,
        "lowcut": 70,
        "highcut": 10000,
        "room": 48
      },
      "chorus": {
        "rate": 0.45,
        "depth": 62,
        "width": 100,
        "mix": 55
      },
      "delay": {
        "time": 480,
        "fb": 42,
        "damp": 3800,
        "mix": 28
      },
      "reverb": {
        "decay": 7.2,
        "predelay": 28,
        "damp": 36,
        "mix": 62
      }
    }
  },
  {
    "id": "tight-modern",
    "name": "Sıkı modern",
    "group": "lead",
    "blurb": "Yüksek kazanç, sert kapı, kuru 4×12.",
    "tags": [
      "metal",
      "tight"
    ],
    "target": {
      "sat": 0.9,
      "bright": 0.46,
      "room": 0.05,
      "mid": -0.25
    },
    "irId": "ir_4x12_tight",
    "ampChannel": "Lead",
    "tight": true,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 140,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": false
    },
    "values": {
      "gate": {
        "thresh": -42,
        "attack": 0.6,
        "release": 48,
        "hold": 12
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 14,
        "tone": 66,
        "lowcut": 190,
        "level": 82
      },
      "amp": {
        "gain": 78,
        "bass": 44,
        "mid": 40,
        "treble": 66,
        "presence": 68,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 100,
        "highcut": 9600,
        "room": 6,
        "level": -9.1
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 1.2,
        "predelay": 8,
        "damp": 60,
        "mix": 8
      }
    }
  },
  {
    "id": "doom-slow",
    "name": "Ağır doom",
    "group": "lead",
    "blurb": "Kalın bas, koyu tiz, yavaş kuyruk.",
    "tags": [
      "doom"
    ],
    "target": {
      "sat": 0.74,
      "bright": 0.16,
      "room": 0.55,
      "mid": 0.28
    },
    "irId": "ir_dark_cab",
    "ampChannel": "Lead",
    "tight": false,
    "bright": false,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 72,
    "enabled": {
      "gate": true,
      "comp": false,
      "drive": true,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": false,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -58,
        "attack": 1.5,
        "release": 140,
        "hold": 40
      },
      "comp": {
        "thresh": -18,
        "ratio": 3.5,
        "attack": 14,
        "blend": 70,
        "makeup": 3.5
      },
      "drive": {
        "drive": 62,
        "tone": 36,
        "lowcut": 70,
        "level": 64
      },
      "amp": {
        "gain": 70,
        "bass": 74,
        "mid": 56,
        "treble": 36,
        "presence": 28,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 60,
        "highcut": 5600,
        "room": 30,
        "level": -6.1
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 430,
        "fb": 38,
        "damp": 4800,
        "mix": 26
      },
      "reverb": {
        "decay": 4.4,
        "predelay": 22,
        "damp": 62,
        "mix": 32
      }
    }
  },
  {
    "id": "solo-sustain",
    "name": "Solo sustain",
    "group": "lead",
    "blurb": "Uzayan lead, orta delay ve salon.",
    "tags": [
      "solo",
      "lead",
      "ballad"
    ],
    "target": {
      "sat": 0.72,
      "bright": 0.52,
      "room": 0.48,
      "mid": 0.4
    },
    "irId": "ir_4x12_mid",
    "ampChannel": "Lead",
    "tight": false,
    "bright": true,
    "phaseInvert": false,
    "delaySync": false,
    "bpm": 92,
    "enabled": {
      "gate": true,
      "comp": true,
      "drive": false,
      "amp": true,
      "cab": true,
      "chorus": false,
      "delay": true,
      "reverb": true
    },
    "values": {
      "gate": {
        "thresh": -54,
        "attack": 1.5,
        "release": 85,
        "hold": 25
      },
      "comp": {
        "thresh": -14,
        "ratio": 2.5,
        "attack": 18,
        "blend": 40,
        "makeup": 2
      },
      "drive": {
        "drive": 32,
        "tone": 56,
        "lowcut": 110,
        "level": 64
      },
      "amp": {
        "gain": 72,
        "bass": 50,
        "mid": 60,
        "treble": 62,
        "presence": 58,
        "master": 20
      },
      "cab": {
        "mix": 100,
        "lowcut": 85,
        "highcut": 9000,
        "room": 20,
        "level": -3
      },
      "chorus": {
        "rate": 0.8,
        "depth": 46,
        "width": 85,
        "mix": 38
      },
      "delay": {
        "time": 460,
        "fb": 40,
        "damp": 4400,
        "mix": 30
      },
      "reverb": {
        "decay": 2.8,
        "predelay": 20,
        "damp": 40,
        "mix": 34
      }
    }
  }
];
