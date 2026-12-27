import { rigTitle } from "../i18n.js";
import { commitPreset, dropLeftovers, presetSnapshot, registerWav, storedPreset, syncLibrary } from "./presets.js";

export function presetActions({ s, t, host, refresh, say, apply: play, publish }) {
  function apply(index) {
    play(index);
    dropLeftovers(s);
    refresh();
  }

  function receiveLibrary(result) {
    if (result.presets) syncLibrary(s, result.presets, t("library.draft"));
    s.presetError = result.error || (result.skipped ? "presetSkipped" : "");
  }

  async function request(command, success, conflict) {
    if (s.presetBusy) return false;
    s.presetBusy = true;
    s.presetError = s.newError = "";
    refresh();
    try {
      const result = await host.preset(command);
      if (result.cancelled) return false;
      if (result.error === "presetConflict" && conflict) {
        s.presetBusy = false;
        return await conflict();
      }
      if (result.error) {
        s.presetError = result.error;
        return false;
      }
      success(result);
      return true;
    } catch {
      s.presetError = "presetDisk";
      return false;
    } finally {
      s.presetBusy = false;
      refresh();
    }
  }

  function refreshLibrary() {
    if (host?.preset) return request({ action: "list" }, receiveLibrary);
  }

  function ref(preset) {
    return { id: preset.presetId, revision: preset.presetRevision };
  }

  // The list can be older than the shared folder, so every user preset is
  // checked on disk. `step` is the arrow direction; 0 means a direct choice.
  function loadPreset(index, step = 0) {
    if (s.presetBusy) return;
    const next = (Number(index) + s.presets.length) % s.presets.length;
    const preset = s.presets[next];
    if (!preset) return;
    if (!preset.presetId) return apply(next);
    const source = s.slots[s.activeSlot];
    return request({ action: "load", ...ref(preset) }, ({ rig }) => {
      if (s.slots[s.activeSlot] !== source || s.presets[next] !== preset) return;
      registerWav(s, rig);
      apply(next);
    }, () => loadMoved(next, step, source));
  }

  // Another instance changed or deleted the preset. Reread the folder, then load
  // the new version, step past the gap, or say why the choice cannot load.
  async function loadMoved(index, step, source) {
    const old = s.presets;
    if (!await refreshLibrary() || s.slots[s.activeSlot] !== source) return false;
    const find = item => item.presetId
      ? s.presets.findIndex(p => p.presetId === item.presetId) : s.presets.indexOf(item);
    let found = find(old[index]);
    // Same revision after a reread: the file itself is damaged, so do not retry it.
    const damaged = found >= 0 && s.presets[found].presetRevision === old[index].presetRevision;
    if (damaged) found = -1;
    for (let i = 1; step && found < 0 && i < old.length; i++) {
      found = find(old[(index + step * i + old.length * i) % old.length]);
    }
    if (found >= 0) return loadPreset(found, step);
    s.presetError = damaged ? "presetInvalid" : "presetGone";
    refresh();
    return false;
  }

  function setPresetMode(mode) {
    const name = rigTitle(s.slots[s.activeSlot], t);
    s.presetMode = mode;
    s.newName = (mode === "saveAs" ? t("new.copy", { name }) : name).slice(0, 64);
    s.newError = s.presetError = "";
    s.modal = "new";
    refresh();
  }

  function managePreset(action) {
    const slot = s.activeSlot;
    const source = s.slots[slot];
    const name = s.newName.trim();
    if ((action === "saveAs" || action === "rename") && !name) {
      s.newError = "presetName";
      refresh();
      return false;
    }
    const command = { action, ...ref(source) };
    if (action === "save" || action === "saveAs" || action === "export") {
      const rig = presetSnapshot(s, action === "saveAs" ? name : rigTitle(source, t).slice(0, 64));
      command.rig = rig;
      if (action === "saveAs") {
        command.action = "save";
        command.id = command.revision = "";
      }
    } else if (action === "rename") command.name = name;

    return request(command, result => {
      const current = source === s.slots[s.activeSlot];
      if (action === "delete") {
        syncLibrary(s, s.presets.filter(p => p.presetId && p.presetId !== command.id), t("library.draft"));
      } else if (action !== "export") {
        const saved = storedPreset(result.rig);
        if (action === "import") {
          registerWav(s, saved);
          const index = commitPreset(s, saved, null);
          if (current) apply(index);
        } else {
          const unchanged = current && command.rig &&
            JSON.stringify(command.rig) === JSON.stringify(presetSnapshot(s, command.rig.nameRaw));
          commitPreset(s, saved, source, action === "rename");
          if (unchanged) s.slotDirty[slot] = false;
        }
      }
      dropLeftovers(s);
      if (action !== "export" && action !== "import") publish();
      if (s.modal === "new") s.modal = null;
      say(action === "delete" ? "library.deleted" : "saved");
    });
  }

  function savePreset() {
    if (!s.slots[s.activeSlot].presetId) {
      setPresetMode("saveAs");
      return false;
    }
    return managePreset("save");
  }

  return { receiveLibrary, refreshLibrary, loadPreset, savePreset, setPresetMode, managePreset };
}
