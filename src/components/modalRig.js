export function countActiveLocks({ cab, inTrim, params }) {
  return Number(cab) + Number(inTrim) + Object.values(params).filter(Boolean).length;
}

export function gainLabel(rig, session) {
  const gain = session.s.locks.params["amp.gain"] ? session.rig.values.amp.gain : rig.values.amp.gain;
  const n = Math.round(gain);
  return session.lang === "tr" ? `Kazanç %${n}` : `Gain ${n}%`;
}

export function cabinetLabel(rig, session) {
  return session.s.locks.cab ? `🔒 ${session.cabLabel}` : session.t(`ir.${rig.irId}.name`);
}
