# Standalone audio devices

**Scope:** Standalone owns the driver and the physical input and output. In VST3 the DAW does; do not add device selection or ASIO start-up to the plugin.

## Where to start

- `engine/CMakeLists.txt`: `EPIKTONE_ASIO` applies to the Windows Standalone and `EpiktoneAudioSmoke` targets. ASIO support being compiled in does not mean a vendor driver is installed.
- `engine/src/HostHooks.h` → `DeviceSession`; `engine/src/StandaloneHooks.cpp` → `createDeviceSession`; `engine/src/StandaloneAudio.cpp` → `handle`. Epiktone and Options → Audio/MIDI Settings share one device manager.
- `src/components/AudioModal.jsx` → `src/hooks/useEpiktone.js::audioCommand` → [bridge](bridge.md) → `src/state/audioDevice.js::receiveDevice`. `audioDraft` is the request, `device` the running settings, `deviceList` the capabilities.

## Commands and safety

- `list` scans; `connect` selects driver, input and output; `apply` sets `sr`, `buf`, `inMask`, `outMask` on the connected device. Masks are binary **text**; do not reduce them to 32 channels with JS bit operations. `10` is the second channel, `1100` the third and fourth.
- `status` is the short reply. `drivers` in a full reply ends the waiting state and pulls the draft to the real settings. Ordinary telemetry must not overwrite an unsaved choice.
- `prepareToPlay` / `releaseResources` cancel the stream approval. `processBlock` silences an unapproved Standalone stream from its first block. Only the stream number that was checked can be approved. The change listener and timer do not depend on the editor.
- Do not treat an open, valid user choice as a disconnect. The stored XML is compared with the real route. An automatic fallback route must not overwrite the preference. A new input must start silent. When `monitor` turns on, driver, devices and masks must match; an old command must not open a new microphone. While the input is muted, `AudioModal.jsx` shows a feedback warning above the "Enable input" button, and `ChainStrip.jsx` shows a hint that opens the audio window (Standalone with a device online only). Neither may turn the input on.
- After Epiktone's `panel` command, the rate and buffer request is cleared when the device reopens. Read the driver's real values and keep the channel choice. Test the fallback and the mute on failure.
- `test` is the device manager's own test tone. Do not rely on the main chain's level. `reportedLatency` is an **estimate** from the driver's input + output + DSP samples, not a round-trip measurement.
- Only one Standalone runs: the settings file is shared and the last one closed writes it. A second launch brings the running window forward and exits before JUCE and the audio device start (`StandaloneHooks.cpp` → `keepOneInstance`). `EPIKTONE_STANDALONE_QA` builds and VST3 are exempt.

**Verify:** `tests/audioDevice.test.js` and [Audio](checks.md). After the simulation, a low-level [manual check](../MANUAL_QA.md) with a physical interface is needed. Do not change the user's audio device or play a test tone on your own.
