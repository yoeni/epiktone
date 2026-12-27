# Changing a control from end to end

**Classify it first:** a visual preference, a sound parameter, or a command for the whole rig? Working only in `src/pedals/` adds nothing to the native sound.

## Example: `reverb.mod`

1. `src/pedals/reverb.js`: look at `mod` in `layout` and at `params`. Either define a key in `params` and name it in `layout`, or put it in `layout` as an object. Do not define it twice. State unit, range, step and `def`.
2. `src/pedals/index.js` adds nested definitions and hidden mode/switch parameters to `PEDALS`. `src/pedals/moduleSpecs.js` derives the visible knobs. Update the English and Turkish labels and any pedal texts.
3. `src/engine/rig.js` → `ensureRigDefaults`, `quantize`, `clampRig`: decide how an old save without the field sounds. Add special values to the tones in `src/catalog/palette-data.js` only if needed.
4. `src/hooks/useEpiktone.js` → `setParam` / `commitEdit`: keep locks, the changed mark, publishing and redrawing. `values.reverb.mod` crosses the [bridge](bridge.md) with the other `values`. An ordinary knob needs no new IPC event.
5. `engine/src/PluginProcessor.cpp` → `readState`: JS key `mod` → `ChainState::revMod`. `engine/src/Chain.h` → `processReverb` must really use it. Compare native default, scale and limits with JS.
6. `tests/rig.test.js` for the schema and old saves; `engine/src/chain_smoke.cpp` for the sound difference and the module switched off; if needed `engine/src/processor_smoke.cpp` for JSON → DSP → restore. [Commands](checks.md).

## Exceptions

- `enabled[id]` switches a module on. `values[id].mode` is usually a number. `ampChannel`, `tight`, `bright`, `phaseInvert`, `delaySync` are top-level fields. For a new top-level sound field also check `pushNativeState`, `readState`, `storedPreset` and `restoreHostState`.
- `null` in `switches` is an editor preference. Keep it in `uiModules`; do not publish it as a sound parameter. `inTrim` and `outGain` follow the [A/B rules](state.md).
- Fixed module id order: `gate`, `comp`, `drive`, `amp`, `cab`, `chorus`, `delay`, `reverb`. The user's `chainOrder` is the processing order; it does not change stored ids.
- Adding a module is a schema change. Handle `PEDALS`, `normalizeChainOrder`, `moduleIndexForId`, `kNumModules`, `ChainState::order`, `Chain::process`, `resetModule` and `PresetLibrary.cpp::validRig` together, and design a transition that still accepts old eight-module saves.
