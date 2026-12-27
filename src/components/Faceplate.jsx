import { useEffect, useRef } from "react";
import { flagActive } from "../pedals/index.js";
import { MODULE_SPECS } from "../pedals/moduleSpecs.js";
import { Knob } from "./Knob.jsx";
import { CabStage } from "./CabStage.jsx";
import "./faceplate.css";

const GR_STEPS = [
  { threshold: 1, label: "-1", lamp: "on-low" },
  { threshold: 3, label: "-3", lamp: "on-low" },
  { threshold: 6, label: "-6", lamp: "on-mid" },
  { threshold: 12, label: "-12", lamp: "on-hi" }
];

function TapTempo({ session }) {
  const { rig, s, lang, selected } = session;
  const ms = Math.round(rig.values.delay.time);
  const bpm = rig.delaySync ? rig.bpm : Math.round(60000 / ms);
  return (
    <button
      className="tap-tempo-box" type="button" onClick={() => selected.tap(session)}
      disabled={!!s.locks.params["delay.time"]}
      title={lang === "tr" ? "Gecikme temposu için art arda tıkla" : "Click repeatedly to tap delay tempo"}
    >
      <span className={`tap-pulse-led${session.tapFlash ? " flash" : ""}`} id="fp-tap-led" />
      <div className="fp-tap-copy">
        <div className="fp-tap-title">{session.t("delay.tap").toLocaleUpperCase(lang)}</div>
        <div className="fp-tap-rate">{ms} ms · {bpm} BPM</div>
      </div>
    </button>
  );
}

