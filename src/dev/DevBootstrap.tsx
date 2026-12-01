import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { api } from "../lib/api";
import { useApp, type View } from "../lib/store";
import type { LangCode } from "../lib/types";
import { DesignStudio } from "./DesignStudio";

function DevAppShell({ AppComponent, isTauri }: { AppComponent: React.ComponentType; isTauri: boolean }) {
  const params = new URLSearchParams(window.location.search);
  const captureMode = params.get("capture") === "1";
  const devTheme = params.get("devTheme");
  const devLang = params.get("devLang") as LangCode | null;
  const devView = params.get("devView") as View | null;
  const ready = useApp((s) => s.ready);

  useEffect(() => {
    if (!ready) return;
    const run = async () => {
      const st = useApp.getState();
      if ((devTheme === "light" || devTheme === "dark") && st.settings.theme !== devTheme) {
        await st.setSetting("theme", devTheme);
      }
      if (devView && !st.settings.onboarded) {
        if (!st.settings.langs) await st.setSetting("langs", "fr,he,zh");
        await st.setSetting("onboarded", "1");
      }
      if (devLang && useApp.getState().lang() !== devLang) {
        const curLangs = useApp.getState().langs();
        if (!curLangs.includes(devLang)) {
          await useApp.getState().setSetting("langs", [...curLangs, devLang].join(","));
        }
        await useApp.getState().setSetting("lang", devLang);
      }
      if (devView === "reader") {
        const activeLang = useApp.getState().lang();
        const lessons = await api().lessonsList(activeLang);
        if (lessons[0]) useApp.getState().openLesson(lessons[0].id);
        else useApp.getState().go("library");
      } else if (devView) {
        useApp.getState().go(devView);
      }
    };
    void run();
  }, [ready, devTheme, devLang, devView]);

  return (
    <>
      <AppComponent />
      {!captureMode && <DesignStudio isTauri={isTauri} />}
    </>
  );
}

export async function renderDevApp(
  rootEl: HTMLElement,
  AppComponent: React.ComponentType,
  opts: { isTauri?: boolean } = {},
) {
  const isTauri = Boolean(opts.isTauri);
  const params = new URLSearchParams(window.location.search);

  if (!isTauri && params.get("onboarding") !== "1" && !localStorage.getItem("mila-mock-db")) {
    try {
      const res = await fetch("/__dev/sample-db.json");
      if (res.ok) {
        const text = await res.text();
        if (text) localStorage.setItem("mila-mock-db", text);
      }
    } catch {
      /* continue with default mock db if offline/unavailable */
    }
  }

  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <DevAppShell AppComponent={AppComponent} isTauri={isTauri} />
    </React.StrictMode>,
  );
}
