import { useEffect, useLayoutEffect, useRef } from "react";

export function ParamContextMenu({ session }) {
  const { t, s, contextMenu, closeContextMenu, toggleParamLock, assignMidiCc, copyParamValue } = session;
  const menuRef = useRef(null);

  useLayoutEffect(() => {
    if (!contextMenu) return;
    const menu = menuRef.current;
    const shell = menu.offsetParent;
    const rect = shell.getBoundingClientRect();
    // Convert viewport coordinates before clamping, including the extra mapped-CC row.
    const x = (contextMenu.x - rect.left) * shell.offsetWidth / rect.width;
    const y = (contextMenu.y - rect.top) * shell.offsetHeight / rect.height;
    menu.style.left = `${Math.max(8, Math.min(x, shell.clientWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, shell.clientHeight - menu.offsetHeight - 8))}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    function onDown(event) {
      if (!menuRef.current.contains(event.target)) closeContextMenu();
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [contextMenu, closeContextMenu]);

  if (!contextMenu) return <div className="hw-context-menu" id="hw-context-menu" hidden />;
  const { targetKey, label, value, defaultValue, onCommit, canLock = true, locked, onToggleLock } = contextMenu;
  const isLocked = onToggleLock ? locked : !!s.locks.params[targetKey];
  const mappedCc = s.midiMap[targetKey];

  function item(text, sub, action, disabled = false) {
    return (
      <button className="ctx-item" role="menuitem" disabled={disabled} onClick={() => {
        action();
        closeContextMenu();
      }}>
        <span>{text}</span>
        {sub && <span className="sub">{sub}</span>}
      </button>
    );
  }

  return (
    <div ref={menuRef} className="hw-context-menu open" id="hw-context-menu" role="menu" aria-label={label}>
      <div className="ctx-header">
        <span>{label}</span>
        <span>{t(isLocked ? "lock.active" : "ctx.param")}</span>
      </div>
      {canLock && item(isLocked ? `🔓 ${t("lock.unlockParam")}` : `🔒 ${t("lock.param")}`, isLocked && t("chain.on"),
        onToggleLock || (() => toggleParamLock(targetKey)))}
      {item(t("ctx.midiLearn"), mappedCc || t("ctx.assign"), () => assignMidiCc(targetKey, "listen"))}
      {mappedCc && item(t("ctx.clear"), mappedCc, () => assignMidiCc(targetKey, null))}
      <p className="ctx-note">{t("ctx.midiNote")}</p>
      <div className="ctx-sep" />
      {item(t("ctx.reset"), t("ctx.doubleClick"), () => onCommit(defaultValue), isLocked || !onCommit || defaultValue == null)}
      {item(t("ctx.copy"), "", () => copyParamValue(value))}
      {item(t("ctx.paste"), s.clipboardValue == null ? "" : String(s.clipboardValue),
        () => onCommit(s.clipboardValue), isLocked || !onCommit || s.clipboardValue == null)}
    </div>
  );
}
