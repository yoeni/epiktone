import test from "node:test";
import assert from "node:assert/strict";
import { ARTISTS } from "../src/catalog/artists.js";
import { MODELS } from "../src/catalog/palette.js";
import { matchText } from "../src/engine/match.js";
import { makeI18n } from "../src/i18n.js";

const rig = text => {
  const result = matchText(text);
  assert.ok(result.ok, `${text}: ${result.error}`);
  return result.rig;
};

test("a refused effect is switched off", () => {
  for (const [id, texts] of Object.entries({
    chorus: ["temiz caz, korus yok", "temiz caz, chorus olmasın", "temiz caz, korus istemiyorum", "temiz caz, chorus'suz",
      "temiz caz korussuz", "temiz caz, chorus kapalı", "clean jazz no chorus", "clean jazz, don't want chorus", "clean jazz without any chorus",
      "clean jazz, no reverb or chorus", "temiz, reverb ve korus olmasın", "temiz, ne reverb ne chorus", "clean, chorus off"],
    reverb: ["reverb istemiyorum, temiz", "reverbsüz temiz", "reverbsiz temiz", "reverb'ü istemem, caz", "blues with no reverb",
      "clean, no reverb or chorus", "temiz, reverb ve korus olmasın", "temiz, ne reverb ne chorus"],
    delay: ["yankısız solo", "delay olmasın solo", "solo without delay", "solo, delaysiz", "no echo, solo lead"],
    drive: ["punk, drive yok", "punk without overdrive", "drivesiz punk", "blues, distortion olmasın"],
    gate: ["metal, no gate", "metal, kapı olmasın"],
    comp: ["funk, no compression", "funk kompresörsüz"]
  })) for (const text of texts) assert.equal(rig(text).enabled[id], false, text);
});

test("a refused effect does not switch off its neighbours", () => {
  assert.equal(rig("clean jazz with chorus, no delay").enabled.chorus, true);
  assert.equal(rig("temiz caz, chorus olsun reverb olmasın").enabled.chorus, true);
  assert.equal(rig("post-rock, uzun hall, chorus yok").enabled.reverb, true);
});

test("too much is less, not none", () => {
  const less = rig("temiz caz, çok reverb olmasın");
  assert.equal(less.enabled.reverb, true);
  assert.ok(less.values.reverb.mix <= 16);
  assert.equal(rig("clean jazz, not too much chorus").values.chorus.mix, 24);
});

test("a refused character is not chosen", () => {
  for (const [text, id] of [
    ["not metal, clean", "studio-clean"], ["metal değil temiz", "studio-clean"], ["metal olmayan rock", "classic-rock"],
    ["no metal, blues", "blues-mid"], ["caz istemiyorum, funk", "funk-chop"]
  ]) assert.equal(rig(text).ampModelId, id, text);
  assert.notEqual(rig("temiz değil, crunch").ampChannel, "Clean");
});

test("refused gain or distortion lowers the gain", () => {
  for (const text of ["high gain olmasın", "blues, no distortion", "yüksek gain istemiyorum", "not high gain"]) {
    const result = rig(text);
    assert.notEqual(result.ampChannel, "Lead", text);
    assert.ok(result.values.amp.gain <= 45, `${text}: ${result.values.amp.gain}`);
  }
  assert.equal(rig("blues, distortion olmasın").ampChannel, "Clean");
});

test("words match as words, with common endings", () => {
  for (const text of ["television", "leader", "popüler bir şey", "asdfgh"]) assert.equal(matchText(text).error, "nomatch", text);
  for (const [text, id] of [["funky", "funk-chop"], ["jazzy", "jazz-warm"], ["bluesy", "blues-mid"], ["blues'cu", "blues-mid"],
    ["telecaster", "country-twang"], ["doomy", "doom-slow"], ["shoe gaze", "shoegaze"]]) assert.equal(rig(text).ampModelId, id, text);
});

test("dirty words find a driven character", () => {
  for (const text of ["kirli, bol distortion", "dirty crunch", "crunch"]) assert.notEqual(rig(text).ampChannel, "Clean", text);
});

