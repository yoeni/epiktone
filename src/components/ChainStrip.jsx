import { Fragment, useState } from "react";

const GR_STEPS = [1, 3, 6, 12];

function NodeTelemetry({ id, on, session }) {
  const { t, lang, meter, rig } = session;
  if (id === "comp") {
    const gr = on ? meter.compGrDb : 0;
    const label = lang === "tr" ? "Kazanç azaltma" : "Live Gain Reduction";
    return (
      <div className="mini-gr-strip" title={`${label}: ${(-gr).toFixed(1)} dB`}>
        {GR_STEPS.map((threshold, index) => (
          <span
            key={threshold}
            id={`node-gr-${index}`}
            className={`mini-gr-led${gr >= threshold ? (index >= 2 ? " lit-hi" : " lit") : ""}`}
          />
        ))}
      </div>
    );
  }
  if (id === "gate") {
    return (
      <span id="node-gate-state" className={on && !meter.gateOpen ? "atten" : ""}>
        {t(!on ? "chain.bypassShort" : meter.gateOpen ? "chain.gateOpen" : "chain.gateClosed")}
      </span>
    );
  }
  if (id === "delay") {
    return (
      <span className="node-tap-sync" title={rig.delaySync ? t("delay.sync", { bpm: rig.bpm }) : t("delay.tap")}>
        {t(!on ? "chain.bypassShort" : rig.delaySync ? "chain.tapSync" : "chain.tap")}
      </span>
    );
  }
  return null;
}

export function ChainStrip({ session }) {
  const {
    t, lang, s, rig, meter, orderedPedals,
    selectModule, toggleEnabled, reorderChain, openAudio
  } = session;
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const dragIndex = orderedPedals.findIndex((pedal) => pedal.id === dragId);
  const delayMs = Number(rig.values.delay.time) || 430;
  const gateClosed = !s.chainBypass && rig.enabled.gate && !meter.gateOpen;
  const signalHot = meter.active && !s.chainBypass && meter.inPeak > 0.01;
  const gateIndex = rig.chainOrder.indexOf("gate");
  const lockedParams = Object.keys(s.locks.params).filter((key) => s.locks.params[key]);

  function endDrag() {
    setDragId(null);
    setOverId(null);
  }

  function openAudioFromHint() {
    // The hint goes away once the input is on, so closing must return focus elsewhere.
    document.getElementById("btn-audio")?.focus();
    openAudio();
  }

  function handleKey(event, id, index) {
    if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      // The session also handles this shortcut globally for an unfocused chain.
      event.stopPropagation();
      event.preventDefault();
      const destination = index + (event.key === "ArrowLeft" ? -1 : 1);
      if (s.modal || destination < 0 || destination >= orderedPedals.length) return;
      const node = event.currentTarget;
      selectModule(id);
      reorderChain(index, destination);
      window.requestAnimationFrame(() => node.focus());
    } else if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      selectModule(id);
    }
  }

  return (
    <nav className="chain-bar" id="chain-bar" aria-label={t("chain.dragHint")}>
      {orderedPedals.map((pedal, index) => {
        const { id } = pedal;
        const on = !!rig.enabled[id];
        const selected = s.selectedModule === id;
        const cabLocked = id === "cab" && s.locks.cab;
        const locked = cabLocked || lockedParams.some((key) => key.startsWith(`${id}.`));
        const target = id === overId && dragIndex >= 0 && index !== dragIndex;
        const name = t(`short.${id}`).toLocaleUpperCase(lang);
        const summary = pedal.chainStat(rig, lang, t);
        const micLabel = ["57+121", "DYN 57", "RIB 121"][rig.values.cab.mode];
        const powerTitle = `${t(`module.${id}.title`)} · ${t(on ? "power.off" : "power.on")}`;

        return (
          <Fragment key={id}>
            <div
              className={
                "chain-node"
                + (selected ? " selected" : "")
                + (on ? "" : " bypassed")
                + (s.landed && on ? " landed" : "")
                + (dragId === id ? " dragging" : "")
                + (target ? (index < dragIndex ? " drop-target-left" : " drop-target-right") : "")
              }
              style={{
                "--node-color": pedal.color,
                "--tap-period": id === "delay" ? `${delayMs}ms` : undefined
              }}
              data-mod-key={id}
              role="group"
              aria-label={name}
              aria-current={selected}
              tabIndex={0}
              draggable
              onClick={() => selectModule(id)}
              onKeyDown={(event) => handleKey(event, id, index)}
              onDragStart={(event) => {
                setDragId(id);
                if (!event.dataTransfer) return;
                event.dataTransfer.effectAllowed = "move";
                try {
                  event.dataTransfer.setData("text/plain", id);
                } catch {
                  // Embedded hosts can block data transfer; reordering uses dragId.
                }
              }}
              onDragOver={(event) => {
                if (dragIndex < 0) return;
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
                if (overId !== id) setOverId(id);
              }}
              onDragLeave={(event) => {
                if (overId === id && !event.currentTarget.contains(event.relatedTarget)) setOverId(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragIndex >= 0 && dragIndex !== index) reorderChain(dragIndex, index);
                endDrag();
              }}
              onDragEnd={endDrag}
            >
              <div className="node-head">
                <div className="node-title-wrap">
                  <span className="drag-grip" title={t("chain.dragHint")} aria-hidden="true">
                    <i /><i /><i /><i /><i /><i />
                  </span>
                  <span className="node-title">{name}</span>
                </div>
                <button
                  type="button"
                  className={`bypass-switch${on ? " on" : ""}`}
                  aria-pressed={on}
                  aria-label={powerTitle}
                  title={powerTitle}
                  disabled={cabLocked}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleEnabled(id);
                  }}
                >
                  <span className={`bypass-led${s.chainBypass || (id === "gate" && gateClosed) ? " dim" : ""}${id === "delay" && session.tapFlash ? " flash" : ""}`} id={`node-led-${id}`} />
                </button>
              </div>
              <div className="node-mid-telemetry">
                <NodeTelemetry id={id} on={on && !s.chainBypass} session={session} />
                <span className="node-lock-icon">{locked ? "🔒" : ""}</span>
              </div>
              <div className="node-foot">
                <span className="node-summary" title={summary}>{id === "cab" ? micLabel : summary}</span>
                <span className="node-state" title={t(on ? "chain.on" : "chain.bypass")}>
                  {t(on ? "chain.on" : "chain.bypassShort")}
                </span>
              </div>
            </div>
            {index < orderedPedals.length - 1 && (
              <div className={`chain-link${signalHot && (!gateClosed || index < gateIndex) ? " signal-hot" : ""}`} id={`chain-link-${index}`} aria-hidden="true" />
            )}
          </Fragment>
        );
      })}
      {session.hostKind === "standalone" && s.device?.online && s.device.muted && (
        <button className="input-hint" id="input-hint" type="button" onClick={openAudioFromHint}>{t("device.inputHint")}</button>
      )}
    </nav>
  );
}
