# Tests and packaging (Windows PowerShell)

Run commands from the **repository root** and pick the smallest relevant check. If a build fails, do not run an old test program left on disk and report it as a pass for the new code.

## Choosing tests

- Interface: `npm run build`. Node tests: `tests/rig.test.js` schema and host, `tests/presets.test.js` A/B and library, `tests/recovery.test.js` undo and session restore, `tests/library-sync.test.js` stale list, `tests/reference-state.test.js` analysis flow and cancelling, `tests/describe.test.js` text and negation, `tests/i18n.test.js` translations, `tests/audioDevice.test.js` device state, `tests/tuner.test.js` pitch and string choice, `tests/level.test.js` factory level data and level model, `tests/measure.test.js` / `tests/match.test.js` reference measuring and matching, `tests/reference-tone.test.js` matching with stored measurements from the real chain, `tests/tone-signatures.test.js` whether preset signatures are current ([tone test](analysis.md#tone-test-closed-loop)). `npm test` (`scripts/run-node-tests.mjs`) runs every `tests/*.test.js`.
- **Chain** (`engine/src/chain_smoke.cpp`): synthetic signals, stereo differences, routing, lookahead and effect behaviour. Real WAV convolution needs Processor.
- **Processor** (`engine/src/processor_smoke.cpp`): processor, host state, WAV, latency, and presets in a temporary folder.
- **Audio** (`engine/src/audio_smoke.cpp`): Standalone processor and virtual devices. First block, disconnect, panel, rate/buffer and fallback. Not a test of physical ASIO.
- **Analyzer** (`engine/src/analyzer_smoke.cpp`, `EpiktoneAnalyzerSmoke <python.exe>`): helper process, cancelling, two windows and setup, with stand-in scripts. Demucs is not needed. Server checks: `python -m unittest discover -s extractor`.
- Documents only: check local links and symbols, `git diff --check`, and that new files show in `git status --short`. No package needed.

## Commands

```powershell
npm test
```

Run `npm ci` first if dependencies are missing. `dist/index.html` must exist **before** the first CMake configure. The example expects `cmake` on PATH; otherwise use the Build Tools path in the [README](../../README.md#build).

```powershell
npm run build
cmake -S engine -B engine/build -G "Visual Studio 17 2022" -A x64
cmake --build engine/build --config Release --target EpiktoneChainSmoke EpiktoneProcessorSmoke EpiktoneAudioSmoke
& .\engine\build\Release\EpiktoneChainSmoke.exe
& .\engine\build\Release\EpiktoneProcessorSmoke.exe
& .\engine\build\Release\EpiktoneAudioSmoke.exe
```

Check each program's exit code. You may build only the target you need. `tests/browser-audio.js` is a separate Web Audio preview check; do not add it to the Node tests.

## Release build

```powershell
cmake --build engine/build --config Release --target Epiktone_Standalone Epiktone_VST3
```

- `EPICKTONE_DEV` (spelled this way) in `engine/CMakeLists.txt` is read **at configure time**. Set it to `1` with `npm run dev` for local work; for distribution remove it and configure again. A Release editor must not depend on localhost.
- Check `Standalone/Epiktone.exe` and the `VST3/Epiktone.vst3` bundle under `engine/build/Epiktone_artefacts/Release/`. Never ship the single binary inside the VST3 bundle.
- The UI copy is a `POST_BUILD` step. If only JS/CSS changed, the target may not relink. Compare `dist/index.html` and the files it names with `Standalone/ui/` and `VST3/Epiktone.vst3/Contents/x86_64-win/ui/`. If needed, copy the current `dist/` into those two `ui/` folders only.
- Never force-close the user's app or DAW. `EPIKTONE_STANDALONE_QA=ON` selects a separate `Standalone-QA` output; do not mix it with the normal package.
- [Manual checklist](../MANUAL_QA.md): dropouts at low buffers with a real guitar and interface, preset changes, switching inputs on headphones; in a DAW, reopening, latency compensation and effect tails. Give no numbers for latency or tone quality you have not measured.

## Packaging

```powershell
npm run package
# or: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1
```

`scripts/package.ps1` runs `npm run build`; configures and builds Release in `engine/build-pkg` without `EPICKTONE_DEV`; compares both `ui/` copies with `dist/` by SHA-256 (a clean copy if any file is old or extra); checks with `dumpbin`, if found, that the exe and the VST3 binary do not import `MSVCP140`/`VCRUNTIME140`; then writes the zips and, if Inno Setup is installed, the installer to `release/`. It stops with an error code if an output is missing.

- The version has one source: `project(... VERSION x.y.z)` in `engine/CMakeLists.txt`. Keep `package.json` the same; the script warns if they differ.
- The MSVC runtime is linked statically (`CMAKE_MSVC_RUNTIME_LIBRARY`, `/MT`), so the VC++ Redistributable is not needed. The WebView2 loader is static; the **WebView2 Runtime** is still required.
- Outputs: `release/Epiktone-<version>-win64-standalone.zip` (exe, `ui/`, `analyzer/`, `README.txt`, `LICENSE.txt` under `Epiktone/`), `release/Epiktone-<version>-win64-vst3.zip` (the whole `Epiktone.vst3` folder) and `release/Epiktone-<version>-win64-setup.exe`. `release/stage/` is a working folder.
- The installer is `installer/Epiktone.iss` (Inno Setup **6.3+**). Without `ISCC.exe` the script skips it and says how to install it; by hand: `ISCC.exe /DAppVersion=0.1.0 installer\Epiktone.iss`. Standalone goes to `{autopf}\Epiktone`, VST3 to `{commoncf64}\VST3\Epiktone.vst3`, each optional. An update deletes old `index-*` interface files; `{app}` is a folder the user chose, so never delete whole folders there. If a DAW has the plugin open, setup stops without changing anything. Do not change the `AppId` GUID: updating and uninstalling depend on it.
- Uninstalling always keeps `%APPDATA%\Epiktone\Presets` and says where it is. It asks before deleting the analyzer: only `analyzer-runtime`, `analyzer-runtime.new`, `analyzer-runtime.old` and `analyzer-venv` in `%LOCALAPPDATA%\Epiktone`, never the parent. `%TEMP%\Epiktone\webview2` goes without asking. `/SILENT` and `/VERYSILENT` keep the analyzer and show nothing. Installing over an old version runs none of this. If the storage paths in `AnalyzerHost`, `PluginEditor` or `setup_analyzer.ps1` change, change `[Code]` in `installer/Epiktone.iss` too.
- The uninstaller runs elevated on folders the user can write to: keep the link check and Inno's `RedirectionGuard` (on by default). If another account's password was used, `{localappdata}` belongs to that account, so nothing is deleted and the user is told the paths. Do not use `[UninstallDelete]` for user data.
- `extractor/build_analyzer.ps1` output contains the model, whose license is unclear and probably non-commercial. It is for personal use; never publish it.
- The license is AGPLv3 or later. Packages must carry `LICENSE.txt`, plus `AGPL-3.0.txt`, `GPL-3.0.txt` and `THIRD-PARTY.txt` in both `ui/licenses/`. `public/licenses/AGPL-3.0.txt` must stay identical to `LICENSE`; the package script stops otherwise. Update `public/licenses/THIRD-PARTY.txt` when JUCE, WebView2 or React changes version or a component is added.
- The binaries are unsigned; expect a SmartScreen warning. Never add binaries, zips or installers to the repository. Clean machine check: [manual checklist](../MANUAL_QA.md#package-and-clean-machine).
