import { useEffect, useRef, useState } from "react";
import { deviceTiming, driverLabel } from "../state/audioDevice.js";
import { MAX_SCALE, MIN_SCALE, scaleOptions, shownScale } from "../state/uiScale.js";

const LED_COUNT = 24;
const percent = scale => `${Math.round(scale * 100)}%`;

function Meter({ channel, peak, db, children }) {
  const [held, setHeld] = useState(0);
  const lit = Math.round(Math.min(1, Math.max(0, peak)) * LED_COUNT);
  const peakIndex = Math.min(LED_COUNT - 1, Math.round(held * LED_COUNT) - 1);
  const holdUntil = useRef(0);
  const currentPeak = useRef(peak);
  useEffect(() => {
    currentPeak.current = peak;
    if (peak > 0.02 && peak >= held) {
      holdUntil.current = performance.now() + 400;
      setHeld(peak);
    }
  }, [peak, held]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (performance.now() >= holdUntil.current) setHeld(value => value < 0.02 ? 0 : Math.max(currentPeak.current, value * 0.88));
    }, 80);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="meter-item">
      <span className="meter-lbl">{channel.toUpperCase()}</span>
      <div className="led-meter-well" id={`meter-${channel}`} aria-hidden="true">
        {Array.from({ length: LED_COUNT }, (_, index) => {
          const color = index >= 21 ? "ruby" : index >= 16 ? "amber" : "green";
          const state = index < lit ? ` on-${color}` : index === peakIndex && held > 0.06 ? " peak-hold" : "";
          return <span key={index} id={`meter-${channel}-${index}`} className={`led-seg${state}`} />;
        })}
      </div>
      <span id={`meter-${channel}-db`} className="meter-db">{(Number.isFinite(db) ? db : -60).toFixed(1)} dB</span>
      {children}
    </div>
  );
}

function ResizeGrip({ session, shown }) {
  const { t, setUiScale } = session;
  const drag = useRef(null);
  return (
    <div className="vst-resize-grip" id="vst-resize-grip" title={`${t("scale.label")} (${percent(MIN_SCALE)} – ${percent(MAX_SCALE)})`}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, scale: shown, moved: false };
      }}
      onPointerMove={event => {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const distance = event.clientX - drag.current.x;
        // A plain click on a shrunk window must not replace the saved scale.
        if (!drag.current.moved && Math.abs(distance) < 3) return;
        drag.current.moved = true;
        setUiScale(drag.current.scale + distance / 650);
      }}
      onLostPointerCapture={() => { drag.current = null; }}
    />
  );
}

export function StatusBar({ session, fit }) {
  const {
    t, s, meter, playing, actual, target, engineLead, engineWarn, hostKind, hasBuffer,
    playPreview, resetClip, toggleBypass, toggleOutputMute, toggleDiSim
  } = session;
  const browser = hostKind === "browser";
  const simControl = browser && !playing;
  const live = simControl ? s.diSimActive : !s.chainBypass;
  const info = [actual, target, engineLead, engineWarn].filter(Boolean).join(" · ");
  const device = hostKind === "standalone" && s.device?.online ? s.device : null;
  const prefix = device && `${driverLabel(device.driver)} · ${device.output}`;
  const shown = shownScale(s.uiScale, fit);
  const scaleTitle = shown === s.uiScale ? t("scale.label") : t("scale.shrunk", { scale: percent(s.uiScale) });

  return (
    <footer className="statusbar">
      <div className="meters-group">
        <Meter channel="in" peak={meter.inPeak} db={meter.inDb} />
        <Meter channel="out" peak={meter.outPeak} db={meter.outDb}>
          <button className={`clip-lamp${s.clipped ? " latched" : ""}`} id="clip-lamp"
            title={t("meter.resetClip")} aria-label={t("meter.resetClip")} onClick={resetClip}>CLIP</button>
        </Meter>
      </div>
      <div className={`status-right${device ? " with-device" : ""}`}>
        {browser && hasBuffer() && (
          <button className={`status-pill${playing ? " ok" : ""}`} title={t("preview.hasFile")} onClick={playPreview}>
            <i />{playing ? t("preview.stop") : t("preview.play")}
          </button>
        )}
        <button className={`status-pill${live ? " ok" : ""}`} id="live-chain-pill" aria-pressed={live}
          title={simControl ? t("sim.di") : t("bypass.live")} onClick={simControl ? toggleDiSim : toggleBypass}>
          <i /><span>{t(simControl ? "sim.di" : !live ? "bypass.dry" : "bypass.live")}</span>
        </button>
        <button className={`status-pill${s.outputMuted ? " muted" : ""}`} id="mute-pill"
          aria-pressed={s.outputMuted} onClick={toggleOutputMute}>
          <i /><span id="mute-pill-lbl">{t(s.outputMuted ? "mute.on" : "mute.off")}</span>
        </button>
        <div className="dsp-readout" title={info}>
          {device && <span className="status-device" title={prefix}>{device.muted ? "IN OFF · " : ""}{prefix}</span>}
          <span id="dsp-rate-lbl">{device ? `· ${deviceTiming(device, s.dspLatency)}` : actual}</span>
          <span className="dsp-divider">|</span>
          <span id="dsp-cpu-lbl">CPU {s.cpu == null ? "—" : `${Math.round(s.cpu)}%`}</span>
        </div>
        <select className="scale-select" id="vst-scale-select" value={shown}
          aria-label={t("scale.label")} title={scaleTitle} onChange={event => session.setUiScale(Number(event.target.value))}>
          {scaleOptions(shown).map(scale => <option key={scale} value={scale}>{percent(scale)}</option>)}
        </select>
      </div>
      <ResizeGrip session={session} shown={shown} />
    </footer>
  );
}
