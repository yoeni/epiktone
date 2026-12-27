/** Fixed Tactile UI anodized chassis colors. Pedal colors live on each pedal module. */
export const chrome = {
  accent: "#be123c",
  accentText: "#fb7185",
  accentDim: "rgba(190, 18, 60, 0.22)",
  shell: "#16161a",
  bay: "#0d0d10",
  rack: "#131317",
  rackModule: "#19191f"
};

export function applyChrome(root = document.documentElement) {
  root.style.setProperty("--accent-chrome", chrome.accent);
  root.style.setProperty("--accent-chrome-text", chrome.accentText);
  root.style.setProperty("--accent-chrome-dim", chrome.accentDim);
  root.style.setProperty("--shell", chrome.shell);
  root.style.setProperty("--bay", chrome.bay);
  root.style.setProperty("--rack", chrome.rack);
  root.style.setProperty("--rack-module", chrome.rackModule);
}