test("every built-in prompt still finds its character", () => {
  for (const [text, id] of [
    ["clean glassy studio jazz with warm chorus", "jazz-warm"], ["british plexi blues crunch with tight bottom", "blues-mid"],
    ["singing tape echo solo lead", "solo-sustain"], ["ambient shoegaze wall of dimension chorus", "shoegaze"],
    ["modern djent tight high-gain gate", "tight-modern"], ["sıcak koruslu, parlak ve temiz stüdyo caz tonu", "jazz-warm"],
    ["Tight modern metal, hard gate, no delay", "tight-modern"], ["Dark doom, thick bass, slow", "doom-slow"]
  ]) assert.equal(rig(text).ampModelId, id, text);
  assert.equal(rig("Tight modern metal, hard gate, no delay").enabled.gate, true);
});

test("a requested effect is switched on", () => {
  for (const [id, texts] of Object.entries({
    delay: ["clean with delay", "temiz, delay'li", "yankılı temiz", "jazz with some echo", "funk ve biraz delay", "ekolu caz", "delay"],
    reverb: ["punk with reverb", "reverb'lü punk", "reverblü punk", "punk, bol reverb", "country with lots of reverb", "reverb"],
    chorus: ["blues with chorus", "koruslu blues", "chorus'lu blues"],
    drive: ["clean with drive", "drive'lı temiz"]
  })) for (const text of texts) assert.equal(rig(text).enabled[id], true, text);
});

test("requests and refusals work together", () => {
  for (const [text, on, off] of [
    ["metal, reverblü ama delay olmasın", "reverb", "delay"], ["punk with delay, no reverb", "delay", "reverb"],
    ["temiz, yankılı ama reverbsüz", "delay", "reverb"], ["funk with reverb but without chorus", "reverb", "chorus"]
  ]) {
    const result = rig(text);
    assert.equal(result.enabled[on], true, text);
    assert.equal(result.enabled[off], false, text);
  }
});

test("requested amounts are moderate and ordered", () => {
  for (const [id, base] of [["reverb", "punk"], ["delay", "funk"]]) {
    const [less, plain, more] = [`${base}, hafif ${id}`, `${base} with ${id}`, `${base}, bol ${id}`].map(text => rig(text).values[id].mix);
    assert.ok(less < plain && plain < more, `${id}: ${less} ${plain} ${more}`);
    assert.ok(less >= 8 && more <= 45, `${id}: ${less} ${more}`);
  }
  assert.equal(rig("country twang, slapback delay").values.delay.time, 130, "a specific rule wins");
});

test("fuzz and acoustic find an honest starting point", () => {
  for (const text of ["fuzz", "fuzzy", "fuzz'lı gitar", "bol fuzz", "thick fuzz"]) {
    assert.notEqual(rig(text).ampChannel, "Clean", text);
    assert.equal(rig(text).enabled.drive, true, text);
  }
  assert.equal(rig("doom fuzz").ampModelId, "doom-slow");
  assert.equal(rig("shoegaze with fuzz").ampModelId, "shoegaze");
  assert.equal(rig("jazz with fuzz").enabled.drive, true);
  for (const text of ["fuzz istemiyorum", "blues, no fuzz", "fuzzsız blues"]) assert.equal(rig(text).ampChannel, "Clean", text);
  for (const text of ["acoustic", "akustik gitar", "akustik ton", "acoustic solo", "acoustic, no reverb"]) assert.equal(rig(text).ampModelId, "studio-clean", text);
  assert.equal(rig("acoustic jazz").ampModelId, "jazz-warm");
  assert.equal(rig("akustik kantri").ampModelId, "country-twang");
  assert.equal(rig("akustik değil, metal").ampModelId, "tight-modern");
});

