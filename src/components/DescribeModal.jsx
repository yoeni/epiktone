import { useEffect } from "react";
import { Modal, ModalActions } from "./Modal.jsx";
import { ResultCard } from "./ResultCard.jsx";

const PROMPTS = {
  en: [
    ["clean jazz", "clean glassy studio jazz with warm chorus"],
    ["blues crunch", "british plexi blues crunch with tight bottom"],
    ["tape solo lead", "singing tape echo solo lead"],
    ["shoegaze wall", "ambient shoegaze wall of dimension chorus"],
    ["djent tight", "modern djent tight high-gain gate"]
  ],
  tr: [
    ["temiz caz", "sıcak koruslu, parlak ve temiz stüdyo caz tonu"],
    ["blues kırığı", "sıkı baslı İngiliz plexi blues kırığı"],
    ["bant yankılı solo", "bant yankılı, uzayan solo"],
    ["shoegaze duvarı", "shoegaze, duvar gibi geniş korus"],
    ["sıkı djent", "modern djent, sıkı yüksek gain, sert kapı"]
  ]
};

export function DescribeModal({ session }) {
  const { t, s, lang, suggestions, setDescribeText, runDescribe, applyDescribed } = session;
  const tr = lang === "tr";
  const open = s.modal === "describe";

  useEffect(() => {
    if (!open || s.describeMapped || s.describeError) return;
    if (!s.describeText) {
      setDescribeText(tr
        ? "sıcak İngiliz blues kırığı, sıkı baslar ve hafif plate reverb"
        : "warm british blues edge-of-breakup crunch with tight lows and subtle plate");
    }
    runDescribe();
  }, [open, s, tr, setDescribeText, runDescribe]);

  function mapText(text) {
    setDescribeText(text);
    runDescribe();
  }

  return (
    <Modal
      session={session}
      name="describe"
      title={tr ? "Tonu tarif et" : "Describe your tone"}
      note={`${t("describe.title")} · ${t("describe.note")}`}
      footer={<>
        <select className="prompt-library" value="" aria-label={t("describe.map")} title={t("describe.note")} onChange={(event) => mapText(event.target.value)}>
          <option value="" disabled>{tr ? "ÖRNEK TARİFLER" : "EXAMPLES"}</option>
          {suggestions.map((text) => <option key={text} value={text}>{text}</option>)}
        </select>
        <ModalActions session={session} onApply={applyDescribed} disabled={!s.describeMapped}>{t("describe.apply")}</ModalActions>
      </>}
    >
      <textarea
        className="hw-textarea"
        rows={3}
        aria-label={t("describe.prompt")}
        aria-invalid={!!s.describeError}
        value={s.describeText}
        placeholder={t("describe.placeholder")}
        onChange={(event) => mapText(event.target.value)}
      />
      <div className="quick-prompts">
        {PROMPTS[lang].map(([label, text]) => (
          <button key={label} className="btn" type="button" title={text} onClick={() => mapText(text)}>{label}</button>
        ))}
      </div>
      {s.describeError && <p className="form-error" role="alert">{t(`error.${s.describeError}`)}</p>}
      <ResultCard rig={s.describeMapped} session={session} />
    </Modal>
  );
}
