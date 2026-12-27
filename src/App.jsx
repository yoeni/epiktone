import { useEffect, useState } from "react";
import { useEpiktone } from "./hooks/useEpiktone.js";
import { viewportFit } from "./state/uiScale.js";
import { TopBar } from "./components/TopBar.jsx";
import { TunerDrawer } from "./components/TunerDrawer.jsx";
import { ChainStrip } from "./components/ChainStrip.jsx";
import { Faceplate } from "./components/Faceplate.jsx";
import { SideRack } from "./components/SideRack.jsx";
import { StatusBar } from "./components/StatusBar.jsx";
import { ExtractModal } from "./components/ExtractModal.jsx";
import { DescribeModal } from "./components/DescribeModal.jsx";
import { PaletteModal } from "./components/PaletteModal.jsx";
import { AudioModal } from "./components/AudioModal.jsx";
import { NewPresetModal } from "./components/NewPresetModal.jsx";
import { AboutModal } from "./components/AboutModal.jsx";
import { ParamContextMenu } from "./components/ParamContextMenu.jsx";

// JUCE sizes the WebView to the editor itself, without the gutter the browser gets.
const windowFit = native => viewportFit(window.innerWidth, window.innerHeight, native ? 0 : 24);

export function App() {
  const session = useEpiktone();
  const native = session.hostKind !== "browser";
  const [fit, setFit] = useState(() => windowFit(native));
  useEffect(() => {
    const resize = () => setFit(windowFit(native));
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [native]);
  const scale = Math.min(session.s.uiScale, fit);

  return (
    <div className="stage-scaler">
      <div id="plugin-shell" className="plugin-shell" style={{ transform: `scale(${scale.toFixed(4)})` }}>
        <TopBar session={session} />
        <div className="upper-deck">
          <TunerDrawer session={session} />
          <ChainStrip session={session} />
        </div>
        <main className="workspace">
          <Faceplate session={session} />
          <SideRack session={session} />
        </main>
        <StatusBar session={session} fit={fit} />
        <ParamContextMenu session={session} />
        <ExtractModal session={session} />
        <DescribeModal session={session} />
        <PaletteModal session={session} />
        <AudioModal session={session} />
        <NewPresetModal session={session} />
        <AboutModal session={session} />
      </div>
      <p className="sr-only" aria-live="polite">{session.liveText}</p>
    </div>
  );
}
