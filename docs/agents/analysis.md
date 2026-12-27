# Matching from a reference, text or riff

**Output:** An editable starting rig. It is not a measured copy of an amp, a trained model or an automatically made cabinet IR. Analysis does not run in the live guitar's processing chain.

**Expectation:** The suggestion card (`result.touchup`) and the riff comparison (`riff.compareNote`) say in visible text that the result is not an exact copy and what to adjust. The green curve in the reference chart is a rough estimate drawn from knob positions; do not derive a match percentage from it. If the known gaps change, update those texts and `installer/README-dist.txt`.

## Sources

- **Describe:** `src/hooks/useEpiktone.js::runDescribe` → `src/engine/match.js::matchText`. `stripNegations` takes Turkish and English negations ("reverb istemiyorum", "korussuz", "no reverb or delay", "metal değil") out before scoring; "çok reverb olmasın" (not too much reverb) counts as a reduction. `applyWanted` turns on plain requests ("reverb'lü", "with delay", "bol reverb") with moderate values; a pedal's own rule comes first. Tags match as words, not substrings (`tests/describe.test.js`). `src/catalog/artists.js` maps band and artist names to the nearest character: genre words and "clean" outweigh a name, a refused name ("not like …", "… gibi olmasın") is ignored, and a name never goes into `phrases`, the reasons or any other interface text. Do not add names that are ordinary words. Tag words and names live outside `palette-data.js`, because changing that file makes the tone signatures stale. There is no fuzz circuit or acoustic simulation: those words only pick the nearest character ("fuzz" also turns on Drive). Normalisation, tag scoring and pedal rules are local. Do not assume an external LLM call.
- **Ready-made profiles were removed:** The reference window works with files only. Keep the `profile.<id>.name` strings in `src/i18n.js` for the names of presets saved from a profile.
- **Guitar only:** `analyzeReference` → decoding → `src/engine/measure.js::measure` → `src/engine/match.js::mapFeaturesToRig`. No stem separation.
- **Full mix:** the interface decodes the file, `src/engine/excerpt.js` picks at most 30 s and makes a WAV, `src/engine/extract.js::separateMix` separates the guitar stem; then the same measuring and matching runs. `src/catalog/palette-data.js` holds the candidate sounds, `src/catalog/palette.js` builds the editable rig.
- The flow is in `src/state/reference.js`. Closing the window does not stop the analysis; the result is kept until a new file, source type or measurement. `cancelReference` ignores a late reply and aborts the `separateMix` signal: on native, `releaseAnalyzer` ends the process at once; in browser development the request is cut but the helper finishes its current job. Cancelling during the synchronous `measure` takes effect when that step ends.
- The "Why these settings?" rows are written by `src/state/reasons.js::suggestionReasons` from the rig with locks applied. If a `mapFeaturesToRig` reason changes, update its row: never show an unmeasured value as measured (`tests/reasons.test.js`).
- Calculating and applying a suggestion are separate. Follow `applyMapped` / `applyDescribed` and `pushPreset`. Cancelling or an error must not change the current tone.

## Measuring and matching

