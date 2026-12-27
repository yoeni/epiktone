// The player's choice (s.uiScale) is what gets saved. The window may be smaller
// when the screen has no room; that size is only shown, never stored.
export const MIN_SCALE = 0.7;
export const MAX_SCALE = 1.25;
const STEPS = [MIN_SCALE, 0.85, 1, 1.1, MAX_SCALE];
const round = value => Number(value.toFixed(2));

export function clampScale(value) {
  return round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number(value) || 1)));
}

export function viewportFit(width, height, gutter = 0) {
  return Math.max(0.01, Math.min((width - gutter) / 1180, (height - gutter) / 760));
}

export function shownScale(chosen, fit) {
  // The window has whole pixels, so its fit can miss the choice by a hair.
  return fit < chosen - 0.005 ? round(fit) : chosen;
}

export function scaleOptions(shown) {
  return STEPS.includes(shown) ? STEPS : [...STEPS, shown].sort((a, b) => a - b);
}
