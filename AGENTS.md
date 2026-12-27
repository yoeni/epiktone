# Epiktone: start here for development

A Windows guitar processor. The products are **Standalone** and **VST3**; both use the same C++ audio engine and embedded React interface. The browser is a development preview, and what you hear there does not test the product's DSP.

## Read by task

Open only the guide for your task, and a second one if you cross a boundary. Paths are relative to the repository root.

- Audio, gain, aliasing, routing, cabinet IR, tuner, latency → [DSP](docs/agents/dsp.md)
- Pedal, knob, switch, mode, new parameter → [Adding a parameter](docs/agents/parameters.md)
- WebView, IPC, hostMeters, editor start, DAW restore → [Host bridge](docs/agents/bridge.md)
- Presets, saving, A/B, locks, WAV storage, compatibility → [State and storage](docs/agents/state.md)
- ASIO, WASAPI, input, channels, buffer, monitoring → [Standalone audio](docs/agents/devices.md)
- Look, interaction, scale, translation → [Interface](docs/agents/ui.md)
- Reference, Describe, Extract, Demucs, tone matching → [Analysis](docs/agents/analysis.md)
- Building, packaging, choosing tests, release checks → [Checks](docs/agents/checks.md)
- Known limits → [README](README.md#status-and-known-limits)

## Fixed boundaries

1. The real sound comes from `engine/src/PluginProcessor.cpp` and `engine/src/Chain.h`. `src/engine/preview.js` also passes native state on; changing a JS effect does not change the C++ sound.
2. `processBlock` and everything it calls: no allocation or freeing, no waiting locks, files, logs, network, UI or process starts. Audio must stay correct and safe with the editor closed.
3. In VST3 the DAW owns the audio device. Never disable the Standalone input protection or mute, not even temporarily.
4. Keep old presets and DAW sessions working. If a parameter's id, unit, order or default changes, test old input and reloading.
5. Confirm current behaviour from the source and the tests. Suggestions in documents are not user requests.

## Workflow

- Start with `git status --short` and the symbols involved. Keep the user's changes. `dist/`, `engine/build/`, `node_modules/` and `__pycache__/` are not sources.
- Reproduce a bug first where possible. Stay in the requested scope; when a contract changes, update its guide and regression test too. General rules live here, details in one guide only.
- Code comments and documents are in English. The interface has English and Turkish texts.
- Run the relevant tests. Report build, simulated device, real hardware and DAW results separately, and never count a check you did not run. Read the [manual checklist](docs/MANUAL_QA.md) before using a real device.
