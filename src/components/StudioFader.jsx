import { useRef } from "react";

export function StudioFader({
  label,
  readout,
  min,
  max,
  step = 0.5,
  value,
  defaultValue = 0,
  locked = false,
  midiTag = "",
  index,
  onChange,
  onContextMenu
}) {
  const trackRef = useRef(null);
  const span = max - min;
  const norm = Math.min(1, Math.max(0, (Number(value) - min) / (span || 1)));
  const left = 6 + norm * 88;

  function commitFromClientX(clientX) {
    if (locked || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, ((clientX - rect.left) / rect.width - 0.06) / 0.88));
    const raw = min + frac * span;
    const stepped = Math.round(raw / step) * step;
    onChange(Math.min(max, Math.max(min, Number(stepped.toFixed(2)))));
  }

  return (
    <div className="macro-row" data-macro-param={`macro:${index}`} onContextMenu={onContextMenu}>
      <div className="macro-head">
        <span>{locked && "🔒 "}{label}{midiTag && ` · ${midiTag}`}</span>
        <span className="macro-val">{readout}</span>
      </div>
      <div
        ref={trackRef}
        className="fader-track"
        data-fader-idx={index}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-disabled={locked}
        aria-valuetext={readout}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onDoubleClick={() => { if (!locked) onChange(defaultValue); }}
        onKeyDown={(event) => {
          if (event.key.startsWith("Arrow")) event.stopPropagation();
          if (locked) return;
          const delta = event.shiftKey ? step : step * 2;
          if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            event.preventDefault();
            onChange(Math.min(max, Number((value + delta).toFixed(2))));
          } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            event.preventDefault();
            onChange(Math.max(min, Number((value - delta).toFixed(2))));
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || locked) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          commitFromClientX(event.clientX);
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) commitFromClientX(event.clientX);
        }}
      >
        <div className="fader-groove" />
        <div className="fader-fill" style={{ width: `calc(${left}% - 8px)` }} />
        <div className="fader-cap" style={{ left: `${left}%` }} />
      </div>
    </div>
  );
}
