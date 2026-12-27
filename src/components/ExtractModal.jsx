import { useEffect, useState } from "react";
import { Modal } from "./Modal.jsx";
import { ReferenceSpectrum } from "./ReferenceSpectrum.jsx";
import { ResultCard } from "./ResultCard.jsx";
import { RiffActions, RiffOffer, RiffPanel } from "./RiffPanel.jsx";
import { riffActive } from "../state/riff.js";

function ReferencePipeline({ session }) {
  const { s, t } = session;

  return (
    <div className="pipeline-steps" aria-live="polite">
      {["read", "stem", "measure", "map"].map((key) => {
        const { state, label } = s.refSteps[key];
        const failed = s.refError && (state === "run" || label === "stopped");
        let status = state === "run" ? "running" : state;
        if (failed) status = "failed";
        if (status === "skip") status = "done skip";
        const description = t(`stepLabel.${label}`);
        return (
          <div key={key} className={`pipe-step ${status}`} role="group" title={description} aria-label={`${t(`step.${key}`)}: ${description}`}>
            <i />
            <span className="pipe-name">{t(`step.${key}`)}</span>
            {(state === "run" || failed) && <span className="pipe-status">{description}</span>}
          </div>
        );
      })}
    </div>
  );
}

function RecordingInput({ session, busy }) {
  const { t, s, songInput, songLabel, chooseSong, setDragOver, dropSong } = session;
  return (
    <>
      <input
        ref={songInput}
        type="file"
        accept=".wav,.mp3,.flac,.ogg,.m4a,audio/*"
        hidden
        disabled={busy}
        onChange={(event) => {
          chooseSong(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        className={`file-drop${s.dragOver ? " dragover" : ""}`}
        disabled={busy}
        aria-label={t("ref.drop")}
        title={s.pendingFile ? songLabel : t("ref.drop")}
        onClick={() => songInput.current?.click()}
        onDragEnter={(event) => { event.preventDefault(); if (!busy) setDragOver(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          if (!busy) dropSong(event.dataTransfer.files?.[0]);
        }}
      >
        <strong>{s.pendingFile ? songLabel : t("ref.drop")}</strong>
        <span>{t("ref.dropHint")}</span>
      </button>
    </>
  );
}

// m:ss since `running` turned on; resets when it turns off.
function useElapsed(running) {
  const [start, setStart] = useState(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!running) {
      setStart(null);
      return undefined;
    }
    const t0 = Date.now();
    setStart(t0);
    setNow(t0);
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [running]);
  const sec = start ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export function ExtractModal({ session }) {
  const {
    t, s, lang,
    analyzeReference, cancelAnalysis, installAnalyzerComponent, cancelInstall, applyMapped, setSourceMode, closeModal
  } = session;
  const tr = lang === "tr";
  const riffing = riffActive(s);
  const busy = s.analyzing || s.installingAnalyzer || riffing;
  const showInstall = s.installingAnalyzer || s.refCanInstall;
  const mapped = s.pendingMapped;
  const elapsed = useElapsed(s.analyzing);
  const splitting = s.analyzing && s.refSteps.stem.state === "run";
  const step = s.refProgress;
  const progress = step && [t(`refStage.${step.stage}`), step.item, step.percent >= 0 ? `${step.percent}%` : ""].filter(Boolean).join(" ");

  return (
    <Modal
      session={session}
      name="extract"
      wide
      title={tr ? "Referans kaydı eşle" : "Match a reference recording"}
      note={`${t("ref.title")} · ${t("ref.note")}`}
      footer={riffing ? <RiffActions session={session} /> : <>
        <button className="btn" type="button" disabled={busy} aria-busy={s.analyzing} onClick={analyzeReference}>
          {s.analyzing
            ? <><span className="btn-spinner" aria-hidden="true" />{t("ref.working", { time: elapsed })}</>
            : mapped ? (tr ? "Tekrar ölç" : "Measure again") : t("ref.measure")}
        </button>
        <div className="modal-actions">
          {s.analyzing
            ? <button type="button" className="btn" onClick={cancelAnalysis}>{t("ref.cancel")}</button>
            : <button type="button" className="btn" onClick={closeModal}>{t("modal.close")}</button>}
          <button type="button" className="btn btn-primary" disabled={!mapped || busy} onClick={applyMapped}>{t("ref.apply")}</button>
        </div>
      </>}
    >
      <div className="modal-between reference-sources">
        <div className="segmented" role="group" aria-label={t("ref.modeLabel")} title={t("ref.modeHint")}>
          {["guitar", "mix"].map((mode) => (
            <button
              key={mode}
              type="button"
              className={`seg-btn${s.sourceMode === mode ? " active" : ""}`}
              aria-pressed={s.sourceMode === mode}
              disabled={busy}
              onClick={() => { if (s.sourceMode !== mode) setSourceMode(mode); }}
            >{mode === "mix" ? `${t("ref.modeMix")} (Demucs)` : t("ref.modeGuitar")}</button>
          ))}
        </div>
        <RecordingInput session={session} busy={busy} />
      </div>
      <ReferenceSpectrum session={session} />
      {riffing ? <RiffPanel session={session} /> : <>
      <ReferencePipeline session={session} />
      {splitting && <p className="reference-note" role="status">{progress || t("refStage.start")} · {t("ref.demucsHint")}</p>}
      {s.refError && (
        <p className="form-error" role="alert">
          {s.refError === "needSource" ? t("ref.needSource") : t(`error.${s.refError}`)}
          {s.refErrorDetail && <span>{s.refErrorDetail}</span>}
        </p>
      )}
      {showInstall && (
        <div className="reference-install">
          <div>
            <p className="reference-note" role="status">
              {s.installingAnalyzer ? <>{t("ref.installing")} {progress} · {t("ref.installKeepOpen")}</> : t("ref.installInfo")}
            </p>
            {!s.installingAnalyzer && <p className="install-license">{t("ref.installLicense")}</p>}
          </div>
          {s.installingAnalyzer
            ? <button className="btn" type="button" onClick={cancelInstall}>{t("ref.installCancel")}</button>
            : <button className="btn btn-primary" type="button" disabled={busy} onClick={installAnalyzerComponent}>{t("ref.install")}</button>}
        </div>
      )}
      {s.refNotice === "guitar" && s.pendingFile && mapped && <p className="reference-note">{t("ref.guitarStatus")}</p>}
      <ResultCard rig={mapped?.rig} session={session} variant="reference" />
      <RiffOffer session={session} />
      </>}
    </Modal>
  );
}
