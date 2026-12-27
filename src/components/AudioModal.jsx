import { Modal } from "./Modal.jsx";
import { latencyMs } from "../state/format.js";
import { channelOptions, driverDefaults, driverLabel, needsConnection, reportedLatency } from "../state/audioDevice.js";

function DeviceField({ label, value, options, onChange, disabled }) {
  return (
    <label className="device-field">
      <span className="modal-label">{label}</span>
      <select className="hw-select" value={value ?? ""} disabled={disabled || !options.length}
        onChange={event => onChange(event.target.value)}>
        {!options.length && <option value="">—</option>}
        {options.map(item => <option key={item.value} value={item.value} disabled={item.disabled}>{item.label}</option>)}
      </select>
    </label>
  );
}

function StandaloneAudioModal({ session }) {
  const { s, t, meter, audioCommand, patchAudioDraft, closeModal } = session;
  const { device: active, deviceList: list, audioDraft: draft, audioBusy, audioError } = s;
  const busy = !!audioBusy;
  const drivers = list?.drivers || [];
  const type = drivers.find(item => item.id === draft.driver);
  const connecting = needsConnection(active, draft);
  const changed = !connecting && ["sr", "buf", "inMask", "outMask"].some(key => draft[key] !== active[key]);
  const canApply = connecting ? type?.outputs.includes(draft.output) : changed;
  const names = items => items.map(value => ({ value, label: value || "—" }));
  const formats = (items, current, label) => [...new Set([...items, current])].sort((a, b) => a - b)
    .map(value => ({ value, label: label(value) }));
  const ms = reportedLatency(active, s.dspLatency);
  const error = ["format", "device"].includes(audioError) ? t(`device.${audioError}`) : audioError;
  const level = Math.min(100, Math.max(0, (meter.inDb + 60) / 0.6));
  return (
    <Modal session={session} name="audio" title={t("device.title")} note={session.actual}
      footer={<>
        <button className="btn" type="button" disabled={busy} onClick={() => audioCommand("list")}>{t("device.refresh")}</button>
        <div className="modal-actions">
          <button className="btn" type="button" onClick={closeModal}>{t("modal.close")}</button>
          <button className="btn btn-primary" type="button" disabled={busy || !canApply}
            onClick={() => audioCommand(connecting ? "connect" : "apply")}>
            {t(busy ? "device.busy" : connecting ? "device.connect" : "device.apply")}
          </button>
        </div>
      </>}>
      <div className="device-current">
        <span className={`device-led${active?.online ? " on" : ""}`} />
        <span>{t("device.connected")}</span>
        <strong title={session.actual}>{session.actual}</strong>
      </div>
      {active?.fallback && <p className="form-error" role="status">{t("device.fallback")}</p>}
      {error && <p className="form-error" role="alert">{t("device.error")} {error}</p>}
      <DeviceField label={t("device.driver")} disabled={busy} value={draft.driver}
        options={drivers.map(item => ({ value: item.id, label: driverLabel(item.id), disabled: !item.outputs.length }))}
        onChange={id => patchAudioDraft(driverDefaults(drivers.find(item => item.id === id)))} />
      {list && !drivers.some(item => item.id === "ASIO" && item.outputs.length > 0) &&
        <p className="reference-note">{t("device.noAsio")}</p>}
      {type && <div className={type.separate ? "audio-format" : ""}>
        {type.separate && <DeviceField label={t("device.input")} value={draft.input} disabled={busy}
          options={names(["", ...type.inputs])} onChange={input => patchAudioDraft({ input })} />}
        <DeviceField label={t(type.separate ? "device.output" : "device.interface")} value={draft.output} disabled={busy}
          options={names(type.outputs)} onChange={output => patchAudioDraft(type.separate ? { output } : { input: output, output })} />
      </div>}
      {connecting ? <p className="reference-note">{t("device.next")}</p> : list?.online && <>
        <div className="audio-format">
          <DeviceField label={t("device.inChannels")} value={draft.inMask} disabled={busy || !active.input}
            options={channelOptions(list.inputNames, active.inMask)} onChange={inMask => patchAudioDraft({ inMask })} />
          <DeviceField label={t("device.outChannels")} value={draft.outMask} disabled={busy}
            options={channelOptions(list.outputNames, active.outMask)} onChange={outMask => patchAudioDraft({ outMask })} />
          <DeviceField label={t("device.rate")} value={draft.sr} disabled={busy}
            options={formats(list.rates, active.sr, n => `${n} Hz`)} onChange={sr => patchAudioDraft({ sr: Number(sr) })} />
          <DeviceField label={t("device.buffer")} value={draft.buf} disabled={busy}
            options={formats(list.buffers, active.buf, n => t("audio.samples", { n }))} onChange={buf => patchAudioDraft({ buf: Number(buf) })} />
        </div>
        {draft.inMask?.includes("11") && <p className="reference-note">{t("device.pair")}</p>}
        <div className="rig-summary device-meter">
          <div className="rig-row">
            <span className="rig-key">{t("device.level")}</span>
            <div className="device-track"><div style={{ width: `${level}%` }} /></div>
            <span className="rig-val">{meter.inDb.toFixed(1)} dB</span>
          </div>
          <div className="rig-row">
            <span className="rig-key">{t("device.latency")}</span>
            <span className="rig-val audio-latency">{ms == null ? "—" : `≈ ${ms.toFixed(1)} ms`}</span>
          </div>
        </div>
        {active.muted && <p className="device-caution" id="device-caution">{t("device.caution")}</p>}
        <div className="quick-prompts">
          <button type="button" className="btn" disabled={busy || changed || !active.input}
            aria-describedby={active.muted ? "device-caution" : undefined}
            onClick={() => audioCommand("monitor")}>{t(active.muted ? "device.monitor" : "device.silence")}</button>
          {active.panel && <button type="button" className="btn" disabled={busy || changed}
            onClick={() => audioCommand("panel")}>{t("device.panel")}</button>}
          <button type="button" className="btn" disabled={busy || changed || s.outputMuted || s.tunerMuted}
            onClick={() => audioCommand("test")}>{t("device.test")}</button>
        </div>
        <p className="reference-note">{t("device.warning")}</p>
      </>}
    </Modal>
  );
}

