import { STRINGS } from "../catalog/strings.js";

const STROBE_DOTS = Array.from({ length: 21 }, (_, index) => <i key={index} />);

export function TunerDrawer({ session }) {
  const { t, lang, s, tunerFrame, cursor, tunerHot, setTargetString, toggleTunerMute } = session;
  const denied = s.tunerHint === "denied";
  const detected = !denied && tunerFrame?.freq > 0 && Number.isFinite(tunerFrame.cents);
  const hint = t(`tuner.${s.tunerHint}`);
  const automatic = s.targetString == null;
  const autoLabel = lang === "tr" ? "Otomatik tel seçimi" : "Automatic string selection";
  const lockLabel = lang === "tr" ? "Tele kilitle" : "Lock to string";
  const reference = s.targetString ?? (detected ? tunerFrame.target : null);
  const target = reference ? `${reference.n} · ${reference.f.toFixed(2)} Hz` : autoLabel;
  const tracked = automatic && detected ? tunerFrame.autoString?.n : null;
  const cents = detected ? `${tunerFrame.cents >= 0 ? "+" : ""}${tunerFrame.cents.toFixed(1)}` : "";
  const state = tunerHot ? t("tuner.lock") : t("tuner.tune");
  const reading = detected ? t("tuner.cents", { cents, state, note: target }) : hint;
  const message = denied || s.tunerHint === "idle" ? hint : t(`tuner.${tunerFrame?.status || "noSignal"}`);

  return (
    <section className={`tuner-drawer${s.tunerOpen ? " open" : ""}`} id="tuner-drawer" aria-hidden={!s.tunerOpen} aria-label={t("tuner")}>
      <div className="tuner-inner" data-tuning={detected ? (tunerHot ? "locked" : "tune") : "idle"} title={hint}>
        <div className="tuner-note-block" title={reading}>
          <span className="tuner-note" id="tuner-note">{detected ? tunerFrame.note : reference?.n ?? "—"}</span>
          <span className="tuner-freq" id="tuner-freq">
            {detected ? `${tunerFrame.freq.toFixed(2)} → ` : ""}{target}
          </span>
          <span className="tuner-cents" id="tuner-cents" role={denied ? "status" : undefined}>
            {detected ? `${cents} ct · ${state.toLocaleUpperCase(lang)}` : message}
          </span>
        </div>
        <div className="tuner-meter-wrap" aria-hidden="true">
          <div className="tuner-scale"><span>-50</span><span>-25</span><span>0</span><span>+25</span><span>+50</span></div>
          <div className="tuner-track">
            <div className="tuner-strobe-dots" style={detected ? {
              animationDirection: tunerFrame.cents < 0 ? "reverse" : "normal",
              animationDuration: `${Math.max(0.22, 12 / Math.abs(tunerFrame.cents || 1))}s`
            } : undefined}>{STROBE_DOTS}</div>
            <div className="tuner-center-tick" />
            <div className="tuner-needle" id="tuner-needle" style={{ left: `${detected ? cursor : 50}%` }} />
          </div>
        </div>
        <div className="tuner-actions">
          <div className="tuner-strings" id="tuner-strings" role="group" aria-label={t("tuner.target")}>
            <button
              type="button"
              className={`string-pill tuner-auto${automatic ? " active" : ""}`}
              aria-label={autoLabel}
              aria-pressed={automatic}
              title={autoLabel}
              disabled={!s.tunerOpen}
              onClick={() => setTargetString(null)}
            >{lang === "tr" ? "OTO" : "AUTO"}</button>
            {STRINGS.map((string) => (
              <button
                key={string.n}
                type="button"
                className={`string-pill${s.targetString?.n === string.n ? " active" : ""}`}
                aria-label={`${lockLabel}: ${string.n}`}
                aria-pressed={s.targetString?.n === string.n}
                aria-current={tracked === string.n ? "true" : undefined}
                title={`${lockLabel}: ${string.n} · ${string.f.toFixed(2)} Hz`}
                disabled={!s.tunerOpen}
                onClick={() => setTargetString(string)}
              >{string.n === "E4" ? "e" : string.n[0]}</button>
            ))}
          </div>
          <button
            className={`toggle-pill${s.tunerMuted ? " on" : ""}`}
            id="tuner-mute-btn"
            type="button"
            data-i18n="mute_out"
            aria-pressed={s.tunerMuted}
            disabled={!s.tunerOpen}
            onClick={toggleTunerMute}
          >{t("tuner.mute")}</button>
        </div>
      </div>
    </section>
  );
}
