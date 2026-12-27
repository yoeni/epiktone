import { RIFF_SECONDS } from "../state/riff.js";

// Offer under a finished suggestion, and the reason when a take failed.
export function RiffOffer({ session }) {
  const { s, t, riffAvailable, recordRiff } = session;
  if (!s.pendingMapped || riffAvailable === "hidden") return null;
  if (riffAvailable === "needsApp") return <p className="reference-note">{t("riff.needsApp")}</p>;
  return (
    <div className="rack-module riff-offer">
      <div>
        <strong>{t("riff.offer")}</strong>
        <p>{t("riff.offerNote")}</p>
        {s.riff.error && <p className="form-error" role="alert">{t(`error.${s.riff.error}`)}</p>}
      </div>
      <button type="button" className="btn" disabled={s.analyzing} onClick={recordRiff}>
        <i className="riff-dot" aria-hidden="true" />{t(s.riff.error ? "riff.again" : "riff.record")}
      </button>
    </div>
  );
}

function Recording({ riff, t }) {
  const fill = Math.max(0, Math.min(100, (riff.peakDb + 60) / 60 * 100));
  return (
    <>
      <div className="riff-head">
        <i className="riff-dot live" aria-hidden="true" />
        <strong role="status">{t("riff.recording")}</strong>
        <span className="riff-time">{t("riff.time", { sec: riff.seconds.toFixed(1), max: RIFF_SECONDS })}</span>
      </div>
      <p>{t("riff.play")}</p>
      <div className="riff-meter">
        <div className="device-track" role="meter" aria-label={t("riff.level")} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(riff.peakDb)}>
          <div style={{ width: `${fill}%` }} />
        </div>
        <span className={riff.clipped ? "hot" : ""}>{t("riff.clip")}</span>
      </div>
    </>
  );
}

function Compare({ riff, t, hearRiff }) {
  const { beforeDb, afterDb } = riff.result;
  return (
    <>
      <div className="riff-head">
        <strong>{t("riff.ready")}</strong>
        <div className="segmented" role="group" aria-label={t("riff.ready")}>
          {["before", "after"].map((side) => (
            <button key={side} type="button" className={`seg-btn${riff.heard === side ? " active" : ""}`}
              aria-pressed={riff.heard === side} onClick={() => hearRiff(side)}>{t(`riff.${side}`)}</button>
          ))}
        </div>
      </div>
      <p className="riff-result">{t("riff.error", { before: beforeDb.toFixed(1), after: afterDb.toFixed(1) })}</p>
      <p>{t("riff.compareNote")}</p>
      {riff.notes.map((id) => <p key={id} className="riff-note">{t(`riff.note.${id}`)}</p>)}
    </>
  );
}

export function RiffPanel({ session }) {
  const { s: { riff }, t, hearRiff } = session;
  return (
    <div className="rack-module riff-panel">
      {riff.stage === "recording" && <Recording riff={riff} t={t} />}
      {(riff.stage === "starting" || riff.stage === "working") && (
        <p className="riff-head" role="status">
          <span className="btn-spinner" aria-hidden="true" />{t(riff.stage === "starting" ? "riff.starting" : `riff.step.${riff.step || "render"}`)}
        </p>
      )}
      {riff.stage === "differs" && <>
        <strong role="alert">{t("riff.differs")}</strong>
        <p>{t("riff.differsNote")}</p>
      </>}
      {riff.stage === "compare" && <Compare riff={riff} t={t} hearRiff={hearRiff} />}
    </div>
  );
}

export function RiffActions({ session }) {
  const { s: { riff }, t, cancelRiff, finishRiff, recordRiff, acceptDifferent, applyRiff } = session;
  const next = {
    recording: ["riff.stop", finishRiff],
    differs: ["riff.again", recordRiff],
    compare: ["riff.keep", applyRiff]
  }[riff.stage];
  return (
    <div className="modal-actions riff-actions">
      <button type="button" className="btn" onClick={cancelRiff}>{t(riff.stage === "compare" ? "riff.discard" : "riff.cancel")}</button>
      {riff.stage === "differs" && <button type="button" className="btn" onClick={acceptDifferent}>{t("riff.anyway")}</button>}
      {next && <button type="button" className="btn btn-primary" onClick={next[1]}>{t(next[0])}</button>}
    </div>
  );
}
