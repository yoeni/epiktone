import { version } from "../../package.json";
import { Modal } from "./Modal.jsx";

export function AboutModal({ session }) {
  const { t, closeModal } = session;
  return (
    <Modal
      session={session}
      name="about"
      title={t("about.title")}
      footer={<><span /><button className="btn" type="button" onClick={closeModal}>{t("modal.close")}</button></>}
    >
      <div className="about-text">
        <p>{t("about.version", { version })}<br />© 2026 Sezer Yıldırım</p>
        <p>{t("about.license")}</p>
        <p>{t("about.source")}: <span className="about-url">https://github.com/yoeni/epiktone</span></p>
        <p>{t("about.thirdParty")}</p>
        <p>{t("about.marks")}</p>
      </div>
    </Modal>
  );
}
