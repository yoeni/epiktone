import { Fragment, useEffect, useRef, useState } from "react";
import { findModel } from "../catalog/palette.js";
import { rigTitle } from "../i18n.js";
import { referenceStatus } from "../state/reference.js";
import { Odometer } from "./Odometer.jsx";
import "./upper.css";

function PresetMenu({ session }) {
  const { s, t, currentPresetTitle, loadPreset, refreshLibrary } = session;
  const [open, setOpen] = useState(false);
  const anchor = useRef(null);
  const trigger = useRef(null);
  const active = useRef(null);

  function openMenu() {
    refreshLibrary();
    setOpen(true);
  }

  useEffect(() => {
    if (open && !s.presetBusy) active.current?.focus();
  }, [open, s.presetBusy]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!anchor.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function closeMenu() {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleKey(event) {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      const items = [...anchor.current.querySelectorAll('[role="option"]')];
      items[items.indexOf(event.target) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
    }
  }

  const section = item => item?.factory ? "factory" : item?.presetId ? "user" : "session";
  return (
    <div
      className="menu-anchor"
      ref={anchor}
      onKeyDown={handleKey}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        className="preset-box"
        id="preset-trigger"
        ref={trigger}
        type="button"
        title={currentPresetTitle}
        aria-label={`${t("preset")}: ${currentPresetTitle}${s.dirty ? ` · ${t("dirty")}` : ""}`}
        aria-haspopup="listbox"
        aria-controls="preset-menu"
        aria-expanded={open}
        onClick={() => open ? closeMenu() : openMenu()}
      >
        <Odometer number={s.currentPresetIdx + 1} />
        <span className="preset-name" id="preset-name-lbl">{currentPresetTitle}</span>
        <span className={`dirty-dot${s.dirty ? " visible" : ""}`} id="dirty-dot" title={t("dirty")} />
        <span className="preset-caret" aria-hidden="true">▾</span>
      </button>
      <div className={`menu-panel${open ? " open" : ""}`} id="preset-menu" role="listbox" aria-label={t("preset")}>
        {open && !s.presetBusy && s.presets.map((preset, index) => {
          const selected = s.currentPresetIdx === index;
          const name = rigTitle(preset, t);
          const category = findModel(preset.ampModelId).group;
          return (
            <Fragment key={preset.presetId || index}>
              {(!index || section(preset) !== section(s.presets[index - 1])) &&
                <div className="preset-section" role="presentation">{t(`library.${section(preset)}`)}</div>}
              <button
                ref={selected ? active : null}
                type="button"
                role="option"
                aria-selected={selected}
                className={`menu-item${selected ? " active" : ""}`}
                title={name}
                onClick={() => {
                  loadPreset(index);
                  closeMenu();
                }}
              >
                <span className="menu-item-idx">{String(index + 1).padStart(2, "0")}</span>
                <span className="menu-item-name">{name}</span>
                <span className="menu-item-category">{t(`group.${category}`)}</span>
              </button>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}

export function TopBar({ session }) {
  const {
    t, lang, setLang, s, copyFlash, hostKind,
    loadPreset, savePreset, openNew, selectSlot, copyAcross,
    toggleTuner, openAbout, openPalette, openDescribe, openExtract, openAudio, undoReplace
  } = session;
  const [saveFlash, setSaveFlash] = useState(false);
  const saveTimer = useRef(null);
  const isVst = hostKind === "vst3";
  const tr = lang === "tr";
  const reference = referenceStatus(s);
  const undoName = s.undo.length ? rigTitle(s.undo.at(-1).preset, t) : "";
  const copyTitle = tr ? "Etkin yuvayı diğerine kopyala" : "Copy active slot to alternate slot";

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  async function save() {
    if (!(await savePreset())) return;
    setSaveFlash(true);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => setSaveFlash(false), 550);
  }

  return (
    <header className="topbar">
      <div className="brand-cluster">
        <span className="torx" aria-hidden="true" />
        <span className="brand-led" aria-hidden="true" />
        <button className="brand-name" id="btn-about" type="button" title={t("about.title")} onClick={openAbout}>{t("brand")}</button>
        <span className="host-tag" data-i18n={hostKind === "standalone" ? "standalone" : undefined}>
          {isVst ? t("badge.vst3") : hostKind === "standalone" ? t("badge.standalone") : t("previewBadge")}
        </span>
      </div>

      <div className="preset-cluster">
        <div className="hw-tray">
          <button className="icon-btn" type="button" title={t("prevPreset")} aria-label={t("prevPreset")} onClick={() => loadPreset(s.currentPresetIdx - 1, -1)}>◀</button>
          <PresetMenu session={session} />
          <button className="icon-btn" type="button" title={t("nextPreset")} aria-label={t("nextPreset")} onClick={() => loadPreset(s.currentPresetIdx + 1, 1)}>▶</button>
          <button className={`icon-btn undo-btn${s.undoNotice ? " fresh" : ""}`} id="undo-btn" type="button" disabled={!undoName}
            title={undoName ? t("undo.title", { name: undoName }) : t("undo.none")}
            aria-label={undoName ? t("undo.title", { name: undoName }) : t("undo.none")} onClick={undoReplace}>
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6 3 2.5 6.5 6 10M3 6.5h6.2a3.8 3.8 0 0 1 0 7.6H6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        <div className="hw-tray">
          <button className={`btn${saveFlash ? " btn-primary" : ""}`} type="button" id="btn-save" disabled={s.presetBusy} data-i18n="save" onClick={save}>{t("save")}</button>
          <button className="btn" type="button" disabled={s.presetBusy} title={t("library.saveAs")} onClick={openNew}>
            {hostKind === "browser" ? t("new") : `${t("library.menu")} ⋯`}
          </button>
        </div>
        {s.presetError && !s.modal && <div className="preset-error" role="alert">
          {t(`error.${s.presetError}`)}
          <button type="button" className="icon-btn" aria-label={t("modal.close")} onClick={session.clearPresetError}>×</button>
        </div>}
        <div className="ab-group" role="group" aria-label={tr ? "A/B karşılaştırması" : "A/B Rig Comparison"}>
          {["A", "B"].map((slot) => (
            <button
              key={slot}
              id={`ab-${slot}`}
              className={`ab-btn${s.activeSlot === slot ? " active" : ""}`}
              type="button"
              aria-pressed={s.activeSlot === slot}
              onClick={() => selectSlot(slot)}
            >{slot}</button>
          ))}
          <button className="ab-btn" id="ab-copy" type="button" title={copyFlash ? t("copied") : copyTitle} onClick={copyAcross}>
            {copyFlash ? "OK" : (s.activeSlot === "A" ? "A→B" : "B→A")}
          </button>
        </div>
      </div>

      <div className="utility-cluster">
        <div className="hw-tray">
          <button
            className={`util-btn cloth-key${s.tunerOpen ? " active" : ""}`}
            id="btn-tuner-toggle"
            type="button"
            data-i18n="tuner"
            aria-controls="tuner-drawer"
            aria-expanded={s.tunerOpen}
            aria-pressed={s.tunerOpen}
            onClick={toggleTuner}
          >{t("tuner")}</button>
          <button className="util-btn cloth-key" type="button" data-i18n="palette" onClick={openPalette}>{t("palette")}</button>
          <button className="util-btn cloth-key" type="button" data-i18n="describe" onClick={openDescribe}>{t("describe")}</button>
          <button className="util-btn accent" type="button" data-i18n="reference" onClick={openExtract}
            title={reference ? t(`ref.${reference}Hint`) : undefined}>
            {t("reference")}
            {reference === "busy" && <span className="btn-spinner" aria-hidden="true" />}
            {reference === "ready" && <span className="ref-ready-dot" aria-hidden="true" />}
          </button>
          {!isVst && <button
            className="util-btn cloth-key"
            type="button"
            id="btn-audio"
            data-i18n="audio"
            title={t("audio")}
            onClick={openAudio}
          >{t("audio")}</button>}
        </div>
        <div className="lang-switch" role="group" aria-label={tr ? "Dil" : "Language"}>
          {["en", "tr"].map((code) => (
            <button
              key={code}
              id={`lang-${code.toUpperCase()}`}
              className={`lang-btn${lang === code ? " active" : ""}`}
              type="button"
              aria-pressed={lang === code}
              onClick={() => setLang(code)}
            >{code.toUpperCase()}</button>
          ))}
        </div>
      </div>
    </header>
  );
}
