import { channelOptions, deviceReadout, driverDefaults, needsConnection, receiveDevice, reportedLatency } from "../src/state/audioDevice.js";
import { createSession } from "../src/state/session.js";
import { installNativeBridge, onNativeMeters } from "../src/engine/host.js";

function check(condition, message) {
  if (!condition) throw new Error(message);
}

const asio = { id: "ASIO", separate: false, inputs: ["USB"], outputs: ["USB"] };
const shared = { id: "Windows Audio", separate: true, inputs: ["Mic", "Line"], outputs: ["Main"], defaultInput: "Line" };
const selected = driverDefaults(asio);
check(selected.input === "USB" && selected.output === "USB", "one ASIO device");
check(driverDefaults(shared).input === "Line" && driverDefaults(shared).output === "Main", "independent WASAPI devices");
const device = { ...selected, online: true, sr: 48000, buf: 128, inMask: "10", outMask: "1100",
  inLatency: 96, outLatency: 120, drivers: [shared, asio] };
check(!needsConnection(device, { ...device, buf: 64 }), "format changes do not switch drivers");
check(needsConnection(device, driverDefaults(shared)), "new driver requires connection");
check(reportedLatency(device, 0) === 4.5 && reportedLatency(device, 144) === 7.5, "reported latency plus lookahead");
check(reportedLatency({ ...device, inLatency: -1 }, 0) == null, "unknown driver latency");
check(reportedLatency({ ...device, input: "" }, 144) == null, "no round trip without input");
check(deviceReadout(device, 144).includes("USB · 48 kHz · 128 smp · ≈7.5 ms"), "actual status text");
const options = channelOptions(["One", "Two", "Three", "Four"]);
check(options.some(item => item.value === "10") && options.some(item => item.value === "1100"), "single and pair masks");
check(channelOptions(Array(40).fill("channel")).some(item => item.value === `1${"0".repeat(39)}`), "large interface");

const s = createSession();
s.modal = "audio";
s.audioBusy = "list";
let listener;
globalThis.window = { epiktoneHost: { kind: "standalone" }, __JUCE__: { backend: {
  addEventListener(name, fn) { if (name === "hostMeters") listener = fn; }
} } };
installNativeBridge();
onNativeMeters(event => {
  check(event.dspLatency === 144, "DSP latency on meter bridge");
  receiveDevice(s, event.device);
});
listener({ device, dspLatency: 144 });
check(!s.audioBusy && s.audioDraft.inMask === "10" && s.audioDraft.sr === 48000, "device reply");
const status = { ...device, drivers: undefined };
s.audioDraft.buf = 64;
check(!receiveDevice(s, status) && s.audioDraft.buf === 64, "status preserves pending edits");
check(receiveDevice(s, { ...status, online: false }), "disconnect triggers capability refresh");
receiveDevice(s, { ...device, error: "format" });
check(s.audioError === "format" && s.audioDraft.buf === 128, "failed change rolls UI back to actual settings");
console.log("Standalone audio: driver selection, masks, latency, telemetry and rollback passed");
