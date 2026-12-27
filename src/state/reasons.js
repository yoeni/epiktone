// Turns the mapper's notes into rows that describe the tone Apply will load.
// `applied` already contains the values kept by locks, so every number shown is
// the one the user gets.
const KNOBS = {
  ampKept: { gain: ["amp", "gain"] },
  ampMoved: { gain: ["amp", "gain"] },
  toneMoved: { bass: ["amp", "bass"], mid: ["amp", "mid"], treble: ["amp", "treble"], presence: ["amp", "presence"] },
  noise: { gate: ["gate", "thresh"] },
  roomOn: { decay: ["reverb", "decay", 1], mix: ["reverb", "mix"] },
  delayOn: { time: ["delay", "time"], mix: ["delay", "mix"] }
};

export function suggestionReasons(rig, applied, locks, cabLabel) {
  return rig.decision.traits.map(({ id, params }) => {
    const values = Object.entries(KNOBS[id] || {}).map(([name, [module, key, digits = 0]]) => [name,
      applied.values[module][key].toFixed(digits) + (locks.params[`${module}.${key}`] ? " 🔒" : "")]);
    if (id === "cabKept") {
      return locks.cab ? { id: "cabLocked", params: { cab: `${cabLabel} 🔒` } } : { id, params: { ...params, irId: applied.irId } };
    }
    return { id, params: { ...params, ...Object.fromEntries(values), ...(id.startsWith("amp") && { channel: applied.ampChannel }) } };
  });
}
