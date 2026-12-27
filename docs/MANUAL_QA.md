# Epiktone: short acceptance round

The targets are Standalone and VST3. In each environment note the version, sample rate, buffer, input channel and findings. Start with a low monitor level. In Standalone choose the device in Audio; in VST3 send a clean DI to the DAW track.

## Windows Standalone: audio

- [ ] Start on headphones at a low level. Without an ASIO driver, WASAPI must work. For ASIO install the vendor driver, then Rescan → ASIO → your interface → Connect. Try a single ASIO device and separate WASAPI input/output choices.
- [ ] Plug the guitar into the second input. Choose Input 2 and an output pair, set a supported rate and buffer, Apply. The input level and bottom bar must show the active settings. The output test button bypasses the main volume; turn the hardware level down first.
- [ ] In the ASIO control panel go from 48 kHz / 64 samples to 96 kHz / 128 (if supported). Close the panel and restart the app; rate, buffer and channels must be kept. If the driver reports latency, Lookahead on/off must differ by 3 ms. The number shown is not a physical round-trip measurement.
- [ ] Choose another interface in Options → Audio/MIDI Settings. Rescan in the app's Audio panel; the choice must not change. Confirm the source of the new input before turning monitoring on.
- [ ] With the speakers off, minimise the window and unplug the external interface. The new input must stay unmonitored. Close the app, plug the interface in and reopen; the preferred interface must return.
- [ ] If switching to a device in use fails, the old settings must stay. Unplug the interface and open the app; if there is a default WASAPI output, the input must start silent. Check the input source, then turn monitoring on.
- [ ] VST3 must have no device panel. The DAW manages interface and buffer.
- [ ] Play for 15 minutes on a supported ASIO interface at 48 kHz / 128 samples with the full chain and Hi-Res on. There must be no dropouts or driver errors. Try 64 samples separately.

## Preset library

- [ ] With the output off, load two presets with −18 dB output in A and +10 dB in B. Return to A, save and reload. Each gain must stay in its slot; after copying A→B, changing B must not affect A.
- [ ] In Standalone change the gain of a factory tone. Save it under a name with non-ASCII letters through Save → Save as. The factory tone must not change. An `.epiktone` file must appear in `%APPDATA%\Epiktone\Presets`.
- [ ] Choose a WAV IR, change the chain and press Save. Close the app normally, move the test copy of the source WAV and reopen. The last tone, name, cabinet and settings must return. The record must appear once in the user section.
- [ ] In VST3 open the list and load the same tone. Save the project. Change and save that preset in Standalone. When the DAW project opens, its sound must be kept and the current version must be selectable from the list.
- [ ] With Presets ⋯ rename, export, confirm deleting **only the test preset**, and import the exported file. Cancelling or an invalid file must not lose the active tone.
- [ ] Change the same preset in two open instances. The first save must succeed and the second show a conflict warning. After reopening the list, the old sound must be kept as a draft.

## Tuner and output

- [ ] A new session must have AUTO selected. Play the open strings one by one, muting the others each time. E2 and E4 must be marked as different strings. The target must not flicker on the border between two strings. At 440 Hz it must show A4 and about 0 ct with no string marked.
- [ ] On native, without microphone permission, try the right and left inputs separately. Play E2, A2, D3, G3, B3, E4 and 440 Hz at 44.1/48/96 kHz. 440 Hz must show A4; with A2 as target it must be +2400 ct and not lock.
- [ ] Choose A2 and play 110 Hz and ±15 ct. The needle and dots must move the right way and lock within ±8 ct. Hold the sound and choose D3: target and deviation must change at once. AUTO must bring A2 back. Stopping the signal must clear the reading.
- [ ] Try tuner mute and main mute separately, also in dry bypass. Both outputs must be silent and the tuner must work. Closing the tuner panel must lift only the tuner mute.

## Two minutes for each pedal

In the first minute compare the modes, the two flags and the controls below. In the second, lock a knob, save/load a preset, copy A→B, change B and return to A. Check bypass and reset. Do not expect items marked as preview to change the sound.

