# WebView ↔ native host contract

**Ends:** `hostScriptFor` and `withEventListener` in `engine/src/PluginEditor.cpp` ↔ `src/engine/host.js` ↔ `src/hooks/useEpiktone.js`. `window.epiktoneHost` is the native bridge; `window.epiktone` is the editor's diagnostic interface.

## Start-up and DAW restore

1. The `installNativeBridge` and `onNativeMeters` listeners are attached. On native, `requestState` is sent. Do not publish the first factory tone before the host answers.
2. `pushHostMeters` sends `hostMeters` to a visible editor. If `library` is present it is handled first. With `restore: true` and `state`, `restoreHostState` → `preview.restoreRig` runs and does not send the same state back. With `restore: true` but no `state`, the current rig is published.
3. Edits: `preview.setRig` / `setMacros` → `pushNativeState` → `pushState` → `EpiktoneProcessor::pushState` → `applyState`. The processor rejects a write without a `values` object or with an old editor revision.
4. `setStateInformation` loads a valid host state. `restoreRevision` / `stateRevision` stop an old editor from overwriting the DAW's new sound. They are not the file's `presetRevision`.
5. The `editor` field in `pushState` is for the interface only and is kept as is in the host snapshot. The optional `state.cabinets` lists the WAV ids the host holds in memory. [Details](state.md)
6. Without the WebView2 Runtime (`areOptionsSupported` is false) `browser` is null and the editor shows a native message with a download button. Check for null before every use. To try it, start one process with `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` set to an empty folder.

## Choosing an event

- `setUiScale`: `scale` and `restored`. The editor makes the window as large as the choice, or as the screen allows. `restored: true` (a saved scale) also leaves room for the DAW's own bars. The editor repeats the fit when the window first shows; on a smaller screen later it only shrinks.
- `hostMeters`: `cpu`, `sampleRate`, `inPeak`, `outPeak`, `inDb`, `outDb`, `gateGain`, `gateOpen`, `compGrDb` and, when present, `tuner`, `device`, `dspLatency`, `library`, `restore`, `state`. Do not expect every field in every frame. This stream depends on the UI being visible, so never use it for audio safety.
- `preset` → `presetResult`: request and reply share a `token`. [Storage format](state.md).
- `chooseIr` → `cabinetResult`: one selection at a time. Separate cancel from error; if the slot changed while waiting, do not apply the old result.
- `riff` → `riffResult` and `hostMeters.riff`: dry DI recording and offline render. [Contract](analysis.md#play-the-same-riff).
- `audioDevice` → `hostMeters.device`: Standalone only. [Device commands](devices.md).
- `prepareAnalyzer`, `startToneExtract`, `installAnalyzer`: all three answer with `analyzerDone`; match by `id`. Progress is `analyzerProgress` (`stage`, `item`, `percent`). `releaseAnalyzer` ends a running separation or install; the waiting request gets `cancelled`. Details: [analysis flow](analysis.md).

## Audio bytes

Do not send audio data in an event. `emitEvent` processes its text on the message thread: a 20–30 s Base64 WAV freezes the interface and the DAW window for 2–3 s.

- `processor.audioBytes().put(bytes, owner)` (`engine/src/AudioBytes.h`) may be called from any thread and returns `…/audio/<random id>/<byte count>`. Put only that address in the reply. An empty address is an error.
- The page reads with `hostAudio(url)` (`src/engine/host.js`). Each request hands out the next 256 KB at most, once; WebView2 reads the reply on the message thread, so do not enlarge the pieces. A finished, deleted or wrong address gives an empty reply.
- Memory: `release(owner)` deletes on cancel, `open()` on page reload, `close()` when the editor closes. Unread data goes after 30 s on a visible page. The total limit is 32 MiB, oldest dropped first. Nothing is written to disk or logs.
- Page → native: `sendAudio(piece)` adds 192 KB Base64 pieces to `AudioUpload` at short intervals; `startToneExtract({size})` takes the upload if the total matches and drops it otherwise. A single long message freezes the interface for half a second. The limit is 32 MiB. `prepareAnalyzer`, `installAnalyzer`, `releaseAnalyzer` and a page reload delete a partial upload and an unread stem (`resetAnalyzer`).
- `http://localhost:5173` can read only in an `EPICKTONE_DEV` build.

**New event:** Update both ends and the JS consumer together. For async work check the request id, cancel/error, listener removal and editor closing. Verify with `tests/rig.test.js`, the related JS test and [Processor](checks.md). Also try closing and reopening the editor in a real DAW.
