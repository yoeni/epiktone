import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { makeI18n } from "./i18n.js";

const I18nContext = createContext(null);

const KEY = "epiktone.lang";

function storedLang() {
  try {
    return localStorage.getItem(KEY);
  } catch (err) {
    return null;
  }
}

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => storedLang() === "tr" ? "tr" : "en");
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const api = useMemo(() => {
    function chooseLang(next) {
      setLang(next);
      try { localStorage.setItem(KEY, next); } catch (err) { /* storage blocked */ }
    }
    // Windows may clean the WebView folder; the host session remembers too.
    function restoreLang(next) {
      if (next && !storedLang()) chooseLang(next);
    }
    return { ...makeI18n(lang), setLang: chooseLang, restoreLang };
  }, [lang]);
  return <I18nContext.Provider value={api}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