- [ ] Gate: short and long notes on both sides of the threshold, Hold, Hysteresis and Range. OPEN/ATTEN, GATING and the LED must change together.
- [ ] Gate Lookahead: at 48 kHz the latency reported to the DAW must be 182 samples with the gate on, and 38 with the gate off or the chain bypassed. Record the first pick attack and check latency compensation. The tuner input must not be delayed.
- [ ] Comp: high input, low threshold; change Release and Mix. GR must show the same step in both places and return to zero in bypass.
- [ ] Drive: Mid Hump, Clean Mix, Fat and Hi-Volt; compare the dry and processed ends.
- [ ] Amp: Clean/Crunch/Lead, Tight and Bright; check Master against OUT, and dry bypass.
- [ ] Cab: A/B capsules, blend, Dual/Solo, phase, dB, Room in Room Air, and IR Mix; nothing may change while locked.
- [ ] Load WAV IR: try mono and stereo files. After cancelling, a broken file, a silent WAV or one over 2 MiB, the previous choice must stay. At 48 kHz compare Normal and Hi-Res with a WAV that has a reflection at 62.5 ms (2048/8192 samples). Short IRs may stay the same.
- [ ] Save a DAW project with a loaded WAV and Hi-Res. Move the test file, reopen the project and confirm the same cabinet returns. Change the sample rate and check pitch and reflection time again.
- [ ] Chorus: Rate, Depth, Tone, Pre-delay and stereo width.
- [ ] Delay: four hits 500 ms apart; straight 500 ms, dotted 375 ms. Both LEDs must light together. Try Feedback, Wow, Stereo and Ducking.
- [ ] Reverb: short impulse, long decay, Low Cut, Mod, Pre-HPF and Freeze. No unwanted endless sound after bypass.

## Regression

- [ ] Reorder the chain; signal-hot must go out in silence. Clip must stay after a peak and clear when clicked. With real audio present, the DI simulation must not change the meters.
- [ ] Invalid WAV, no MIDI device, file measurement and cancelling; the active rig must not change after an error.
- [ ] Save a DAW project, close/open the editor and reload the project; compare the last sound and the panel values. Try EN/TR, 70–125% scale and the context menu.
- [ ] In a real DAW: export with a long effect tail, close a project after only changing the tone (it must warn), and check latency compensation.

## Package and clean machine

Use the `release/` outputs on a Windows 10/11 x64 machine without development tools, or a clean virtual machine.

- [ ] Without the VC++ Redistributable, extract the Standalone zip and run `Epiktone\Epiktone.exe`. There must be no "MSVCP140/VCRUNTIME140 not found" error, and the interface must open.
- [ ] It must open through "More info → Run anyway" in the SmartScreen warning. Note the text and the publisher line.
- [ ] Rename the `ui\` folder temporarily: the app must show an empty or incomplete interface without crashing. Restore the name.
- [ ] Install Standalone only, VST3 only, and both. The Start menu shortcut, optional desktop icon and `C:\Program Files\Common Files\VST3\Epiktone.vst3` must match the choice.
- [ ] On a machine without the WebView2 Runtime, setup must offer to open the download page. The interface must open once it is installed.
- [ ] Rescan plugins in the DAW; Epiktone must appear, the editor must open, and saving/opening a project must keep the sound.
- [ ] Install in English and in Turkish. Setup and uninstall must show only the chosen language.
- [ ] Save a preset, install the separator, then uninstall and answer **No** to the separator question. `%APPDATA%\Epiktone\Presets` and `%LOCALAPPDATA%\Epiktone\analyzer-runtime` must stay, `%TEMP%\Epiktone` must be gone, and the preset folder must be shown. After reinstalling, the preset must be listed and measuring must not ask to install again.
- [ ] Uninstall again and answer **Yes** (the default). The `analyzer-*` folders must be gone and the presets must stay.
- [ ] Uninstall with `unins000.exe /SILENT`: no question; presets and separator must stay.
- [ ] As a standard user, uninstall with an administrator's password. Nothing in either account's data may be deleted, and the message must show the folder paths.
- [ ] On a machine without Python choose an MP3 song and measure it as a full song. The install offer must show the size; the install must progress without freezing the window. Cancel once, then finish: `%LOCALAPPDATA%\Epiktone\analyzer-runtime` must exist and measuring must not ask again.
- [ ] While separating, cancel, close the editor, and close the app. Each time no `python.exe` may remain in Task Manager and the current tone must not change.
- [ ] Install a new version over an old one; settings, presets and the separator must stay without any question, with a single entry in installed apps.