- `measure` runs synchronously on the UI thread with bounded cost: the most active window of ≤30 s, at most 48 kHz (higher rates are reduced by an integer factor with an 8th-order Butterworth, window only). Frames 35 dB below the active level (p95) are left out of spectrum, crest and clip.
- The output keeps the old fields (`crestDb`, `bands`, `delayLagMs`, `reverbAmount` …; `ReferenceSpectrum.jsx` relies on them) and adds: `spectrum` (1/3 octave from 63 Hz to 12.7 kHz, deviation from a guitar template, zero mean over 100 Hz–5 kHz; `null` above Nyquist), `flatnessDb` (local flatness: how far the gaps between harmonics fill), `hfRatioDb` (2–6 kHz / 100–700 Hz), `waveCrestDb`, `delayRepeatRatio`, `delayFeedback`, `reverbDecaySec`, `activeSec`. `bands` is derived from this template deviation.
- `crestDb` = p95 peak / gated RMS of the gated frames; it falls as gain rises. In a stereo file whose right channel is out of phase (`correlation < -0.5`) the right channel is flipped, otherwise the mono sum would cancel.
- Delay: a weaker copy at the same interval in the envelope, with no louder new note on that grid (half of the notes, or at least 6 pairs and 20%); then a scaled copy is confirmed in the waveform at the best 10 intervals (±1 ms: the default wow shifts it by ±0.5 ms). If the mono sum has no echo, L and R of a stereo file are tried separately: the stereo delay in `Chain.h` puts the right tap about 6 ms later and the mono sum splits every repeat in two. Even eighth notes or replayed notes must not trigger it. Most echoes under a sounding note are missed (table below).
- Reverb is measured only from the tail left after a note is cut (a fast fall, no bounce); ringing notes are not evidence. A tail above -14 dB that hardly decays counts as a sounding note. At least 3 events are needed, with full weight after 6. Without evidence `reverbAmount = 0`.
- **Choosing a preset** (`src/engine/voicing.js::chooseVoicing`): the measurement (`toneVector.js`: 21 level-free 1/3-octave bands, 79 Hz–8 kHz, plus crest, wave crest, flatness, HF ratio) is compared with each preset's signature in `src/catalog/toneSignatures.js`. The distance is weighted by how much one preset varies between performances and by an unknown guitar's smooth colour difference. If the preset's own amp does not explain the sound, one of six channel/gain options and the tone knobs change; if it does, no knob is touched.
- **Without evidence the preset value stays:** cabinet, high/low cut, drive, compressor, gate and chorus are not measured. Delay and reverb are the exception: unheard means off, because a wrong echo misleads more than a missing one, and "Why these settings?" says it could not be measured. Delay needs a confirmed echo; reverb needs at least 3 cut notes and a tail above −40 dB.
- **Bright source:** a guitar without magnetic pickups (acoustic, piezo) is treated as a second type of guitar; its treble does not count as distortion.
- **No confidence is shown** (`confidence: "unrated"`): outside factory sounds, distance to the nearest signature did not predict whether the channel was right.
- The tone knobs are fitted with `stackDb`, a JS copy of the `Chain.h::processAmp` tone stack (180/1250/4200 Hz one-pole, 3300 Hz presence, `eqDb = (knob-50)*0.2`), and pulled towards the preset. If the C++ tone stack changes, update `stackDb`.
- The reference's loudness does not set the rig's level. The only entry for level balance is `match.js::applyLevelCompensation(rig, base)`: it sets amp Master from the matched factory base with `levelModel.js::levelCompensatedMaster`, so the suggestion stays at the calibrated factory level (`tests/match.test.js`).

## Tone test (closed loop)

Known rig → real `Chain.h` → `measure` → `mapFeaturesToRig` → render again → 1/3-octave difference (level removed) and crest difference. It needs CMake and a C++ compiler; temporary files go to `engine/build-tone` (change with `EPIKTONE_TONE_WORK`).

```powershell
node scripts/tone/bench.mjs run --set tune --label trial      # look at this while tuning
node scripts/tone/bench.mjs run --set held --label after      # final check only
node scripts/tone/bench.mjs run --set held --label before --src <old checkout>/src
node scripts/tone/bench.mjs report before after
node scripts/tone/signatures.mjs                              # regenerate signatures (~6 min)
node scripts/tone/fixtures.mjs                                # regenerate the npm test samples
```

`tests/tone-signatures.test.js` fails when `Chain.h`, the factory cabinets, `palette-data.js` or `measure.js` change: regenerate the signatures. Do not tune by looking at the `held` set; it holds other riffs and rigs of the `pluck` family, and the `modal` and `acoustic` guitars that tuning never uses. A long measurement resumes with `--resume yes`.

Latest result (`held`, seeds 9101 and 9102; 9103 not run yet; old matcher → current one, both with the same engine). "Error" is the mean 1/3-octave difference in dB:

