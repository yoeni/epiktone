# Editor and interaction

**Start:** `src/main.jsx` → `src/App.jsx` → `src/hooks/useEpiktone.js`. The working source of the interface is `src/`. Do not try to change the product by editing generated `dist/` files.

## Which part?

- `src/components/TopBar.jsx`, `ChainStrip.jsx`, `TunerDrawer.jsx`, `StatusBar.jsx`: top controls, module order, tuner and telemetry.
- `src/components/Faceplate.jsx`, `SideRack.jsx`, `CabStage.jsx`: the selected module and the cabinet. `Knob.jsx`, `StudioFader.jsx`, `ParamContextMenu.jsx` are shared interactions.
- `src/components/Modal.jsx` is the shared window. `AboutModal.jsx` (version, license, source; opened from the name at the top), `AudioModal.jsx`, `NewPresetModal.jsx`, `DescribeModal.jsx`, `ExtractModal.jsx` and `PaletteModal.jsx` use it.
- `src/styles.css`, `src/components/upper.css`, `src/components/faceplate.css`, `src/components/modals.css` and `src/theme/chrome.js`: find the existing class and its owner, and narrow the scope before adding a second theme or a global CSS fix.
- `src/fonts.css`: Inter and JetBrains Mono come from `src/assets/fonts/` (OFL, `public/licenses/`). Never load fonts from the network.
- `src/i18n.js` and `src/I18nProvider.jsx`: shared English and Turkish texts. A pedal's own `copy` and `traits` are merged through `src/pedals/index.js`. Check new labels, hints, errors and accessible names in both languages.

## Behaviour

- `useEpiktone` keeps the session in a ref. `session.s` is the lasting session object; `session.rig` is the active rig of that render. After async work, check the current slot and request id. Do not create a second audio state inside a component.
- `refresh()` only redraws. Send sound changes along the [parameter path](parameters.md) with an existing action. Use `patchModuleUI` only for visual module preferences. A meter update must not change the preset.
- `hostKind()` is `standalone`, `vst3` or `browser`. Native measurements come from [hostMeters](bridge.md); do not present the browser's DI simulation as native data.
- `src/state/uiScale.js` and `engine/src/UiScale.h` share the 1180 × 760 base size and the 70% lower limit; change both. `s.uiScale` is the player's choice and is saved. The window may be smaller when the screen has no room; the scale list then shows the real size, and that size is never saved or marked as a change. When the scale changes, check dragging, menu position, keyboard, focus and long Turkish labels.

**Verify:** [Build the interface](checks.md) and run the related state test. For visual acceptance, check the embedded editor at 70%, 85%, 100% and 125%, and report desktop WebView and browser results separately.
