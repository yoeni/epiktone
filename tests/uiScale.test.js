import assert from "node:assert/strict";
import test from "node:test";
import { clampScale, scaleOptions, shownScale, viewportFit } from "../src/state/uiScale.js";
import { createSession, editorState, restoreHostState } from "../src/state/session.js";
import { hostState } from "../src/engine/host.js";

// The editor rounds its window to whole pixels.
const windowFit = scale => viewportFit(Math.round(1180 * scale), Math.round(760 * scale));

test("the scale stays between 70% and 125%", () => {
  assert.deepEqual([0.2, 0.7, 0.85, 1.1, 1.25, 3].map(clampScale), [0.7, 0.7, 0.85, 1.1, 1.25, 1.25]);
  assert.deepEqual([undefined, NaN, "x", 0].map(clampScale), [1, 1, 1, 1]);
  assert.equal(clampScale(0.8349), 0.83);
});

test("a window of the chosen size shows the chosen scale", () => {
  for (let percent = 70; percent <= 125; percent++) {
    assert.equal(shownScale(percent / 100, windowFit(percent / 100)), percent / 100);
  }
  assert.equal(shownScale(1, windowFit(1.25)), 1, "a larger window does not enlarge the choice");
});

test("a shrunk window shows its real size and still offers the saved one", () => {
  for (let percent = 70; percent < 100; percent++) {
    assert.equal(shownScale(1, windowFit(percent / 100)), percent / 100);
  }
  assert.deepEqual(scaleOptions(0.77), [0.7, 0.77, 0.85, 1, 1.1, 1.25]);
  assert.deepEqual(scaleOptions(1), [0.7, 0.85, 1, 1.1, 1.25]);
});

test("a shrunk window leaves the saved scale alone", () => {
  const s = createSession();
  const saved = scale => ({
    ...hostState(s.slots.A, s.macros, { editor: editorState(s) }),
    editor: { ...editorState(s), ui: { scale, lang: "en" } }
  });
  for (const scale of [0.7, 0.75, 0.85, 1, 1.25]) {
    const next = createSession();
    restoreHostState(next, saved(scale));
    shownScale(next.uiScale, windowFit(0.7));
    assert.equal(next.uiScale, scale);
    assert.equal(editorState(next).ui.scale, scale);
  }
  const low = createSession();
  restoreHostState(low, saved(0.69));
  assert.equal(low.uiScale, 1);
});
