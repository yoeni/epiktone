import { useEffect, useMemo, useRef, useState } from "react";
import { formatValue } from "../state/format.js";

const TICKS = Array.from({ length: 21 }, (_, i) => {
  const angle = ((-135 + i * 13.5 - 90) * Math.PI) / 180;
  const major = i % 2 === 0;
  const x = (r) => (56 + Math.cos(angle) * r).toFixed(2);
  const y = (r) => (56 + Math.sin(angle) * r).toFixed(2);
  return {
    major,
    x1: x(43.5), y1: y(43.5),
    x2: x(major ? 49.5 : 47), y2: y(major ? 49.5 : 47)
  };
});

const KNURLS = Array.from({ length: 32 }, (_, i) => (
  <line key={i} x1="56" y1="21.5" x2="56" y2="25" stroke="#101014" strokeWidth="1.6" transform={`rotate(${i * 360 / 32} 56 56)`} />
));

function dialSvg(uid, norm, color, on) {
  const rotation = `rotate(${(-135 + norm * 270).toFixed(1)} 56 56)`;
  return (
    <svg className="knob-dial-svg" viewBox="0 0 112 112" aria-hidden="true">
      <defs>
        <linearGradient id={`cap-sheen-${uid}`} x1="18%" y1="12%" x2="84%" y2="88%">
          <stop offset="0%" stopColor="#3f3f4a" />
          <stop offset="46%" stopColor="#24242b" />
          <stop offset="100%" stopColor="#131317" />
        </linearGradient>
        <linearGradient id={`chamfer-ring-${uid}`} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor={on ? color : "#44444f"} stopOpacity="0.88" />
          <stop offset="55%" stopColor="#2a2a33" />
          <stop offset="100%" stopColor="#101014" />
        </linearGradient>
      </defs>
      {TICKS.map(({ major, ...points }, i) => (
        <line
          key={i} {...points} strokeLinecap="round" strokeWidth={major ? 1.55 : 1.05}
          stroke={on && i / 20 <= norm + 0.004 ? color : major ? "#4e4e5a" : "#2d2d35"}
        />
      ))}
      <text x="21" y="96" fill="#636370" fontFamily="JetBrains Mono" fontSize="7.5" fontWeight="700" textAnchor="middle">0</text>
      <text x="56" y="8.5" fill="#636370" fontFamily="JetBrains Mono" fontSize="7.5" fontWeight="700" textAnchor="middle">5</text>
      <text x="91" y="96" fill="#636370" fontFamily="JetBrains Mono" fontSize="7.5" fontWeight="700" textAnchor="middle">10</text>
      <circle cx="56" cy="56" r="37.5" fill="#0a0a0d" stroke="#050507" strokeWidth="1.2" />
      <circle cx="56" cy="57.5" r="35" fill="rgba(0,0,0,0.58)" />
      <g transform={rotation}>
        <circle cx="56" cy="56" r="34.2" fill="#2d2d35" stroke="#08080a" strokeWidth="1" />
        {KNURLS}
      </g>
      <circle cx="56" cy="56" r="28.2" fill={`url(#cap-sheen-${uid})`} stroke={`url(#chamfer-ring-${uid})`} strokeWidth="1.5" />
      <ellipse cx="49" cy="46" rx="13" ry="8" fill="rgba(255,255,255,0.055)" transform="rotate(-24 49 46)" />
      <g transform={rotation}>
        <rect x="54.7" y="29.5" width="2.6" height="14.5" rx="1.3" fill="#f0f0f5" />
        <rect x="54.7" y="29.5" width="2.6" height="6.5" rx="1.3" fill={on ? color : "#666672"} />
      </g>
    </svg>
  );
}

export function ParamBadges({ session, targetKey }) {
  const { s, t, toggleParamLock, toggleLockCab } = session;
  const cabLock = s.locks.cab && targetKey.startsWith("cab.");
  const midi = s.midiMap[targetKey];
  return (
    <>
      {(cabLock || s.locks.params[targetKey]) && (
        <span
          className="hw-micro-badge lock" title={t("lock.unlockParam")}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            if (cabLock) toggleLockCab();
            else toggleParamLock(targetKey);
          }}
        >🔒</span>
      )}
      {s.midiListening === targetKey
        ? <span className="hw-micro-badge learning">CC?</span>
        : midi != null && <span className="hw-micro-badge midi" title={`MIDI ${midi} · ${t("ctx.midiNote")}`}>{String(midi).replace(/\s/g, "")}</span>}
    </>
  );
}