export function AudioModal({ session }) {
  if (session.hostKind === "vst3") return null;
  if (session.hostKind === "standalone") return session.s.modal === "audio" ? <StandaloneAudioModal session={session} /> : null;
  const { t, s, lang, patchAudioDraft, saveAudio } = session;
  const draft = s.audioDraft;
  const tr = lang === "tr";
  return (
    <Modal
      session={session}
      name="audio"
      title={`${t("audio.title")} & ${tr ? "Sürücü" : "DSP Engine"}`}
      note={t("audio.note")}
      footer={<>
        <span />
        <button className="btn btn-primary" type="button" title={t("audio.note")} onClick={saveAudio}>{t("audio.save")}</button>
      </>}
    >
      <div>
        <label className="modal-label" htmlFor="audio-driver">{t("audio.driver")}</label>
        <select className="hw-select" id="audio-driver" value={draft.driver} onChange={(event) => patchAudioDraft({ driver: event.target.value })}>
          {["ASIO", "CoreAudio", "WASAPI"].map((driver) => (
            <option key={driver} value={driver}>{driver} {tr ? "Düşük Gecikme" : "Low-Latency"}</option>
          ))}
        </select>
      </div>
      <div className="audio-format">
        <div>
          <label className="modal-label" htmlFor="audio-rate">{t("audio.rate")}</label>
          <select className="hw-select" id="audio-rate" value={draft.sr} onChange={(event) => patchAudioDraft({ sr: Number(event.target.value) })}>
            {[44100, 48000, 96000].map((rate) => <option key={rate} value={rate}>{rate} Hz</option>)}
          </select>
        </div>
        <div>
          <label className="modal-label" htmlFor="audio-buffer">{t("audio.buffer")}</label>
          <select className="hw-select" id="audio-buffer" value={draft.buf} onChange={(event) => patchAudioDraft({ buf: Number(event.target.value) })}>
            {[64, 128, 256, 512].map((n) => <option key={n} value={n}>{t("audio.samples", { n })}</option>)}
          </select>
        </div>
      </div>
      <div className="rig-summary" title={t("audio.note")}>
        <div className="rig-row">
          <span className="rig-key">{tr ? "Gidiş-dönüş gecikmesi" : "Roundtrip Latency"}</span>
          <span className="rig-val audio-latency">{t("audio.latency", { ms: latencyMs(draft).toFixed(1) })}</span>
        </div>
        <div className="rig-row">
          <span className="rig-key">{tr ? "Giriş empedansı" : "Input Impedance"}</span>
          <span className="rig-val">1 MΩ Hi-Z {tr ? "Enstrüman" : "Instrument"}</span>
        </div>
      </div>
    </Modal>
  );
}
