import { ParamBadges } from "./Knob.jsx";

const cone = (t) => (
  <svg className="speaker-cone-svg" viewBox="0 0 360 240" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <circle cx="180" cy="120" r="106" fill="rgba(18,17,16,0.72)" stroke="rgba(217,119,6,0.28)" strokeWidth="1.5" />
    <circle cx="180" cy="120" r="84" fill="none" stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" />
    <circle cx="180" cy="120" r="52" fill="rgba(28,25,22,0.55)" stroke="rgba(217,119,6,0.34)" strokeWidth="1.2" />
    <circle cx="180" cy="120" r="24" fill="rgba(40,35,30,0.85)" stroke="rgba(245,158,11,0.55)" strokeWidth="1.4" />
    <line x1="180" y1="10" x2="180" y2="230" stroke="rgba(255,255,255,0.05)" />
    <line x1="35" y1="120" x2="325" y2="120" stroke="rgba(255,255,255,0.05)" />
    <text x="180" y="123" fill="rgba(255,255,255,0.28)" fontFamily="JetBrains Mono" fontSize="7.5" textAnchor="middle">{t("cab.dustCap")}</text>
    <text x="233" y="116" fill="rgba(255,255,255,0.22)" fontFamily="JetBrains Mono" fontSize="7">{t("cab.capEdge")}</text>
    <text x="268" y="132" fill="rgba(255,255,255,0.2)" fontFamily="JetBrains Mono" fontSize="7">{t("cab.cone")}</text>
  </svg>
);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function MicBlend({ session, def }) {
  const { t, s, rig, setParam, openContextMenu } = session;
  const mode = rig.values.cab.mode;
  const value = mode === 1 ? 0 : mode === 2 ? 100 : rig.values.cab.micBlend;
  const position = 6 + value * 0.88;
  const targetKey = "cab.micBlend";
  const locked = !!(mode || s.locks.cab || s.locks.params[targetKey]);
  const label = t("cab.blend").replace("A/B", "A / B");
  const commit = (next) => setParam("cab", def.k, next);

  function slide(event) {
    if (locked || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    commit(Math.round(clamp((event.clientX - rect.left) / rect.width, 0, 1) * 100));
  }

  function keyDown(event) {
    if (locked) return;
    const step = event.shiftKey ? 1 : 2;
    const next = {
      Home: 0, End: 100, ArrowRight: value + step, ArrowUp: value + step,
      ArrowLeft: value - step, ArrowDown: value - step
    }[event.key];
    if (next == null) return;
    event.preventDefault();
    event.stopPropagation();
    commit(next);
  }

  return (
    <div
      className="macro-row"
      title={mode ? (session.lang === "tr" ? "Mikrofonları karıştırmak için Dual seç" : "Select Dual to blend microphones") : undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        if (mode) return;
        openContextMenu({
          x: event.clientX, y: event.clientY, targetKey, label, value,
          locked, onToggleLock: s.locks.cab ? session.toggleLockCab : undefined,
          defaultValue: def.def, onCommit: commit
        });
      }}
    >
      <div className="macro-head">
        <span className="cab-a">57 ({100 - value}%)</span>
        <span className="cab-blend-label">{label} <ParamBadges session={session} targetKey={targetKey} /></span>
        <span className="cab-b">121 ({value}%)</span>
      </div>
      <div
        className="fader-track" id="cab-blend-fader" role="slider" tabIndex={0}
        aria-label={label} aria-disabled={locked} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
        onPointerDown={(event) => {
          if (locked || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          slide(event);
        }}
        onPointerMove={slide} onKeyDown={keyDown}
        onDoubleClick={() => { if (!locked) commit(50); }}
      >
        <div className="fader-groove" />
        <div className="fader-fill" style={{ width: `calc(${position}% - 8px)` }} />
        <div className="fader-cap" style={{ left: `${position}%` }} />
      </div>
    </div>
  );
}

export function CabStage({ session, spec, mode, ui, patchUI, renderKnob }) {
  const { t, lang, s, rig, togglePhase, toggleLockCab, setParam } = session;
  const tr = lang === "tr";
  const locked = s.locks.cab;
  const values = rig.values.cab;
  const blend = spec.params.find((def) => def.k === "micBlend");
  const mics = ["A", "B"].map((id) => {
    // The host stores a radial axis, not signed X. Keep the hemisphere in
    // the view so both pucks can cross the centre without changing the DSP.
    const axis = values[`mic${id}Axis`];
    const distance = values[`mic${id}Dist`];
    const x = 0.5 + (ui[`side${id}`] ?? 1) * axis * 0.36;
    const y = 0.16 + distance * 0.68;
    const radius = Math.abs(x - 0.5) * 2;
    const zone = radius < 0.24 ? (tr ? "KAPAK MERKEZİ" : "CAP CENTER")
      : radius < 0.56 ? t("cab.capEdge") : t("cab.paperCone");
    return {
      id, x, y, axis, distance, zone, label: t(`cab.mic${id}`),
      visible: mode !== spec.modes[id === "A" ? 2 : 1]
    };
  });

  function moveMic(event, id) {
    if (locked || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const rect = event.currentTarget.parentElement.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0.14, 0.86);
    const y = clamp((event.clientY - rect.top) / rect.height, 0.16, 0.84);
    const side = x < 0.5 ? -1 : 1;
    if (!s.locks.params[`cab.mic${id}Axis`] && side !== (ui[`side${id}`] ?? 1)) {
      patchUI({ [`side${id}`]: side });
    }
    setParam("cab", `mic${id}Axis`, Math.abs(x - 0.5) / 0.36);
    setParam("cab", `mic${id}Dist`, (y - 0.16) / 0.68);
  }

  // Left/right crosses the cone, up/down changes the distance, like dragging.
  function micKey(event, id) {
    const step = event.shiftKey ? 0.01 : 0.05;
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] || [];
    if (dx == null) return;
    event.preventDefault();
    event.stopPropagation();
    if (locked) return;
    if (dy) return setParam("cab", `mic${id}Dist`, clamp(values[`mic${id}Dist`] + dy, 0, 1));
    if (s.locks.params[`cab.mic${id}Axis`]) return;
    const side = ui[`side${id}`] ?? 1;
    const x = clamp(side * values[`mic${id}Axis`] + dx, -1, 1);
    const nextSide = Math.abs(x) < 0.005 ? side : Math.sign(x);
    if (nextSide !== side) patchUI({ [`side${id}`]: nextSide });
    setParam("cab", `mic${id}Axis`, Math.abs(x));
  }

  return (
    <div className="cab-stage-layout">
      <div className="speaker-xray-bay" id="speaker-xray-bay">
        {cone(t)}
        <div className="speaker-hud-top">
          <span>{t("cab.stage")}</span>
          <span className="cab-a">{tr ? "MİKROFONLARI SÜRÜKLE" : "DRAG THE MICS"}</span>
        </div>
        {mics.map(({ id, x, y, axis, distance, label, visible }) => visible && (
          <div
            key={id} className={`mic-puck mic-${id.toLowerCase()}`} data-mic={id}
            style={{ left: `${(x * 100).toFixed(1)}%`, top: `${(y * 100).toFixed(1)}%` }}
            title={t("cab.axisInfo", { axis: Math.round(axis * 100), dist: Math.round(distance * 100) })}
            role="slider" tabIndex={0} aria-label={`${t("cab.mic")} ${label}`} aria-disabled={locked}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(axis * 100)}
            aria-valuetext={t("cab.axisInfo", { axis: Math.round(axis * 100), dist: Math.round(distance * 100) })}
            onKeyDown={(event) => micKey(event, id)}
            onPointerDown={(event) => {
              if (locked || event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => moveMic(event, id)}
          >
            <span className="mic-dot" /><span>{label}</span>
          </div>
        ))}
        <div className="speaker-hud-bot">
          <span>{tr ? "X: EKSEN (MERKEZ → KONİ)" : "X: AXIS (CENTER → CONE)"}</span>
          <span>{tr ? "Y: MESAFE (1–10 cm)" : "Y: DISTANCE (1–10 cm)"}</span>
        </div>
        {ui[0] && (
          <div className="cab-room-controls knobs-matrix">
            {spec.params.filter(({ k }) => k === "mix" || k === "room").map((def, i) => renderKnob(def, i + 3))}
          </div>
        )}
      </div>
      <div className="cab-controls-deck">
        <div className="cab-readout-grid">
          {mics.map(({ id, label, zone, y }) => (
            <div className="cab-coord-card" key={id}>
              <div className={`cab-${id.toLowerCase()}`}>{t("cab.mic")} {label}</div>
              <div id={`cab-mic${id.toLowerCase()}-txt`}>{zone} · {(1 + y * 9).toFixed(1)} cm</div>
            </div>
          ))}
        </div>
        <MicBlend session={session} def={blend} />
        <div className="cab-switches">
          <button
            className={`toggle-pill${rig.phaseInvert ? " on" : ""}`} type="button"
            aria-pressed={!!rig.phaseInvert} disabled={locked} onClick={togglePhase}
          >{t("flag.phase")} 180°</button>
          <button
            className={`lock-pill${locked ? " locked" : ""}`} type="button"
            aria-pressed={locked} onClick={toggleLockCab}
          >🔒 {locked ? (tr ? "Kabin kilitli" : "Cab Locked") : t("lock.cab")}</button>
        </div>
        <div className="knobs-matrix">{spec.knobs.map(renderKnob)}</div>
      </div>
    </div>
  );
}