| Guitar, sound | Samples | Error | Error of the chosen preset | Error with another guitar and riff | Right channel | Clean → Lead |
|---|---|---|---|---|---|---|
| pluck, factory | 168 | 2.40 → 1.12 | 2.34 → 0.85 | 2.95 → 1.88 | 68% → 90% | 0% → 0% |
| pluck, random | 240 | 2.70 → 2.39 | 2.79 → 2.60 | 3.28 → 2.76 | 46% → 55% | 0% → 4% |
| bright, factory | 168 | 4.68 → 2.26 | 2.62 → 2.05 | 4.66 → 2.51 | 64% → 56% | 0% → 0% |
| bright, random | 240 | 5.50 → 3.12 | 3.25 → 3.28 | 5.47 → 3.22 | 33% → 50% | 0% → 26% |
| modal, factory | 168 | 2.85 → 1.55 | 2.56 → 1.21 | 3.10 → 2.49 | 68% → 83% | 0% → 0% |
| modal, random | 240 | 3.25 → 2.69 | 3.33 → 2.90 | 3.38 → 3.19 | 46% → 52% | 0% → 1% |
| acoustic, factory | 168 | 3.58 → 2.44 | 3.34 → 2.27 | 3.66 → 2.85 | 65% → 40% | 0% → 19% |
| acoustic, random | 240 | 3.55 → 2.88 | 3.75 → 2.89 | 3.67 → 3.24 | 43% → 39% | 0% → 45% |

- In "factory" rows the right answer is one of the candidate presets; real recordings are closer to the "random" rows. `modal` and `acoustic` were never used for tuning.
- **Known gap:** a clean, acoustic-like source is still often read as Lead. Lead is not chosen when the crest factor is above 12 dB or the recording is limited; an acoustic with a strong body can stay below that.
- Unheard delay and reverb are off. About 88% of reverb and 90% of delay is missed; false switch-ons are 4% and 1%. That is why, for factory sounds, the suggestion's error is larger than its own preset's.
- The signals are synthetic. This is no evidence of accuracy on a real guitar, a miked amp or a mix.

## Play the same riff

**Status:** Interface and state (`src/state/riff.js`, `src/components/RiffPanel.jsx`), native end (`engine/src/Riff.cpp`) and matcher (`src/engine/riffMatch.js`) are ready; measured only with a synthetic guitar. Without `epiktoneHost.riff` the feature is hidden. The browser only says that the app is needed.

**Flow:** measured suggestion → the user presses **Record the riff** → dry DI → the same take runs offline through the suggested tone → the remaining spectral difference becomes a bounded EQ → the EQ is added to the cabinet IR → verified by rendering again → the user hears Before/After while playing live → keeps it or cancels.

### Native end

`epiktoneHost.riff(request)` → Promise. The events are `riff` → `riffResult`, matched by `token` like `preset`. Errors return `{ error }`. The work never holds up the audio or message thread.

