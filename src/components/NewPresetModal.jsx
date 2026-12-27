import { Modal, ModalActions } from "./Modal.jsx";

export function NewPresetModal({ session }) {
  const { t, s, lang, setNewName, createNamed, managePreset, setPresetMode, currentPresetTitle } = session;
  const native = session.hostKind !== "browser";
  const mode = s.presetMode;
  const title = native ? t(`library.${mode}`) : t("new.title");
  const error = s.newError || s.presetError;
  return (
    <Modal
      session={session}
      name="new"
      title={title}
      note={native ? t("library.note") : t("new.note")}
      footer={<>
        {mode === "saveAs" ? <span /> :
          <button className="btn" type="button" disabled={s.presetBusy} onClick={() => setPresetMode("saveAs")}>{t("library.saveAs")}</button>}
        <ModalActions session={session} onApply={createNamed} disabled={s.presetBusy}>
          {native ? title : t("new.create")}
        </ModalActions>
      </>}
    >
      {mode === "delete" ? (
        <p className="form-error">{t("library.confirm", { name: currentPresetTitle })}</p>
      ) : <>
        <label className="modal-label" htmlFor="new-preset-input">
          {lang === "tr" ? `${t("preset")} adı` : `${t("preset")} ${t("new.name")}`}
        </label>
        <input
          className="hw-input"
          id="new-preset-input"
          type="text"
          maxLength={64}
          disabled={s.presetBusy}
          value={s.newName}
          aria-invalid={!!s.newError}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            // Closing returns focus to the opener, which the same key press would click.
            event.preventDefault();
            createNamed();
          }}
        />
      </>}
      {native && mode === "saveAs" && <>
        <div className="quick-prompts">
          {["import", "export", ...(session.rig.presetId ? ["rename", "delete"] : [])].map(action => (
            <button key={action} className="btn" type="button" disabled={s.presetBusy}
              onClick={() => action === "import" || action === "export" ? managePreset(action) : setPresetMode(action)}>
              {t(`library.${action}`)}
            </button>
          ))}
        </div>
        <p className="reference-note">{t("library.note")}</p>
      </>}
      {error && <p className="form-error" role="alert">{t(`error.${error}`)}</p>}
    </Modal>
  );
}