test("a band or artist name finds a character", () => {
  for (const [text, id] of [
    ["Metallica", "tight-modern"], ["Metallica gibi", "tight-modern"], ["Metallica'nın tonu", "tight-modern"], ["metallicanın tonu", "tight-modern"],
    ["METALLICA tarzı sıkı", "tight-modern"], ["AC/DC", "classic-rock"], ["ACDC riff", "classic-rock"], ["Jimi Hendrix", "classic-rock"],
    ["hendrix'in fuzz'ı", "classic-rock"], ["Guns N' Roses", "classic-rock"], ["Slash'in tonu", "classic-rock"], ["Black Sabbath", "doom-slow"],
    ["B.B. King", "blues-mid"], ["SRV", "blues-mid"], ["Barış Manço", "anatolian-crunch"], ["Erkin Koray'ın gitarı", "anatolian-crunch"],
    ["Moğollar", "anatolian-crunch"], ["nirvana rock", "anatolian-crunch"], ["Pink Floyd", "solo-sustain"], ["gilmour", "solo-sustain"],
    ["my bloody valentine", "shoegaze"], ["Sigur Rós", "ambient-post"], ["U2", "ambient-post"], ["Green Day", "punk-edge"],
    ["The Beatles", "brit-chime"], ["Pat Metheny", "jazz-warm"], ["Nile Rodgers", "funk-chop"], ["Dire Straits", "studio-clean"], ["Johnny Cash", "country-twang"]
  ]) assert.equal(rig(text).ampModelId, id, text);
});

test("every name belongs to one existing character", () => {
  const seen = new Set();
  for (const [id, names] of Object.entries(ARTISTS)) {
    assert.ok(MODELS.some(model => model.id === id), id);
    for (const name of names) {
      assert.ok(!seen.has(name), name);
      seen.add(name);
    }
  }
});

test("the user's own words outweigh a name", () => {
  for (const [text, id] of [["clean Metallica", "studio-clean"], ["temiz Hendrix", "studio-clean"], ["acoustic Nirvana", "studio-clean"],
    ["jazz like Hendrix", "jazz-warm"], ["warm metallica", "tight-modern"], ["clean nile rodgers", "funk-chop"]]) {
    assert.equal(rig(text).ampModelId, id, text);
  }
});

test("a refused name is not chosen", () => {
  for (const [text, id] of [
    ["not Metallica, blues", "blues-mid"], ["Hendrix değil, Metallica", "tight-modern"], ["metal but not like Metallica", "tight-modern"],
    ["Metallica gibi olmasın, caz", "jazz-warm"], ["Metallica gibi bir ton istemiyorum, funk", "funk-chop"], ["no Jimi Hendrix, clean", "studio-clean"],
    ["Black Sabbath olmasın, punk", "punk-edge"], ["I don't want it to sound like Black Sabbath, punk", "punk-edge"],
    ["not Metallica or Slayer, jazz", "jazz-warm"], ["Metallica veya Slayer gibi olmasın, caz", "jazz-warm"], ["doesn't sound like Metallica", "studio-clean"],
    ["unlike Metallica, blues", "blues-mid"]
  ]) assert.equal(rig(text).ampModelId, id, text);
  const mixed = rig("Metallica gibi ama delay olmasın");
  assert.equal(mixed.ampModelId, "tight-modern");
  assert.equal(mixed.enabled.delay, false);
  assert.equal(rig("no delay, like Metallica").ampModelId, "tight-modern");
});

test("ordinary words are not names", () => {
  for (const text of [
    "yes please", "a creamy sound", "cream", "the right tool for the job", "in a rush", "kiss", "free as a bird", "the edge of the room", "a ghost story",
    "the police came", "find the cure", "my heart", "a long journey", "the queen", "prince", "an oasis", "sleep well", "slash chords", "slashed prices",
    "the king of the hill", "kral gibi", "korna sesi", "duman", "altın gün", "mor renk", "en iyi page", "may ayı", "black keys", "a big deep breath",
    "cash only", "green grass", "pink", "jimmy", "johnny", "pat the dog", "u 2", "bb", "santa", "manga okuyorum"
  ]) assert.equal(matchText(text).error, "nomatch", text);
});

test("a name is never written into the result's notes", () => {
  for (const text of ["Metallica", "fuzz like Jimi Hendrix", "not Metallica, blues"]) {
    assert.ok(!/metallica|hendrix/i.test(JSON.stringify(rig(text).decision)), text);
  }
  for (const lang of ["en", "tr"]) {
    const { trait } = makeI18n(lang);
    for (const item of rig("Metallica").decision.traits) assert.ok(!/^trait\.|\{\w+\}/.test(trait(item).cue + trait(item).effect), item.id);
  }
});