- `{action:"start", maxSeconds:20}` → `{takeId}`. The buffer is allocated in advance on the control side; the audio thread only copies and writes an atomic counter. Source: mono DI after `Chain::selectInput`, before input gain. One recording at a time; a new `start` deletes a finished old take. If the Standalone stream is unapproved or silent: `riffInput`; the protection is never relaxed. Other errors: `riffBusy`, `riffMemory`.
- `{action:"stop", takeId}` → `{takeId, sampleRate, durationSec, peakDb, activeDb, noiseDb, clipRatio}`. Over the RMS of 50 ms frames `activeDb` is the 95th and `noiseDb` the 5th percentile; `clipRatio` = share of samples with |x| ≥ 0.999. Also works after the buffer is full.
- `{action:"render", takeId, state}` → `{wavUrl}`, read with `hostAudio(wavUrl)` ([audio bytes](bridge.md#audio-bytes)). `discard`, a new take and closing the editor delete an unread render. `state` is the same JSON as `pushState` (`hostState`). A separate, reset `Chain` + cabinet filter runs at the take's rate; live sound, meters and `savedState` do not change. `tunerMuted`/`outputMuted` are ignored, `bypass` applies (that is how the dry copy is made). The output is an (L+R)/2 mono 32-bit float WAV, as long as the take, with the gate latency removed, reduced to 48/44.1 kHz above 48 kHz. Errors: `riffTake`, `riffRender`.
- `{action:"correct", irId, sampleRate, fir, name}` → `{irId, name}`. The new `ir_user_<uuid>` = base IR * `fir`. Error: `riffCabinet`.
- `{action:"discard", takeId}` → `{}`. Stops and deletes the take; repeating it is harmless.
- While recording, `hostMeters.riff = {takeId, state:"recording"|"full"|"aborted", reason?, seconds, peakDb, clipped}`. `full`: time ran out, recording stopped, data kept. `aborted`: data deleted; `reason` = `device` (rate, device, `prepareToPlay`, `releaseResources`, offline DAW render) or `hidden` (editor or host window hidden or minimised for over 250 ms; being covered or on another virtual desktop does not count: `isOnScreen`). `aborted` is reported until the next `start`.
- No recording without a visible indicator: if the editor is hidden or closed, native stops and deletes by itself. The DI is never written to disk, logs, a preset or project state.

### Joining the cabinet, and level

- `fir` is minimum phase. The base is `factoryImpulse` for a factory cabinet; for a user WAV it is the part the engine hears (leading silence trimmed, converted to the take's rate, two channels if stereo). The result is at most 8192 samples, 32-bit float: about 64 KiB in stereo, far below the 2 MiB limit. With Hi-Res off the engine uses the first 2048 samples; the EQ must hold at that length too.
- Rig field `irVoice`: the base factory id, or `"neutral"` (the base is a user WAV). With it the engine keeps the factory cabinet's body/mid/air/reflection character; without it a user WAV is neutral as before. Invariant: a flat EQ gives the same sound apart from level. `ensureRigDefaults` deletes an invalid field or one left on a factory cabinet.
- The EQ is at most ±6 dB per band. A locked cabinet that carries `irVoice` is not corrected again (`riffMatched`), or the limit would add up. If the cabinet is not locked, each attempt starts from the uncorrected suggestion.
- If the cabinet is locked it is the base, and the user is told the correction was added on top. Level is matched through `cab.level` using `compareRiff.levelDb`, including the engine's IR normalisation; if a lock or the −18…+6 dB limit is in the way, a note is shown.

### Matcher (`src/engine/riffMatch.js`)

Audio inputs have the shape of an AudioBuffer and may differ in rate.

- `matchRiff({reference, dry, wet, firRate})` → `{verdict:"same"|"unsure"|"different", similarity, errorDb, gainsDb:[{hz, db}], fir}`. `similarity` is 0–1, tolerant of tempo and start offset, independent of level. `gainsDb` is ±6 dB, and 0 in bands with no evidence in the reference. `fir` is a `Float32Array`, minimum phase, at `firRate`, at most 16384 samples.
- `compareRiff({reference, before, after})` → `{beforeDb, afterDb, levelDb}`, the same level-independent measure as `errorDb`. `levelDb` is the gain that brings `after` to the loudness of `before`.
- Long work lets the interface breathe.
- **Verdict:** the semitone picture of every 85 ms frame (level against its neighbours, so little influence from tone) is searched in the reference with flexible time (half to double tempo, tempo changes penalised). For `same` the fit must be close and also clearly better than a shuffled order of the same notes. A riff that stays on one chord or note is therefore `unsure`. Calling a wrong riff `same` is worse than asking once more; do not loosen the limits.
- **EQ:** spectra come only from matched frames; with no match, all active frames of both recordings are used. The filter has 2048 samples.
- Measuring: `node scripts/tone/riffs.mjs run --set tune|held --label <name>` and `report <name>`; unit test `tests/riff-match.test.js`.
- **Result** (`held`, 54 riffs, real `Chain.h`, synthetic guitar; a different guitar plays the suggestion in each take): none of 504 wrong riffs was called `same` (34 `unsure`, 470 `different`; 216 had the same key and tempo). Of 1512 right takes 754 were `same`, 669 `unsure`, 89 (6%) `different`. Most false rejections are staccato playing whose gaps are filled by reverb.

| Right take | Samples | The played riff, dB | Another riff, dB |
|---|---|---|---|
| all | 1512 | 3.04 → 1.34 | 2.82 → 1.56 |
| weak drum/bass residue in the reference | 108 | 2.93 → 1.74 | 2.82 → 1.78 |
| loud drums in the reference | 108 | 2.93 → 2.97 | 2.82 → 2.98 |
| played with another type of guitar | 108 | 3.99 → 1.51 | 2.82 → 3.15 |
| 96 kHz file | 108 | 2.95 → 1.07 | 2.82 → 1.22 |

- With loud drums in the reference the EQ does not help: separate the guitar first through the full mix path. The EQ fits the guitar that played the riff and does not hold for another one.

### Bad takes, errors and undo

- Under 3 s `riffShort`; `activeDb` ≤ −55 `riffSilent`; `clipRatio` > 0.0005 `riffClipped`: matching does not start. Light clipping and `activeDb − noiseDb` < 15 dB only give a note.
- `different`: the user records again or explicitly continues. `unsure`: a note. If the verified gain is under 0.2 dB, `riffNoGain`; no tone is suggested.
- The comparison goes to the live engine through `preview.setRig` and is not written to the A/B slots. Cancelling or closing the window publishes the slot's tone again. If the editor is destroyed during a comparison, the host keeps the last tone heard. **Keep this tone** enters the normal undo list through `pushPreset`.
- The take is deleted before the comparison, on error and on cancel. Only the rig and the cabinet WAV last; presets and DAW projects use the existing `ir_user_` path.

**Verify:** `node --test tests/riff.test.js` uses a fake host and a fake matcher; it is no evidence for recording, rendering or tone accuracy.

## Local helper

- **Choosing the excerpt:** `pickExcerpt` uses the same `activeWindow` function and 30 s limit as `measure`, but scores the *sustained* level between 200 Hz and 3 kHz in the mix (a 450 ms median removes drum hits). Limit: it cannot tell a guitar from vocals or keyboards. In a song where the guitar plays alone in a quiet part it may pick another part; then the file has to be shortened. Choosing and writing the WAV work in pieces and do not freeze the interface on a long song; if cancelled meanwhile, the analyzer never starts.
- **Process:** Every editor has its own `engine/src/AnalyzerHost.cpp` object, and every object its own process and random port; windows do not stop each other's work. The process is in a Windows job object, so it also ends when the editor closes or the app crashes. Its output is read continuously, because an unread pipe blocks the process. Reading ends with the process, not the pipe: another process the DAW starts at the same moment may inherit the pipe and keep it open. Requests go to the helper over a plain socket (`post`); WinINet cannot be interrupted and repeats a broken request. `start`, `extract` and `install` run on a worker thread; `begin`/`stop` cancel old work by invalidating its `ticket`.
- **`extractor/extract_tone.py`:** Writes its port and a token made anew at each start only to its own stdout (`EPIKTONE-READY`). Every request is checked for `Host`, `Origin` and `X-Epiktone-Token`; there is no CORS header; only an `audio/wav` body is accepted. **Do not add a request that takes a file path:** it would let any web page read local files. The helper writes no audio to disk. `htdemucs_6s`, `shifts=1`. A stem 24 dB below the mix is `stem-weak`; on `stem-weak` / `stem-missing` do not treat the whole mix as guitar.
- **Browser development:** `python extractor/extract_tone.py --dev` writes port and token to `node_modules/.epiktone-analyzer.json`; `vite.config.js` forwards `/analyzer` requests.
- **Install:** `extractor/setup_analyzer.ps1` checks free space and installs the official Python 3.12 package with a pinned SHA-256, the exact versions in `requirements.txt` and the model weights into `analyzer-runtime.new`; only at the end does it replace `analyzer-runtime`. Temporary files are in that folder too. Cancelling or an error does not break a working install; if killed in the last step, the remaining `analyzer-runtime.old` is used and restored by the next install. `AnalyzerHost::findPython` looks in `analyzer/runtime` (in the package), `%LOCALAPPDATA%\Epiktone\analyzer-runtime`, the old `analyzer-venv`, then Python on PATH (not the Store alias). The script is always the version shipped with the app. The license note next to the Install button (`ref.installLicense`) must stay visible before installing. After changing pinned versions, try a real separation. Never send user audio to an outside service.

**Verify:** `EpiktoneAnalyzerSmoke` for the process and install flow, `python -m unittest discover -s extractor` for server security, `tests/excerpt.test.js` for the excerpt. `node --test tests/measure.test.js tests/match.test.js` guards the thresholds with synthetic signals (tanh drive, limiter, echo, noise tail); it is no evidence of accuracy on a real song. Compare features and chosen parameters on the same input. Cover positive and negative text in both languages, short/silent audio, and the no-helper, cancel, weak-stem and successful-mix flows separately. The [standard tests](checks.md) do not prove that the real model runs or that tones are similar.
