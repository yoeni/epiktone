import { useEffect, useRef } from "react";
import "./modals.css";

const FOCUSABLE = "button:enabled, select:enabled, textarea:enabled, input:enabled:not([hidden]), summary";

export function Modal({ session, name, wide, title, note, children, footer }) {
  const { s, t, closeModal } = session;
  const open = s.modal === name;
  const panel = useRef(null);
  const titleId = `${name}Title`;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const input = panel.current.querySelector(".hw-input, .hw-textarea, .hw-select");
    const target = input || panel.current.querySelector(".icon-btn");
    target.focus();
    if (input?.matches(".hw-input")) input.select();
    return () => previous?.focus();
  }, [open]);

  function keepFocus(event) {
    if (event.key !== "Tab") return;
    const controls = [...panel.current.querySelectorAll(FOCUSABLE)].filter((item) => item.offsetWidth);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return (
    <div
      className={`modal-overlay${open ? " open" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-description={note}
      onClick={(event) => { if (event.target === event.currentTarget) closeModal(); }}
      onKeyDown={keepFocus}
    >
      <div className={`modal-window${wide ? " wide" : ""}`} ref={panel}>
        <div className="modal-header">
          <h3 id={titleId} title={note}>{title}</h3>
          <button className="icon-btn" type="button" aria-label={t("modal.close")} onClick={closeModal}>✕</button>
        </div>
        <div className="modal-body">{open && children}</div>
        <div className="modal-footer">{open && footer}</div>
      </div>
    </div>
  );
}

export function ModalActions({ session, onApply, disabled, children }) {
  return (
    <div className="modal-actions">
      <button type="button" className="btn" onClick={session.closeModal}>{session.t("modal.cancel")}</button>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={onApply}>{children}</button>
    </div>
  );
}