export function Knob({ session, def, index, value, onCommit }) {
  const { s, t, lang, rig, selected, openContextMenu } = session;
  const { id, color } = selected;
  const on = !!rig.enabled[id];
  const targetKey = `${id}.${def.k}`;
  const paramId = `${id}:${index}`;
  const cabLocked = id === "cab" && s.locks.cab;
  const locked = !!(s.locks.params[targetKey] || cabLocked);
  const label = t(`param.${targetKey}`);
  const span = def.max - def.min;
  const norm = Math.min(1, Math.max(0, (value - def.min) / span));
  const svg = useMemo(() => dialSvg(`${id}-${index}`, norm, color, on), [id, index, norm, color, on]);
  const kilo = def.displayUnit === "kHz";
  const readout = kilo ? `${(value / 1000).toFixed(1)} kHz`
    : def.digits != null ? `${value.toFixed(def.digits)} ${def.unit}` : formatValue(def, value, lang);
  const dial = useRef(null);
  const drag = useRef(null);
  const [draft, setDraft] = useState(null);
  const editing = draft !== null;

  useEffect(() => {
    const node = dial.current;
    if (locked || editing) return;
    function wheel(event) {
      event.preventDefault();
      const delta = Math.max(event.shiftKey ? 0.003 * span : 0.022 * span, increment(def));
      onCommit(value + (event.deltaY < 0 ? delta : -delta));
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [def, value, span, onCommit, editing, locked]);

  function openMenu(event) {
    event.preventDefault();
    openContextMenu({
      x: event.clientX, y: event.clientY, targetKey, label, value,
      locked, onToggleLock: cabLocked ? session.toggleLockCab : undefined,
      defaultValue: def.def, onCommit
    });
  }

  function beginDrag(event, scrub) {
    if (locked || editing || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, value, scrub, started: !scrub };
  }

  function move(event) {
    const state = drag.current;
    if (!state || locked || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dy = state.y - event.clientY;
    if (!state.started && Math.abs(dy) <= 2) return;
    state.started = true;
    state.y = event.clientY;
    const step = event.shiftKey ? 0.001 : state.scrub ? 0.0045 : 0.0058;
    // Accumulate sub-step movement even when the engine rounds each commit.
    state.value = Math.min(def.max, Math.max(def.min, state.value + dy * step * span));
    onCommit(state.value);
  }

  function startEdit() {
    if (!locked && !editing) setDraft(String(kilo ? value / 1000 : value));
  }

  function finishEdit() {
    setDraft(null);
    if (locked || !draft?.trim()) return;
    const number = parseFloat(draft.replace(",", ".").replace(/^%/, ""));
    if (!Number.isFinite(number)) return;
    const inHz = kilo && !/khz/i.test(draft) && (/hz/i.test(draft) || number >= def.min);
    onCommit(kilo && !inHz ? number * 1000 : number);
  }

  function keyDown(event) {
    if (locked) return;
    if (event.key === "Enter") {
      event.preventDefault();
      startEdit();
      return;
    }
    const step = Math.max(increment(def), span * (event.shiftKey ? 0.0025 : 0.02));
    const next = {
      Home: def.min, End: def.max,
      ArrowUp: value + step, ArrowRight: value + step,
      ArrowDown: value - step, ArrowLeft: value - step
    }[event.key];
    if (next == null) return;
    event.preventDefault();
    event.stopPropagation();
    onCommit(next);
  }

  return (
    <div
      className={`knob-cell${def.hero ? " is-hero" : ""}`} data-param-id={paramId}
      title={def.preview ? (lang === "tr" ? "Yalnız görünüm · Sesi etkilemez" : "UI preview · No audio effect") : undefined}
      onContextMenu={openMenu}
    >
      <div
        className={`knob-dial ${def.hero ? "hero" : "vernier"}`} tabIndex={0} ref={dial}
        data-knob-idx={index} data-param-id={paramId} role="slider" aria-label={label}
        aria-valuemin={def.min} aria-valuemax={def.max} aria-valuenow={value} aria-valuetext={readout}
        aria-disabled={locked} onKeyDown={keyDown}
        onPointerDown={(event) => beginDrag(event, false)} onPointerMove={move}
        onDoubleClick={() => { if (!locked) onCommit(def.def); }}
      >
        <div className="knob-badges"><ParamBadges session={session} targetKey={targetKey} /></div>
        {svg}
      </div>
      <span className="knob-label">{label}</span>
      <div
        className="knob-value-box" data-valbox-idx={index} data-param-id={paramId}
        title={lang === "tr" ? "Değer yazmak için çift tıkla · Ayarlamak için yukarı aşağı sürükle" : "Double-click to type exact value · Drag vertically to scrub"}
        onPointerDown={(event) => beginDrag(event, true)} onPointerMove={move} onDoubleClick={startEdit}
      >
        {editing ? (
          <input
            type="text" autoFocus className="inline-val-input" aria-label={label} value={draft}
            onFocus={(event) => event.target.select()} onChange={(event) => setDraft(event.target.value)}
            onBlur={finishEdit} onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter" && !event.nativeEvent.isComposing) finishEdit();
              if (event.key === "Escape") setDraft(null);
            }}
          />
        ) : readout}
      </div>
    </div>
  );
}

function increment(def) {
  return def.step ?? (def.preview ? 0 : def.max - def.min <= 20 ? 0.1 : 1);
}
