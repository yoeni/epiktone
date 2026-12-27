export function driverLabel(id) {
  if (id === "Windows Audio") return "WASAPI";
  if (id === "Windows Audio (Low Latency Mode)") return "WASAPI · Low Latency";
  if (id === "Windows Audio (Exclusive Mode)") return "WASAPI · Exclusive";
  return id;
}

export function driverDefaults(driver) {
  const output = driver.defaultOutput || driver.outputs[0] || "";
  const input = driver.separate ? driver.defaultInput || driver.inputs[0] || "" : output;
  return { driver: driver.id, input, output };
}

export function needsConnection(current, draft) {
  return !current?.online || ["driver", "input", "output"].some(key => current[key] !== draft[key]);
}

// Binary strings keep channels above 32 addressable without JS bitwise truncation.
export function channelOptions(names = [], selected = "") {
  const options = [];
  names.forEach((name, i) => {
    const suffix = "0".repeat(i);
    options.push({ value: `1${suffix}`, label: `${i + 1} · ${name}` });
    if (i % 2 === 0 && i + 1 < names.length) {
      options.push({ value: `11${suffix}`, label: `Stereo ${i + 1}–${i + 2} · ${name} / ${names[i + 1]}` });
    }
  });
  if (selected && !options.some(opt => opt.value === selected)) {
    const active = [...selected].reverse().flatMap((bit, i) => bit === "1" ? [i + 1] : []);
    options.push({ value: selected, label: active.join(" + ") || "—" });
  }
  return options;
}

export function reportedLatency(device, dspSamples) {
  if (!device?.online || !device.sr || !device.input || !device.inMask?.includes("1")
    || !(device.inLatency >= 0) || !(device.outLatency >= 0)
    || device.inLatency + device.outLatency === 0) return null;
  return (device.inLatency + device.outLatency + dspSamples) * 1000 / device.sr;
}

export function deviceTiming(device, dspSamples) {
  const ms = reportedLatency(device, dspSamples);
  return [`${device.sr / 1000} kHz`, `${device.buf} smp`, ms == null ? "— ms" : `≈${ms.toFixed(1)} ms`].join(" · ");
}

export function deviceReadout(device, dspSamples) {
  if (!device?.online) return "";
  return [driverLabel(device.driver), device.output, deviceTiming(device, dspSamples)].join(" · ");
}

export function receiveDevice(s, device) {
  const previous = s.device;
  s.device = device;
  if (device.drivers) {
    s.audioBusy = false;
    s.audioError = device.error || "";
    s.deviceList = device;
    const { driver, input, output, sr, buf, inMask, outMask } = device;
    s.audioDraft = { driver, input, output, sr, buf, inMask, outMask };
    if (!device.online) {
      const type = device.drivers.find(item => item.id === driver && item.outputs.length)
        || device.drivers.find(item => item.outputs.length);
      if (type) Object.assign(s.audioDraft, driverDefaults(type));
    }
    return false;
  }
  // A device reset/control-panel change invalidates the advertised rates and channels.
  return s.modal === "audio" && !s.audioBusy && ["driver", "input", "output", "online", "sr", "buf", "inMask", "outMask"]
    .some(key => previous?.[key] !== device[key]);
}
