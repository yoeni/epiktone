// Run from the dev page: await (await import("/tests/browser-audio.js")).checkAudio()
// No hardware permission and no speaker output. Offline rendering doesn't tick the gate.
import { PEDALS } from "../src/pedals/index.js";
import { createSession } from "../src/state/session.js";
import { dbToGain, glide } from "../src/engine/dsp.js";
import { IR_LIBRARY, findIr } from "../src/catalog/cabinets.js";

async function render(pedal, mode, rate) {
  const rig = createSession().slots.A;
  const ctx = new OfflineAudioContext(2, rate, rate);
  const block = pedal.createAudio(ctx);
  const kit = {
    ctx, dbToGain, resolveIr: findIr, fallbackIr: IR_LIBRARY[0],
    glide: (param, value, seconds) => glide(ctx, param, value, seconds)
  };
  rig.enabled[pedal.id] = true;
  if (pedal.id === "amp") rig.ampChannel = pedal.modes[mode];
  else rig.values[pedal.id].mode = mode;
  pedal.updateAudio(block, rig, kit);
  const source = ctx.createBufferSource();
  source.buffer = ctx.createBuffer(1, rate, rate);
  const data = source.buffer.getChannelData(0);
  for (let i = rate / 5; i < rate / 2; i++) {
    data[i] = Math.sin(i * 2 * Math.PI * 110 / rate) * 0.45 + 0.25 * Math.sin(i * 0.53);
  }
  for (const input of block.inputs || [block.input]) source.connect(input);
  block.output.connect(ctx.destination);
  source.start();
  const result = await ctx.startRendering();
  return [...result.getChannelData(0), ...result.getChannelData(1)];
}

export async function checkAudio(rate = 48000) {
  const checked = [];
  for (const pedal of PEDALS) {
    const previous = [];
    for (let mode = 0; mode < (pedal.id === "gate" ? 1 : 3); mode++) {
      const samples = await render(pedal, mode, rate);
      if (!samples.every(Number.isFinite) || !samples.some(x => Math.abs(x) > 0.001)) {
        throw new Error(`${pedal.id} mode ${mode}: non-finite or silent`);
      }
      for (const baseline of previous) {
        if (!samples.some((x, i) => Math.abs(x - baseline[i]) > 0.0001)) {
          throw new Error(`${pedal.id} mode ${mode}: identical output`);
        }
      }
      previous.push(samples);
    }
    checked.push(`${pedal.id}:${previous.length}`);
  }
  return checked;
}
