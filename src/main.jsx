import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "./I18nProvider.jsx";
import { App } from "./App.jsx";
import { applyChrome } from "./theme/chrome.js";
import "./fonts.css";
import "./styles.css";

applyChrome();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
);
