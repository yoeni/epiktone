import { Fragment } from "react";
import { paramDef } from "../engine/rig.js";
import { countActiveLocks } from "./modalRig.js";
import { StudioFader } from "./StudioFader.jsx";

export function SideRack({ session }) {
  const {
    t, lang, s, rig, orderedPedals, currentPresetTitle, cabLabel, flags, blocks,
    togglePhase, selectIr, selectModule, loadWavIr, irInput,
    setInTrim, setOutGain, setParam,
    toggleLockCab, toggleLockTrim, openContextMenu
  } = session;
  const lockCount = countActiveLocks(s.locks);
  const active = orderedPedals.filter(({ id }) => rig.enabled[id]);
  const threshold = paramDef("gate", "thresh");
  const macros = [
    { targetKey: "macro.inTrim", label: t("macro.in"), min: -18, max: 18, value: s.macros.inTrim,
      locked: s.locks.inTrim, onToggleLock: toggleLockTrim, onCommit: setInTrim },
    { targetKey: "gate.thresh", label: t("macro.gate"), min: threshold.min, max: threshold.max,
      value: rig.values.gate.thresh, defaultValue: threshold.def, step: 1, onCommit: value => setParam("gate", "thresh", value) },
    { targetKey: "macro.outGain", label: t("macro.out"), min: -24, max: 12, value: s.macros.outGain, onCommit: setOutGain }
  ];

  return (
    <aside className="side-rack">
      <div className="rack-module">
        <div className="rack-title-row">
          <span className="rack-title">{t("summary.chain").toLocaleUpperCase(lang)}</span>
          <div className="rack-pills">
            <span id="rack-locks-pill" className="slot-pill" hidden={!lockCount}>🔒 {lockCount} {t("lock.active")}</span>
            <span id="rack-slot-pill" className="slot-pill">{t("slot", { slot: s.activeSlot })}</span>
          </div>
        </div>
        <div className="rig-summary">
          <div className="rig-row">
            <span className="rig-key">{t("summary.character")}</span>
            <span id="sum-character" className="rig-val" title={currentPresetTitle}>{currentPresetTitle}</span>
          </div>
          <div className="rig-row">
            <span className="rig-key">{t("summary.cab")}</span>
            <span id="sum-cabinet" className="rig-val" title={cabLabel}>{cabLabel}</span>
          </div>
          <div className="rig-row">
            <span className="rig-key">{t("summary.flags")}</span>
            <span id="sum-flags" className="rig-val" title={flags.join(", ")}>{flags.join(", ") || t("summary.flat")}</span>
          </div>
          <div className="rig-path-badges" id="sum-chain-badges" aria-label={t("summary.chain")}>
            {active.map(({ id, color }, index) => (
              <Fragment key={id}>
                {index > 0 && <span className="rig-arrow" aria-hidden="true">→</span>}
                <button className="rig-node-chip" onClick={() => selectModule(id)} aria-pressed={s.selectedModule === id}>
                  <i style={{ background: color }} />{blocks[index]}
                </button>
              </Fragment>
            ))}
            {!active.length && t("summary.allBypassed")}
          </div>
        </div>
      </div>

      {/* Grille-Cloth Acoustic Cabinet / IR Selector */}
      <div className="rack-module cab-module">
        <div className="rack-title-row">
          <span className="rack-title">{t("cab.title")} / IR</span>
          <div className="rack-pills cab-actions">
            <button
              id="cab-lock-btn"
              className={`lock-pill${s.locks.cab ? " locked" : ""}`}
              type="button"
              aria-pressed={s.locks.cab}
              onClick={toggleLockCab}
              title={t("lock.cab")}
            >
              🔒 {t("lock.cab")}
            </button>
            <button
              id="phase-btn"
              className={`toggle-pill${rig.phaseInvert ? " on" : ""}`}
              type="button"
              aria-pressed={!!rig.phaseInvert}
              disabled={s.locks.cab}
              onClick={togglePhase}
            >
              {t("cab.phase")}
            </button>
          </div>
        </div>

        <div className="ir-list" id="ir-list" role="group" aria-label={t("cab.list")}>
          {s.irLibrary.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`ir-item${rig.irId === item.id ? " active" : ""}`}
              aria-pressed={rig.irId === item.id}
              disabled={s.locks.cab}
              onClick={() => selectIr(item.id)}
            >
              <span className="ir-name">{item.kind === "WAV" ? item.name : t(`ir.${item.id}.name`)}</span>
              <span className="ir-tag">{s.locks.cab && rig.irId === item.id && "🔒 "}{item.kind === "WAV" ? t("kind.wav") : t("kind.profile")}</span>
            </button>
          ))}
        </div>

        <input
          id="wav-ir-input"
          ref={irInput}
          type="file"
          accept=".wav,.aif,.aiff,.flac,audio/wav"
          hidden
          onChange={async (event) => {
            const file = event.target.files && event.target.files[0];
            event.target.value = "";
            await loadWavIr(file);
          }}
        />
        <button
          className="btn load-ir-btn"
          type="button"
          disabled={s.locks.cab || s.irLoading}
          aria-busy={s.irLoading}
          title={session.hostKind === "browser" ? t("cab.note") : t("cab.nativeLoad")}
          onClick={() => session.hostKind === "browser" ? irInput.current?.click() : loadWavIr()}
        >
          {t("cab.load")}
        </button>
        <p className="rack-footnote" role="status" title={s.irError ? t(`error.${s.irError}`) : t("cab.note")}>{s.irError ? t(`error.${s.irError}`) : t("cab.stageHint")}</p>
      </div>

      {/* Machined Studio Faders with Parameter Lock & Right-Click MIDI */}
      <div className="rack-module">
        <div className="rack-title-row macro-title">
          <span className="rack-title">{t("macro.title")}</span>
          <button
            id="trim-lock-btn"
            className={`lock-pill${s.locks.inTrim ? " locked" : ""}`}
            type="button"
            aria-pressed={s.locks.inTrim}
            onClick={toggleLockTrim}
            title={t("lock.trim")}
          >
            🔒 {t("lock.trim")}
          </button>
        </div>

        <div className="macro-list" id="macro-list">
          {macros.map((macro, index) => (
            <StudioFader
              key={macro.targetKey}
              index={index}
              {...macro}
              locked={macro.locked ?? !!s.locks.params[macro.targetKey]}
              midiTag={s.midiListening === macro.targetKey ? "MIDI…" : s.midiMap[macro.targetKey]}
              readout={`${macro.value.toFixed(macro.step === 1 ? 0 : 1)} dB`}
              onChange={macro.onCommit}
              onContextMenu={event => {
                event.preventDefault();
                openContextMenu({ x: event.clientX, y: event.clientY, defaultValue: 0, ...macro });
              }}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}
