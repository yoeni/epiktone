import { ARTISTS } from "../catalog/artists.js";
import { MODELS, rigFromModel } from "../catalog/palette.js";
import { levelCompensatedMaster } from "./levelModel.js";
import { PEDALS } from "../pedals/index.js";
import { reverbEvidence } from "../pedals/reverb.js";
import { toneVector } from "./toneVector.js";
import { chooseVoicing } from "./voicing.js";
import { clampRig, clone, setParam } from "./rig.js";

function fold(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TAG_PHRASES = {
  clean: [["temiz", 2], ["clean", 2], ["spank", 3], ["acoustic", 5], ["akustik", 5]],
  studio: [["studyo", 3], ["studio", 3]],
  pop: [["pop", 2]],
  chorus: [["chorus", 3], ["korus", 3]],
  jazz: [["caz", 4], ["jazz", 4], ["acoustic", 2], ["akustik", 2]],
  warm: [["sicak", 2], ["warm", 2], ["yumusak", 2]],
  country: [["country", 4], ["kantri", 4], ["acoustic", 2], ["akustik", 2]],
  twang: [["twang", 4], ["telecaster", 4], ["tele", 3]],
  bright: [["parlak", 2], ["bright", 2], ["glass", 2]],
  funk: [["funk", 4]],
  chime: [["chime", 4], ["ac30", 4], ["vox", 4]],
  indie: [["indie", 4]],
  jangle: [["jangle", 4], ["jangly", 4]],
  blues: [["blues", 4], ["crunch", 2], ["kirik", 2], ["breakup", 2]],
  anatolian: [["anadolu", 4], ["anatolian", 4]],
  grunge: [["grunge", 4]],
  rock: [["klasik rock", 5], ["classic rock", 5], ["rock", 3], ["crunch", 1], ["dirty", 2], ["kirli", 2], ["distortion", 2], ["distorsiyon", 2], ["overdrive", 2], ["fuzz", 3]],
  punk: [["punk", 4]],
  ambient: [["atmosferik", 5], ["atmosfer", 4], ["ambient", 4], ["post rock", 5], ["postrock", 5]],
  post: [["post rock", 5], ["postrock", 5], ["post metal", 4]],
  shoegaze: [["shoegaze", 5], ["shoe gaze", 5], ["shoegazing", 5], ["duvar gibi", 4], ["wall of sound", 4]],
  metal: [["metal", 4], ["djent", 5], ["yuksek gain", 5], ["high gain", 5], ["hi gain", 5], ["palm mute", 4]],
  tight: [["siki", 3], ["tight", 3], ["palm mute", 3]],
  doom: [["doom", 5], ["sludge", 5], ["fuzz", 2]],
  solo: [["solo", 4]],
  lead: [["lead", 3], ["sustain", 3], ["uzayan", 3]],
  ballad: [["balad", 3], ["ballad", 3]]
};

// Common endings that keep the meaning: funky, blues'cu, korusu, metalik.
const ENDING = "(?:y|zy|ish|s|ik|li|lu|i|u|a|e|yi|yu|in|un|nin|nun|ci|cu|da|de|ta|te|dan|den|tan|ten|ca|ce)?";

// Effects and gain words that can be refused. Values are parts of a pattern.
const REFUSABLE = {
  reverb: "reverb|oda|salon|hall|room",
  delay: "delay|yanki|eko|echo",
  chorus: "chorus|korus",
  drive: "drive|overdrive|surus",
  distortion: "distortion|distorsiyon|distorsion|dirt|fuzz",
  gain: "(?:high|hi|yuksek|cok|fazla|too much) gain|gain",
  comp: "compression|compressor|kompresor|kompresyon",
  gate: "gate|kapi"
};
const OBJECT = "(?: ?y?[iu]| ?n[iu]n|lar|ler|s)?";
const REFUSE_BEFORE = "(?:no|not|without|minus|(?:i )?(?:do not|don t|dont) (?:want|need|like|use|add))(?: (?:any|a|the|much|too|so|very|that))*";
const REFUSE_AFTER = "(?:hic |falan |filan )?(?:yok|olmasin|olmadan|olmayan|istemiyorum|istemem|istemez|degil|kapali|koyma|ekleme|kullanma|off)";
const NAMES = `(?:${Object.values(ARTISTS).flat().join("|")})${ENDING}`;
const NAME_LIST = `${NAMES}(?: (?:or|nor|and|ve|veya|ya da) ${NAMES})*`;
const NAME_BEFORE = "(?:(?:no|without|minus|unlike)(?: (?:any|a|the|more))*|(?:not|never|(?:do|does|did) not|don t|dont|doesn t|doesnt|didn t)(?: (?:want|need|use|it|this|that|to|be|sound|sounding|like|a|an|any|the|too|so|much|very))*)";
const NAME_AFTER = `(?: (?:nin|nun|in|un|gibi|kadar|vari|tarzi|tarzinda|tonu|sesi|soundu|sound|gitari|bir|ton|sey|cok|fazla))* ${REFUSE_AFTER}`;
const LESS_BEFORE = "(?:not|without|no|(?:do not|don t|dont) want) (?:too|so|that) (?:much|many)";

function stripNegations(text) {
  const force = {};
  const refusedWords = [];
  const all = Object.values(REFUSABLE).join("|");
  const list = `(?:${all})${OBJECT}(?: (?:ve|ile|veya|ya da|or|and|nor) (?:${all})${OBJECT})*`;
  let next = ` ${text} `;

  function refuse(match) {
    const part = match.replace(/ ?s[iu]z$/, "");
    let known = false;
    for (const [key, words] of Object.entries(REFUSABLE)) {
      if (key === "gain" ? /\bgain/.test(part) : new RegExp(`\\b(?:${words})${OBJECT}\\b`).test(part)) {
        force[key] = false;
        known = true;
      }
    }
    if (!known) refusedWords.push(part.trim());
    return " ";
  }

  // "Not too much X" asks for less of it, not for none.
  next = next
    .replace(new RegExp(`\\b${LESS_BEFORE} (reverb|chorus|delay|echo|gain)\\b`, "g"), " az $1 ")
    .replace(new RegExp(`\\b(?:cok|fazla|asiri)(?: fazla)? (reverb|chorus|korus|delay|yanki)${OBJECT} ${REFUSE_AFTER}\\b`, "g"), " az $1 ");
  // "ne X ne Y"
  next = next.replace(new RegExp(`\\bne (?:${all})${OBJECT}(?: ne (?:${all})${OBJECT})+\\b`, "g"), refuse);
  // Attached or apostrophe endings: reverbsuz, chorus'suz, yankisiz.
  next = next.replace(new RegExp(`\\b(?:${all}) ?s[iu]z\\b`, "g"), refuse);
  // Lists before single words, and effect names before general words.
  next = next.replace(new RegExp(`\\b${REFUSE_BEFORE} ${list}\\b`, "g"), refuse);
  next = next.replace(new RegExp(`\\b${list} ${REFUSE_AFTER}\\b`, "g"), refuse);
  // Names: "not like Black Sabbath", "Metallica gibi bir ton istemiyorum".
  next = next.replace(new RegExp(`\\b${NAME_BEFORE} ${NAME_LIST}\\b`, "g"), refuse);
  next = next.replace(new RegExp(`\\b${NAME_LIST}${NAME_AFTER}\\b`, "g"), refuse);
  // Any other word: "not metal", "temiz degil", "cok parlak olmasin".
  const phrases = Object.values(TAG_PHRASES).flat().map(([phrase]) => phrase)
    .filter(phrase => phrase.includes(" ")).join("|");
  next = next.replace(new RegExp(`\\b${REFUSE_BEFORE} (?:${phrases}|[a-z0-9]+)\\b`, "g"), refuse);
  next = next.replace(new RegExp(`(?:\\b(?:cok|fazla) )?\\b(?:${phrases}|[a-z0-9]+) ${REFUSE_AFTER}\\b`, "g"), refuse);
  return { text: next.replace(/\s+/g, " ").trim(), force, refused: refusedWords.join(" | ") };
}

const PHRASE_PATTERNS = new Map(Object.values(TAG_PHRASES).flat()
  .map(([phrase]) => [phrase, new RegExp(`\\b${phrase}${ENDING}\\b`)]));

const NAME_PATTERNS = new Map(Object.entries(ARTISTS)
  .map(([id, names]) => [id, names.map(name => new RegExp(`\\b${name}${ENDING}\\b`))]));

function scoreModels(text, refused = "") {
  // "Clean Metallica" is a clean tone; genre words outweigh a name as well.
  const clean = PHRASE_PATTERNS.get("clean").test(text) || PHRASE_PATTERNS.get("temiz").test(text);
  return MODELS.map((model) => {
    let score = 0;
    const phrases = [];
    model.tags.forEach((tag) => {
      (TAG_PHRASES[tag] || []).forEach(([phrase, weight]) => {
        if (PHRASE_PATTERNS.get(phrase).test(text)) {
          score += weight;
          phrases.push(phrase);
        }
        if (PHRASE_PATTERNS.get(phrase).test(refused)) score -= weight;
      });
    });
    const names = (NAME_PATTERNS.get(model.id) || []).filter(pattern => pattern.test(text)).length;
    score += names * (clean && model.ampChannel !== "Clean" ? 1 : 3.5);
    return { model, score, phrases: Array.from(new Set(phrases)) };
  }).sort((a, b) => b.score - a.score || b.phrases.length - a.phrases.length);
}

function textApi(traits) {
  return {
    set: setParam,
    say(id, params) {
      traits.push({ id, params: params || {} });
    }
  };
}

function applyPedalText(rig, text, traits) {
  const start = traits.length;
  const api = textApi(traits);
  PEDALS.forEach((pedal) => pedal.fromText(rig, text, api));
  return traits.length - start;
}

// A plain request ("with delay", "reverb'lu") switches the effect on. The
// pedals' own rules ("slapback", "long hall") are more specific and win.
// `mix` holds the little, plain and plenty amounts.
const WANTED = {
  reverb: { words: "reverb|reverberation", rules: ["shortRoom", "longHall"], mix: [12, 22, 34] },
  delay: { words: "delay|yanki|eko|echo", rules: ["slapback", "shortDelay", "dotted"], mix: [12, 20, 30] },
  chorus: { words: "chorus|korus", rules: ["chorus", "chorusLight"], mix: [24, 36, 48] },
  drive: { words: "drive|overdrive|surus|fuzz", rules: ["drive"] },
  gate: { words: "gate|kapi", rules: ["gateHard", "gateSoft"] }
};
const LITTLE = "(?:az|biraz|hafif|ince|little|light|subtle|slight|touch of|hint of|bit of)";
const PLENTY = "(?:bol|cok|yogun|buyuk|lots of|plenty of|heavy|big|much)";

function applyWanted(rig, text, traits) {
  const api = textApi(traits);
  let hits = 0;
  for (const [id, { words, rules, mix }] of Object.entries(WANTED)) {
    const word = `(?:${words})(?: ?l[iu])?${ENDING}\\b`;
    if (!new RegExp(`\\b${word}`).test(text) || traits.some(item => rules.includes(item.id))) continue;
    hits += 1;
    rig.enabled[id] = true;
    if (!mix) {
      api.say("wanted", { modules: id });
      continue;
    }
    const current = rig.values[id].mix;
    const amount = new RegExp(`\\b${LITTLE} ${word}`).test(text) ? mix[0]
      : Math.max(current, new RegExp(`\\b${PLENTY} ${word}`).test(text) ? mix[2] : mix[1]);
    api.set(rig, id, "mix", amount);
    api.say("wantedMix", { modules: id, mix: Math.round(rig.values[id].mix) });
  }
  return hits;
}

function applyNegations(rig, force, traits) {
  const api = textApi(traits);
  [...PEDALS].reverse().forEach((pedal) => {
    if (pedal.applyNegation) pedal.applyNegation(rig, force, api);
  });
  const clean = force.distortion === false;
  if (!clean && force.gain !== false) return;
  if (clean) {
    rig.enabled.drive = false;
    rig.ampChannel = "Clean";
  } else if (rig.ampChannel === "Lead") rig.ampChannel = "Crunch";
  api.set(rig, "amp", "gain", Math.min(rig.values.amp.gain, clean ? 30 : 42));
  api.say("lowGain");
}

function matchText(raw) {
  const original = String(raw || "").trim();
  if (!original) return { ok: false, error: "empty" };
  const foldedFull = fold(original).slice(0, 500);
  if (!foldedFull) return { ok: false, error: "empty" };
  const { text, force, refused } = stripNegations(foldedFull);
  const ranked = scoreModels(text, refused);
  const best = ranked[0];
  const second = ranked[1];
  const traits = [];
  const modifierProbe = clone(best.model);
  const probeTraits = [];
  const modifierHits = applyPedalText(modifierProbe, text, probeTraits) + applyWanted(modifierProbe, text, probeTraits);
  const forceHits = Object.keys(force).length + (refused ? 1 : 0);

  if ((!best || best.score <= 0) && modifierHits === 0 && forceHits === 0) {
    return { ok: false, error: "nomatch" };
  }

  const model = best && best.score > 0 ? best.model : MODELS[0];
  const rig = clone(model);
  delete rig.group;
  delete rig.blurb;
  delete rig.tags;
  delete rig.target;
  rig.ampModelId = model.id;
  rig.factory = false;
  rig.nameMode = "text";
  rig.nameRaw = original.length > 42 ? `${original.slice(0, 42).trim()}…` : original;
  rig.profileId = null;

  if (best && best.score > 0 && !best.phrases.length) {
    traits.push({ id: "matchedName", params: { modelId: model.id, channel: model.ampChannel } });
  } else if (best && best.score > 0) {
    traits.push({
      id: "matchedWords",
      params: { words: best.phrases.join(", "), modelId: model.id, channel: model.ampChannel }
    });
  } else {
    traits.push({ id: "noCharacter", params: { modelId: model.id } });
  }

  applyPedalText(rig, text, traits);
  applyWanted(rig, text, traits);
  applyNegations(rig, force, traits);
  clampRig(rig);

  let confidence = "low";
  if (best && best.score >= 7) confidence = "high";
  else if (best && best.score >= 3) confidence = "mid";
  if (second && best && best.score > 0 && best.score - second.score <= 1 && second.score > 0) {
    traits.push({ id: "nearAlt", params: { modelId: second.model.id } });
    if (confidence === "high") confidence = "mid";
  }

  rig.decision = {
    source: "text",
    honestyKey: "honesty.text",
    modelId: model.id,
    traits,
    phrases: best ? best.phrases : [],
    confidence,
    edited: false
  };

  return { ok: true, rig, decision: rig.decision };
}

// ---- Reference measurement -> rig -------------------------------------------

// Single integration point for output-level compensation (levelModel.js).
// Reference loudness never sets the rig level; only the rig's own loudness is
// evened out against its calibrated factory base by adjusting amp Master.
function applyLevelCompensation(rig, base) {
  if (!rig?.enabled?.amp || !base) return rig;
  rig.values.amp.master = levelCompensatedMaster(rig, rigFromModel(base));
  return rig;
}

function round1(n) {
  return Math.round(Number(n) * 10) / 10;
}

// The reference picks a factory preset. A setting only leaves the preset's
// value when the recording says something about it: amp and tone knobs through
// chooseVoicing, delay and reverb through their pedals; those two are off when
// they were not heard, since a wrong wash misleads more than a missing one.
// Everything else
// (cabinet, drive, compressor, chorus, gate) cannot be told apart in a
// recording reliably and stays with the preset.
function mapFeaturesToRig(features, meta) {
  const info = meta || {};
  const { model, runnerUp, amp } = chooseVoicing(toneVector(features), {
    clipRatio: features.clipRatio,
    dry: reverbEvidence(features) === "dry"
  });
  const rig = rigFromModel(model);
  rig.factory = false;
  rig.nameMode = "reference";
  rig.nameRaw = String(info.fileName || "").replace(/\.[^.]+$/, "").slice(0, 28);

  const modelId = model.id;
  const traits = [{ id: "closestSound", params: { modelId, crest: features.crestDb.toFixed(1) } }];
  const api = { set: setParam, say(id, params) { traits.push({ id, params: { modelId, ...params } }); } };
  PEDALS.forEach((pedal) => pedal.fromMeasurement?.(rig, { features, amp }, api));
  clampRig(rig);
  if (amp) {
    applyLevelCompensation(rig, model);
    clampRig(rig);
  }
  api.say("runnerUp", { modelId: runnerUp.id });

  // No confidence level: for sounds that are not a factory preset, closeness of
  // the match does not predict a right channel (docs/agents/analysis.md).
  const confidence = "unrated";
  rig.decision = {
    source: "reference",
    honestyKey: info.honestyKey || "honesty.reference",
    modelId,
    traits,
    phrases: [],
    confidence,
    edited: false,
    features: {
      crestDb: round1(features.crestDb),
      centroidHz: Math.round(features.centroidHz),
      reverbTailDb: Number.isFinite(features.reverbTailDb) ? round1(features.reverbTailDb) : null,
      delayLagMs: features.delayLagMs ? Math.round(features.delayLagMs) : null,
      durationSec: round1(features.durationSec),
      windowSec: round1(features.windowSec || features.durationSec),
      flatnessDb: round1(features.flatnessDb),
      hfRatioDb: round1(features.hfRatioDb)
    }
  };

  return { rig, decision: rig.decision, model, confidence };
}

export { fold, matchText, mapFeaturesToRig, applyLevelCompensation };
