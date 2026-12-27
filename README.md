# Epiktone

Plug in your guitar, give Epiktone a guitar recording or describe the sound you want, and it sets up the amp, cabinet and effects as a starting tone. You finish it by ear.

A free, open-source guitar amp sim for Windows 10 and 11: a **Standalone** app and a **VST3** plugin.

![The Epiktone window: the effect chain on top, the amp controls in the middle, cabinet and levels on the right](docs/images/epiktone.webp)

- **Eight modules in any order:** gate, compressor, drive, amp, cabinet, chorus, delay, reverb.
- **Three ways to a starting tone:** a recording, a written description (English or Turkish) or the palette. Your audio never leaves your computer.
- **Get closer:** play the same riff and Epiktone compares your playing with the recording.
- **The rest:** your own WAV cabinets, A/B slots, parameter locks, a tuner, and a preset library shared by the app and the plugin.
- **ASIO and WASAPI** in the Standalone app. The interface is in English and Turkish.

[Website and interactive demo](https://epiktone.epikturus.space) · [Install](https://epiktone.epikturus.space/docs/install/) · [First sound](https://epiktone.epikturus.space/docs/first-sound/) · [Tone from a recording](https://epiktone.epikturus.space/docs/tone-from-recording/) · [Troubleshooting](https://epiktone.epikturus.space/docs/troubleshooting/)

## Install

Download the latest version from [Releases](https://github.com/yoeni/epiktone/releases). To build the packages yourself, see [Packaging](docs/agents/checks.md#packaging).

- **Installer (recommended):** `Epiktone-<version>-win64-setup.exe` installs the Standalone app to `C:\Program Files\Epiktone` and the plugin to `C:\Program Files\Common Files\VST3\Epiktone.vst3`. Either can be left out. See [Uninstall](#uninstall).
- **Zip:** Extract the `Epiktone` folder from `...-standalone.zip` anywhere; keep `ui\` and `analyzer\` next to `Epiktone.exe`. Copy the **whole** `Epiktone.vst3` folder from `...-vst3.zip` into `C:\Program Files\Common Files\VST3\` and rescan plugins in your DAW.
- **WebView2 Runtime** is required and already present on most systems. Otherwise [get it from Microsoft](https://go.microsoft.com/fwlink/p/?LinkId=2124703). The VC++ Redistributable is not needed.
- The binaries are not signed, so Windows SmartScreen may warn you: **More info → Run anyway**. Compare the SHA-256 value on the release page with `Get-FileHash .\<file>` in PowerShell.

### Uninstall

The uninstaller asks whether to delete the downloaded song separator too (about 1 GB, Yes by default). It always keeps your presets and shows where they are, and removes the temporary interface files. A silent uninstall (`/SILENT`, `/VERYSILENT`) asks nothing and keeps the separator. If another Windows account's password was used to allow the uninstall, the data in your account stays.

If you used the zip, close the app and your DAW, delete the `Epiktone` and `Epiktone.vst3` folders, then delete by hand what you do not want to keep:

| Data | Folder |
|---|---|
| Song separator | `%LOCALAPPDATA%\Epiktone\analyzer-runtime`, and `analyzer-runtime.new`, `analyzer-runtime.old` or `analyzer-venv` next to it, if present |
| Presets | `%APPDATA%\Epiktone\Presets` |
| Temporary files | `%TEMP%\Epiktone` |

## Help and feedback

- Something broken: [open an issue](https://github.com/yoeni/epiktone/issues/new/choose).
- Questions, ideas and tones: [Discussions](https://github.com/yoeni/epiktone/discussions).
- No GitHub account: contact@epikturus.space.

**Planned:** NAM model support and TONE3000 integration.

## Build

The audio engine is C++ / JUCE; the interface is React + Vite inside WebView2. Developers: start with [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md). See also [tests and packaging](docs/agents/checks.md) and the [hardware and DAW checklist](docs/MANUAL_QA.md).

You need Windows 10/11 x64, **Node.js** LTS, **Visual Studio 2022** with the C++ workload, and **CMake** 3.22 or later (included with Visual Studio). The first CMake run downloads JUCE and the WebView2 SDK. Python is needed only to work on `extractor/`.

Run everything from the repository root. Build the interface first; CMake copies `dist/` into the `ui/` folder next to each binary.

```powershell
npm ci
npm run build

$cmake = "cmake"
if (-not (Get-Command cmake -ErrorAction SilentlyContinue)) {
    $cmake = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
}
& $cmake -S engine -B engine/build -G "Visual Studio 17 2022" -A x64
& $cmake --build engine/build --config Release --target Epiktone_VST3 Epiktone_Standalone
```

| Product | Path |
|---|---|
| Standalone | `engine/build/Epiktone_artefacts/Release/Standalone/Epiktone.exe` |
| VST3 | `engine/build/Epiktone_artefacts/Release/VST3/Epiktone.vst3` |

If only the interface changed, the copy step may not run. [Check the package contents](docs/agents/checks.md#release-build).

### Live interface reload

Run `npm run dev` in one terminal (`http://localhost:5173`), then build the engine in development mode:

```powershell
$env:EPICKTONE_DEV = "1"
& $cmake -S engine -B engine/build
& $cmake --build engine/build --config Release --target Epiktone_Standalone
```

`EPICKTONE_DEV` is read when CMake configures. To return to a normal build, set `$env:EPICKTONE_DEV = $null`, configure again and rebuild both products.

## Repository

```text
src/         React interface
engine/      JUCE plugin and Standalone app
extractor/   Local guitar separation for full songs
installer/   Inno Setup script and the README shipped to users
scripts/     Packaging, level calibration and tone benchmarks
tests/       JavaScript tests
docs/        Technical guides and the manual checklist
```

## Tone from a full song

This feature is experimental. A guitar-only recording is measured without any extra install. For a full mix the app separates the guitar first:

- **First use:** The app shows the size and offers to install the tone analyzer. `analyzer/setup_analyzer.ps1` puts a private Python 3.12 and pinned packages into `%LOCALAPPDATA%\Epiktone\analyzer-runtime` (about 230 MB to download, 1 GB on disk). It does not use or change any Python on the computer. To remove it, see [Uninstall](#uninstall).
- **Model license:** The separation model's license is unclear and probably non-commercial. Don't use it for commercial work.
- **Privacy:** Audio never leaves the computer.
- **Offline package:** `extractor/build_analyzer.ps1` builds the same environment in `release/analyzer-runtime`. Placed next to the app as `analyzer/runtime`, it needs no install. It contains the model, so it is for personal use only and must not be published.
- **Browser development:** `python extractor/extract_tone.py --dev` in a second terminal, with the packages installed.

## Status and known limits

Early version (**0.1.0**).

- A suggested tone is a starting point, not a copy. Quiet delay and reverb are often missed, and clean acoustic recordings are often matched to the Lead channel.
- Factory tones are not measured models of physical amplifiers.
- The maintainer tried this version with a real guitar, a Behringer U-PHORIA UM2 and Waveform 14 on Windows 10. Other interfaces and DAWs have not been tried.
- Tone matching was measured with synthetic guitars only; with real recordings it has been checked by ear, not measured.
- Windows only. There is no AU build and no separate automation parameter for every knob.

## How it was made

Epiktone was developed with substantial help from AI coding tools, for code, tests and documentation. Product decisions and real-guitar testing are done by the maintainer. Bug reports and corrections are welcome. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

Copyright (C) 2026 Sezer Yıldırım

Epiktone is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License](LICENSE), version 3 or (at your option) any later version. It comes with no warranty.

It uses JUCE under AGPLv3 and the ASIO SDK under GPLv3, so it cannot move to a more permissive license. Components and their licenses: [THIRD-PARTY.txt](public/licenses/THIRD-PARTY.txt).

ASIO and VST are trademarks of Steinberg Media Technologies GmbH.
