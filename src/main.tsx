import "@fontsource-variable/inter";
import "@fontsource-variable/inter/wght-italic.css";
import "@fontsource-variable/literata";
import "@fontsource-variable/literata/wght-italic.css";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "open-glass-ui/styles.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/views.css";
import "./styles/reader.css";
import "./styles/onboarding.css";
import "./styles/chat.css";
import "./styles/guide.css";
import "./styles/discover.css";
import "./styles/preview.css";
import "./styles/news.css";
import "./styles/tour.css";
import "./styles/mobile.css";
import "./styles/immersive.css";
import "./presentation/collection.css";
import "./presentation/reader.css";
import "./presentation/surfaces.css";
import "./styles/milah-system.css";
import "./styles/reader-eleven.css";

import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { api, initApi, isTauri } from "./lib/api";
import { isIOS, isIPad, isWindows } from "./lib/platform";
import { useApp } from "./lib/store";

// sous Windows : boutons de la fenêtre, barres de défilement fines, polices de repli (styles .win)
if (isWindows) document.documentElement.classList.add("win");
// iPhone et iPad : écran tactile, zones réservées (encoche, barre du bas), mise en page compacte (styles/mobile.css)
if (isIOS) document.documentElement.classList.add("ios", isIPad ? "ipad" : "iphone");

// Render immediately with native system typography; literary Reader fonts warm in the background.
initApi().then(async () => {
  const rootEl = document.getElementById("root") as HTMLElement;
  if (import.meta.env.DEV) {
    if (!isTauri) {
      (window as unknown as Record<string, unknown>).__milah = { api, useApp };
    } else {
      // en développement dans la vraie fenêtre (simulateur iPhone compris) : télécommande (scripts/vite-remote.ts)
      void import("./lib/devremote").then((m) => m.startRemote());
    }
    const { renderDevApp } = await import("./dev/DevBootstrap");
    await renderDevApp(rootEl, App, { isTauri });
    return;
  }
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