function Telemetry({ session, on }) {
  const { selected, meter, t } = session;
  if (selected.id === "delay") return <TapTempo session={session} />;
  if (selected.id === "gate") {
    const open = !on || meter.gateOpen;
    return (
      <div className="hw-gr-box fp-gate">
        <div className="hw-gr-title"><span>{t("meter.gate")}</span></div>
        <div id="fp-gate-badge" className={open ? "open" : "gating"}>
          {t(!on ? "chain.bypass" : open ? "meter.gateOpen" : "meter.gateClosed")}
        </div>
      </div>
    );
  }
  if (selected.id !== "comp") return null;
  const gr = on ? meter.compGrDb : 0;
  return (
    <div className="hw-gr-box">
      <div className="hw-gr-title">
        <span>{t("meter.reduction")}</span><strong id="fp-gr-db">{gr > 0.2 ? `-${gr.toFixed(1)}` : "0.0"} dB</strong>
      </div>
      <div className="hw-gr-leds">
        {GR_STEPS.map(({ threshold, label, lamp }, index) => (
          <div className="hw-gr-cell" key={threshold}>
            <span className={`hw-gr-lamp${gr >= threshold ? ` ${lamp}` : ""}`} id={`fp-gr-${index}`} />
            <span className="hw-gr-lbl">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// The curve is drawn from the knob positions, not measured. The number is the
// measured input level, and the ripple follows the same meter.
function Scope({ spec, on, values, session }) {
  const { rig, s, meter, lang, t } = session;
  const { id, color, knobs } = spec;
  const canvas = useRef(null);
  const gateBefore = rig.enabled.gate && rig.chainOrder.indexOf("gate") < rig.chainOrder.indexOf(id);
  const env = !on || s.chainBypass || (gateBefore && !meter.gateOpen) ? 0 : meter.inPeak || 0;
  const [drive, bass, middle, treble = 0.5] = knobs.slice(0, 4).map(
    (def, i) => (values[i] - def.min) / (def.max - def.min)
  );
  const cab = rig.values.cab;
  const blend = cab.mode === 1 ? 0 : cab.mode === 2 ? 1 : cab.micBlend / 100;
  const nonlinear = id === "amp" || id === "drive";
  const gain = id === "amp" ? rig.values.amp.master / 100 : id === "drive" ? rig.values.drive.level / 100
    : id === "comp" ? 10 ** (-meter.compGrDb / 20) : id === "gate" && !meter.gateOpen ? 0 : 1;
  const ripple = env * gain * (nonlinear ? drive : 0.5) * 0.06;
  const metric = `IN ${(meter.inDb ?? -60).toFixed(1)} dB`;

  useEffect(() => {
    const ctx = canvas.current.getContext("2d");
    if (!ctx) return;
    const { width, height } = canvas.current;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
    const phase = performance.now() * 0.008;
    const bell = (x) => Math.exp(-(x * x));
    ctx.beginPath();
    for (let x = 0; x <= width; x += 3) {
      const nx = x / width;
      let norm;
      if (id === "cab") {
        const hp = 1 - bell(nx / Math.max(0.06, drive * 0.32));
        const lp = 1 - bell((1.05 - nx) / Math.max(0.08, 0.05 + (1 - bass) * 0.36));
        norm = 0.18 + 0.64 * hp * lp - 0.11 * bell((nx - 0.62) / 0.08) * blend + Math.sin(nx * 22 + phase) * ripple;
      } else {
        norm = 0.48
          + (bass - 0.5) * 0.42 * bell((nx - 0.16) / 0.2)
          + (middle - 0.5) * 0.46 * bell((nx - 0.46) / 0.2)
          + (treble - 0.5) * 0.42 * bell((nx - 0.76) / 0.2)
          + Math.sin(nx * 22 + phase) * ripple;
      }
      const y = height - Math.max(0.08, Math.min(0.92, on ? norm : 0.5)) * (height - 4) - 2;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = on ? color : "#52525c";
    ctx.lineWidth = 1.75;
    ctx.stroke();
  }, [id, color, on, drive, bass, middle, treble, ripple, blend]);

  return (
    <div className="fp-scope-box" title={lang === "tr" ? "Eğri ayarlardan çizilir, ölçüm değildir" : "The curve is drawn from the settings, not measured"}>
      <div className="fp-scope-meta">
        <strong id="scope-label">{t("scope.response", { name: t(`short.${id}`).toLocaleUpperCase(lang) })}</strong>
        <span id="scope-metric">{on ? metric : t("chain.bypass")}</span>
      </div>
      <canvas ref={canvas} id="fp-scope-canvas" width="200" height="31" />
    </div>
  );
}

function HoldReset({ onReset, label, locked }) {
  const bar = useRef(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function cancel() {
    cancelAnimationFrame(frame.current);
    bar.current.style.width = "0%";
  }

  function start(event) {
    if (event.button !== 0 || locked) return;
    event.preventDefault();
    cancel();
    const startTime = performance.now();
    function tick(now) {
      const pct = Math.min(100, Math.max(0, (now - startTime) / 420 * 100));
      if (pct === 100) {
        cancel();
        onReset();
        return;
      }
      bar.current.style.width = `${pct}%`;
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }

  return (
    <button
      type="button" className="btn hold-reset-btn" id="hold-reset-btn" disabled={locked}
      onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onDoubleClick={onReset} onClick={(event) => { if (event.detail === 0) onReset(); }}
    >
      <span className="hold-progress" id="hold-progress" aria-hidden="true" ref={bar} />
      <span className="fp-reset-label">{label}</span>
    </button>
  );
}

export function Faceplate({ session }) {
  const { s, rig, t, lang, orderedPedals, commitEdit, resetSelected, toggleEnabled, setParam, openPalette } = session;
  const spec = MODULE_SPECS[s.selectedModule];
  const { id, color, modes, flags, knobs, flagKeys } = spec;
  const on = !!rig.enabled[id];
  const cabLocked = id === "cab" && s.locks.cab;
  const stage = orderedPedals.findIndex((pedal) => pedal.id === id) + 1;
  const tr = lang === "tr";

  const key = `${s.activeSlot}.${id}`;
  const ui = session.moduleUI[id] || {};
  function patchUI(patch) {
    session.patchModuleUI(id, patch);
  }
  const mode = id === "amp" ? rig.ampChannel : modes[rig.values[id].mode];

  function changeMode(name) {
    if (id === "amp") commitEdit(() => { rig.ampChannel = name; });
    else setParam(id, "mode", modes.indexOf(name));
  }

  function toggleFlag(index) {
    const flag = flagKeys[index];
    if (flag === "delaySync") spec.toggleSync(session);
    else if (id === "amp") commitEdit(() => { rig[flag] = !rig[flag]; });
    else if (flag) setParam(id, flag, rig.values[id][flag] ? 0 : 1);
    else patchUI({ [index]: !ui[index] });
  }

  function reset() {
    if (s.selectedModule !== id || rig !== s.slots[s.activeSlot] || (id === "cab" && s.locks.cab)) return;
    const patch = {};
    flagKeys.forEach((flag, i) => { if (!flag) patch[i] = false; });
    if (id === "cab") {
      if (!s.locks.params["cab.micAAxis"]) patch.sideA = 1;
      if (!s.locks.params["cab.micBAxis"]) patch.sideB = 1;
    }
    patchUI(patch);
    resetSelected();
  }

  function valueFor(def) {
    return rig.values[id][def.k];
  }
  function renderKnob(def, index) {
    function commit(next) {
      if (s.locks.params[`${id}.${def.k}`] || (id === "cab" && s.locks.cab)) return;
      setParam(id, def.k, next);
    }
    return <Knob key={def.k} session={session} index={index} def={def} value={valueFor(def)} onCommit={commit} />;
  }

  return (
    <section
      className="faceplate" id="faceplate" aria-labelledby="fp-title"
      style={{ "--mod-accent": color, "--mod-accent-soft": `${color}24`, "--mod-accent-glow": `${color}60` }}
    >
      <div className="faceplate-cerakote-bar" />
      <div className="faceplate-header">
        <div className="fp-title-row">
          <button
            className={`fp-power${on ? " on" : ""}`} id="fp-power-btn" type="button"
            aria-pressed={on} aria-label={on ? t("power.off") : t("power.on")} disabled={cabLocked}
            title={tr ? "Modülü aç/kapat" : "Turn module on or off"} onClick={() => toggleEnabled(id)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.8v6M4.6 4a5.3 5.3 0 1 0 6.8 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
          <div>
            <h1 className="fp-title" id="fp-title">{t(`module.${id}.title`)}</h1>
            <p className="fp-subtitle" id="fp-subtitle">{t(`module.${id}.sub`)}</p>
          </div>
        </div>
        <div className="fp-header-right">
          <div id="fp-extra-telemetry"><Telemetry session={session} on={on && !s.chainBypass} /></div>
          <Scope spec={spec} on={on && !s.chainBypass} values={knobs.map(valueFor)} session={session} />
        </div>
      </div>

      <div className="fp-toolbar">
        <div className="fp-controls-left">
          <div className="segmented" id="fp-segmented" role="group" aria-label={id === "amp" ? t("amp.channel") : spec.tag}>
            {modes.map((name) => (
              <button
                className={`seg-btn${mode === name ? " active" : ""}`} type="button" key={name}
                aria-pressed={mode === name}
                onClick={() => changeMode(name)} disabled={cabLocked}
              >{id === "amp" ? t(`channel.${name}`) : name}</button>
            ))}
          </div>
          <div id="fp-flags">
            {flags.map((name, i) => {
              const flag = flagKeys[i];
              const active = flagActive(rig, spec, i, ui);
              const room = id === "cab" && i === 0;
              const nativeOnly = flag === "lookahead" || flag === "hiRes";
              const unavailable = nativeOnly && session.hostKind === "browser";
              const title = room ? `${t("param.cab.room")} / ${t("param.cab.mix")}`
                : unavailable ? t("flag.nativeOnly") : nativeOnly ? t(`flag.${flag}`)
                  : flag === "delaySync" ? t("delay.sync", { bpm: rig.bpm }) : undefined;
              return (
                <button
                  type="button" key={name} className={`toggle-pill${active ? " on" : ""}`} title={title}
                  aria-pressed={active} aria-expanded={room ? active : undefined} onClick={() => toggleFlag(i)}
                  disabled={unavailable || (cabLocked && !room) || (flag === "delaySync" && !!s.locks.params["delay.time"])}
                >{t(`toggle.${name}`)}</button>
              );
            })}
          </div>
          <button type="button" className="btn" onClick={openPalette}>{t("paletteOpen")}</button>
        </div>
        <div id="fp-stage-index">{t("chain.stage", { stage })}</div>
      </div>

      <div className="faceplate-body" id="faceplate-body" key={`${key}.${s.currentPresetIdx}`}>
        {id === "cab" ? (
          <CabStage session={session} spec={spec} mode={mode} ui={ui} patchUI={patchUI} renderKnob={renderKnob} />
        ) : (
          <div className="topology-deck">
            {spec.sections.map(({ label, indices }) => (
              <div className="topo-section" key={label} style={{ flex: indices.length }}>
                <div className="topo-bracket"><span>{t(`section.${label}`)}</span></div>
                <div className="knobs-matrix">{indices.map((i) => renderKnob(knobs[i], i))}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="faceplate-footer">
        <div className="fp-hint">
          <span className="torx" />
          <span>{s.midiListening ? `${t("ctx.midiWaiting")} (Esc) · ${t("ctx.midiNote")}` : s.midiError ? t("error.midi")
            : s.undoNotice ? t("undo.replaced", { name: s.undoNotice })
            : tr ? "Sürükle/tekerlek · Shift hassas · Değere çift tıkla yaz · Sağ tık Kilit / MIDI"
              : "Drag/wheel dial · Shift fine · Double-click value to type · Right-click Lock / MIDI"}</span>
        </div>
        <div className="fp-reset-group">
          <HoldReset key={`${key}.${s.currentPresetIdx}`} onReset={reset} label={t("hold.reset")} locked={cabLocked} />
          <span className="torx" />
        </div>
      </div>
    </section>
  );
}
