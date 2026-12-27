import { MODELS } from "../catalog/palette.js";
import { Modal } from "./Modal.jsx";
import { cabinetLabel, countActiveLocks, gainLabel } from "./modalRig.js";

const GROUPS = ["all", "clean", "edge", "lead", "atmosphere"];

export function PaletteModal({ session }) {
  const { t, s, lang, closeModal, setPaletteGroup, applyPalette } = session;
  return (
    <Modal
      session={session}
      name="palette"
      wide
      title={t("palette.title")}
      note={t("palette.note")}
      footer={<>
        <span />
        <button type="button" className="btn" onClick={closeModal}>{t("modal.close")}</button>
      </>}
    >
      <div className="modal-between">
        <div className="segmented" role="group" aria-label={t("palette.title")}>
          {GROUPS.map((group) => (
            <button
              key={group}
              type="button"
              className={`seg-btn${s.paletteGroup === group ? " active" : ""}`}
              aria-pressed={s.paletteGroup === group}
              onClick={() => setPaletteGroup(group)}
            >{t(`group.${group}`)}</button>
          ))}
        </div>
        <span className="palette-locks" title={t("palette.note")}>
          {lang === "tr" ? "KORUNAN KİLİTLER" : "LOCKS KEPT"}: {countActiveLocks(s.locks)}
        </span>
      </div>
      <div className="palette-grid">
        {s.modal === "palette" && MODELS.filter((model) => s.paletteGroup === "all" || model.group === s.paletteGroup).map((model) => (
          <button key={model.id} type="button" className="palette-card" title={t(`model.${model.id}.blurb`)} onClick={() => applyPalette(model)}>
            <div className="modal-between">
              <strong>{t(`model.${model.id}.name`)}</strong>
              <span className="slot-pill">{t(`group.${model.group}`)}</span>
            </div>
            <div className="palette-voice">
              {t("short.amp")}: {t(`channel.${model.ampChannel}`)} · {gainLabel(model, session)} · {cabinetLabel(model, session)}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}
