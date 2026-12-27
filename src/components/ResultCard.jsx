import { useI18n } from "../I18nProvider.jsx";
import { clone, normalizeChainOrder } from "../engine/rig.js";
import { suggestionReasons } from "../state/reasons.js";
import { applyLocks } from "../state/session.js";
import { cabinetLabel, countActiveLocks, gainLabel } from "./modalRig.js";

function lockSummary({ lang, s }) {
  const tr = lang === "tr";
  const count = countActiveLocks(s.locks);
  if (!count) return tr
    ? "Kilit yok, zincir ve kabin değişecek"
    : "No locks are on. The whole tone will change, including the cabinet.";
  const details = [
    s.locks.cab && (tr ? "Kabin kilitli" : "Cab Locked"),
    s.locks.inTrim && (tr ? "Giriş kilitli" : "Input Trim Locked")
  ].filter(Boolean).join(" · ");
  const summary = tr ? `${count} etkin kilit korunuyor` : `${count} ${count === 1 ? "lock" : "locks"} kept`;
  return `🔒 ${summary}${details ? ` (${details})` : ""}`;
}

function Reasons({ rig, session }) {
  const { trait } = useI18n();
  const { s, t, cabLabel } = session;
  const applied = applyLocks(clone(rig), session.rig, s.locks);
  const reasons = suggestionReasons(rig, applied, s.locks, cabLabel).map(trait);
  const kept = reasons.some(({ effect }) => effect.includes("🔒"));
  return (
    <details className="result-reasons">
      <summary>{t("why")}{reasons.length > 0 && ` (${reasons.length})`}</summary>
      {reasons.length ? <ul>
        {reasons.map(({ cue, effect }, index) => <li key={index}><strong>{cue}</strong><span>{effect}</span></li>)}
      </ul> : <p>{t("emptyTraits")}</p>}
      {kept && <p>{t("why.kept")}</p>}
    </details>
  );
}

export function ResultCard({ rig, session, variant, children }) {
  const { t, lang, s } = session;
  const tr = lang === "tr";
  const name = rig ? t(`model.${rig.decision.modelId}.name`) : "—";
  const channel = rig ? t(`channel.${rig.ampChannel}`) : "—";
  const chain = rig && normalizeChainOrder(rig.chainOrder)
    .filter((id) => id === "cab" && s.locks.cab ? session.rig.enabled.cab : rig.enabled[id])
    .map((id) => t(`short.${id}`)).join(" → ");
  const note = rig && t("result.line", { honesty: t(rig.decision.honestyKey), blocks: t("chain.blocks", { chain }) });

  if (variant === "reference" || children) {
    return (
      <div className="rack-module reference-result">
        <div title={note}>
          <div className="reference-match">
            {tr ? "Önerilen ton" : "Suggested Match"}: {name}{rig && ` (${channel} · ${gainLabel(rig, session)})`}
          </div>
          <div className="reference-locks">{lockSummary(session)}</div>
          {rig && <p className="result-touchup">{t("result.touchup")}</p>}
          {rig && <Reasons rig={rig} session={session} />}
        </div>
        {children}
      </div>
    );
  }

  return (
    <div className="rig-summary describe-result" title={note}>
      <div className="rig-row">
        <span className="rig-key">{tr ? "Eşleşen karakter" : "Matched character"}</span>
        <span className="rig-val">{name}</span>
      </div>
      <div className="rig-row">
        <span className="rig-key">{t("amp.channel")}</span>
        <span className="rig-val">{channel}{rig && ` (${gainLabel(rig, session)})`}</span>
      </div>
      <div className="rig-row">
        <span className="rig-key">{tr ? "Kabin profili" : "Cabinet Profile"}</span>
        <span className="rig-val">{rig ? cabinetLabel(rig, session) : "—"}</span>
      </div>
    </div>
  );
}
