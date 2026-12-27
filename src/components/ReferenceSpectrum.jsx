import { useEffect, useMemo, useRef, useState } from "react";

const BANDS = ["bass", "lowMid", "mid", "highMid", "presence", "air"];
const FREQUENCIES = ["60 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2.5 kHz", "6 kHz", "12 kHz"];

function normalizeDb(value) {
  return 0.5 + Math.max(-6, Math.min(6, Number(value) || 0)) / 15;
}

// A sketch from the knob positions, not measured sound. Never derive a match score from it.
function mappedCurve(rig) {
  const { bass, mid, treble, presence } = rig.values.amp;
  return [
    ((bass - 50) / 50) * 5.2 - (rig.tight ? 1.3 : 0),
    ((bass * 0.4 + mid * 0.6 - 50) / 50) * 4.6,
    ((mid - 50) / 50) * 5.4,
    ((treble - 50) / 50) * 5 + (rig.bright ? 1.1 : 0),
    ((presence - 50) / 50) * 5,
    ((rig.values.cab.highcut - 9000) / 7000) * 4.2
  ].map(normalizeDb);
}

function sampleSmooth(values, x) {
  const pos = x * (values.length - 1);
  const i = Math.floor(pos);
  const t = pos - i;
  const weight = t * t * (3 - 2 * t);
  return values[i] * (1 - weight) + values[Math.min(i + 1, values.length - 1)] * weight;
}

function drawSpectrum(canvas, target, rig) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  ctx.lineWidth = 1;
  for (let y = h / 4; y < h; y += h / 4) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = w / 8; x < w; x += w / 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  function drawCurve(values, stroke, fill) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 4) {
      const nx = x / w;
      const value = Math.max(0.08, Math.min(0.92, sampleSmooth(values, nx)));
      const y = h - value * (h - 14) - 6;
      if (!x) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  // Both curves are always shown: the reference (red) and the rig (green).
  if (target) drawCurve(target, "#fb7185", "rgba(225,29,72,0.14)");
  drawCurve(rig, "#34d399", "rgba(16,185,129,0.13)");
}

export function ReferenceSpectrum({ session }) {
  const { s, rig, t, lang } = session;
  const tr = lang === "tr";
  const canvas = useRef(null);
  const [compareMapped, setCompareMapped] = useState(false);
  const mapped = compareMapped && s.pendingMapped?.rig;
  const bands = s.pendingFeatures?.bands;
  const target = useMemo(() => bands && BANDS.map((key) => normalizeDb(bands[key])), [bands]);
  const { bass, mid, treble, presence } = rig.values.amp;
  const curve = useMemo(() => mappedCurve(mapped || rig),
    [mapped, rig, bass, mid, treble, presence, rig.tight, rig.bright, rig.values.cab.highcut]);

  useEffect(() => {
    drawSpectrum(canvas.current, target, curve);
  }, [target, curve]);

  const file = s.pendingFile?.name;
  const currentLabel = tr ? "MEVCUT EPIKTONE ZİNCİRİ" : "CURRENT EPIKTONE RIG";
  return (
    <div className="fft-analyzer-well">
      <div className="fft-legend">
        <div className="fft-series">
          <span className="fft-target" title={file}>▬ {t("scope.target")} ({file || "—"})</span>
          <button
            type="button"
            className="fft-rig"
            disabled={!s.pendingMapped}
            title={mapped ? currentLabel : t("scope.targetVsRig")}
            aria-pressed={!!mapped}
            onClick={() => setCompareMapped(!compareMapped)}
          >▬ {mapped ? t("scope.mapped") : currentLabel}</button>
        </div>
        <strong title={t("scope.roughHint")}>{t("scope.rough")}</strong>
      </div>
      <canvas id="ref-fft-canvas" ref={canvas} width="700" height="122" aria-hidden="true" />
      <div className="fft-frequencies">
        {FREQUENCIES.map((label) => <span key={label}>{label}</span>)}
      </div>
    </div>
  );
}
