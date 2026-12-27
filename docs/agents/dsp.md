# Native DSP and signal path

**Start:** `engine/src/PluginProcessor.cpp` → `processBlock`; `engine/src/Chain.h` → `processGuitarStereo`, `Chain::process`. If a parameter seems not to reach C++, follow the [parameter path](parameters.md) first.

## Where the signal goes

- `prepareToPlay` prepares rate, block capacity, delay lines and convolution. `processBlock` splits longer blocks than expected using capacity allocated in advance. Do not assume a fixed 48 kHz or 128 samples.
- If a Standalone stream is not approved, the block is cleared. This check belongs to the [device session](devices.md); effect bypass cannot skip it.
- `Chain::selectInput` picks one source for the guitar. It looks at slow envelopes: the other input's hum does not replace a fading note, and an equal-level stereo recording does not switch channels. Changes crossfade over 5 ms. This is not independent stereo input processing.
- Supported layouts: mono→mono, mono→stereo, stereo→stereo. `sanitise` cleans non-finite or extreme input samples; if NaN still appears at the chain output, the block is silenced and `reset` is called.
- The dry signal for the tuner is taken before the effects. The processed input is spread to two channels; do not copy stereo effect outputs back to mono. Chain bypass keeps the original L/R of a two-channel input.
- `Chain::process`: input trim → active modules (`liveOrder`) → output gain → `limit`. `outputMuted` and `tunerMuted` ask for silence even in bypass, act at once and clear memory. If the active amp has Master=0, the output is silent except in bypass. The memory of a module that was switched off is cleared by `resetModule` when its fade ends; do not assume an unbroken effect tail.
- Host bypass (`processBlockBypassed`) takes the same path and keeps the reported latency. The host's `reset()` reaches the audio thread through a flag. `tailSeconds` calculates the tail from the settings; Freeze and near-endless repeats are capped at 30 seconds.

## The audio thread

- `applyState` prepares a new `ChainState` and, if needed, a cabinet filter on the control side. `processBlock` takes it only with `ScopedTryLockType`; if the lock is not free it continues with the previous `audioState`. Do not add a wait or retry loop.
- Swapping `stagedCabinet` / `activeCabinet` / `fadingCabinet` prevents an old filter from being destroyed on the audio thread. A new filter is not installed until `cabinetBusy()` ends, or the playing filter would be deleted. Convolution runs in pieces of at most 256 samples, because JUCE allocates for large FFTs. WAV decoding, FFT preparation and object deletion do not happen here.
- `publishTuner` writes samples to a ring. `copyTunerFrame` and `detectPitch` find the frequency off the audio thread. `createPitchTracker` / `targetReading` in `src/engine/tuner.js` handle string, stability and cents.
- `Riff` (`engine/src/Riff.cpp`) records the dry input after `selectInput`: `capture` only copies into a buffer allocated in advance. The control side takes the recording back with `detach`; the buffer is not deleted until the `inside` flag drops. Rendering and cabinet correction run on one worker thread with a separate `Chain`. If you add a new silent exit to the audio path, call `interrupt`.

## Limits of the sound

- `processAmp`: gain, `tanh` and filters for Clean/Crunch/Lead. `processDrive`: saturation or clipping by mode. `ampModelId` is a palette id; it does not select separately measured amp models. Only the nonlinear curve runs inside `oversample`: 4x below 88.2 kHz, 2x above. Filters and the amp tone stage run at the base rate; `src/engine/match.js` mirrors them. If you change the curve, compare the `aliasChecks` results.
- `engine/src/CabinetIR.cpp`: `factoryImpulse` is synthetic; a user WAV is real convolution. `processCab` adds microphone, room and mix character. The Normal / Hi-Res target is 2048 / 8192 samples; Hi-Res is not oversampling. Short IRs can sound the same in both.
- `irVoice` (`cabVoice`): a corrected user cabinet keeps the body/mid/air character of the factory cabinet it is based on. If the field is missing or unknown, the user IR is neutral.
- Transitions: In/Out are smoothed by `Ramp`; each module's gain, mix, filter coefficients and mode weights by `Knobs` (7 ms; delay times 28 ms). They land exactly on the target, so a steady sound equals the unsmoothed calculation. Bypass and module on/off crossfade over 10 ms, cabinet and Hi-Res over 30 ms; module order changes inside a short 10 ms dip. The first block after `prepare`, `reset` and mute starts at the target. Add a new parameter to the module's `Knobs` array and a line to `clickChecks`.
- Factory level calibration: with the nominal DI (a synthetic Karplus-Strong guitar, peak -6 dBFS) factory presets are set to about **-23 LUFS** (BS.1770, stereo) using only `values.amp.master` (to cut, at least 20) and `values.cab.level` (up to +6 to boost, negative for heavy cuts). Factory `macros.outGain` always stays at 0 dB. Clean presets scale with the input, saturated ones less; at ±6 dB DI the spread grows to about 3–5 LU. The measure has not been confirmed by ear.
- To calibrate again after `palette-data.js` changes: generate `engine/src/factory_presets.inc` with `node scripts/calibrate-levels.mjs` (`tests/level.test.js` checks they match), build `EpiktoneProcessorSmoke`, and get the table with `EpiktoneProcessorSmoke.exe --levels` (-6 dB / nominal / +6 dB DI). `--levels states.json` runs the same measurement on a given array of native states. A normal smoke run returns 12 if the nominal spread exceeds 3 LU. `src/engine/levelModel.js` is an approximate model fitted to these measurements; it suggests Master compensation for an edited rig.
- Latency: `latencySamples` = Drive and Amp oversamplers (2 × 19 samples at 48 kHz, 2 × 15 at 96 kHz; fixed even when off or bypassed) + `round(rate × 0.003)` only while gate and lookahead are on and bypass is off. A module that is off, Drive's clean share and the dry path are delayed equally (`align`, `thru`, `hostDelay`). Change it together with the host notification in `prepareToPlay` and `applyState`.

**Evidence:** Run the [Chain and Processor](checks.md) tests. For a new effect add checks for bypass, silence, extreme values, changing block sizes and L/R. Compare tones with the same dry DI at equal perceived loudness; an RMS difference alone says nothing about quality.
