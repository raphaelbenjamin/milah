import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { api } from "../lib/api";
import { useApp, type View } from "../lib/store";
import type { LangCode } from "../lib/types";
import { DesignStudio } from "./DesignStudio";

function DevAppShell({ AppComponent, isTauri }: { AppComponent: React.ComponentType; isTauri: boolean }) {
  const [revision, setRevision] = React.useState("revision unavailable");
  useEffect(() => {
    const refresh = () => fetch("/__dev/build-info").then(r => r.json()).then(info =>
      setRevision(`${info.branch} · ${info.commit}${info.modified ? " · local edits" : ""}`)).catch(() => {});
    void refresh();
    window.addEventListener("focus", refresh);
    document.title = "Milah · Development preview";
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const params = new URLSearchParams(window.location.search);
  const studioMode = params.get("studio") === "1";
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
      <small tabIndex={0} title={revision} aria-label={`Development preview · ${revision}`}
        style={{ position: "fixed", bottom: 3, left: 8, zIndex: 100, padding: "2px 6px", borderRadius: 4, color: "#fff", background: "#42434a", font: "11px system-ui" }}>
        Dev preview
      </small>
      {studioMode && <DesignStudio isTauri={isTauri} />}
    </>
  );
}

function mockDbNeedsSeed(raw: string | null): boolean {
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as { lessons?: unknown[]; terms?: Record<string, unknown>; settings?: Record<string, string> };
    const lessonsEmpty = !Array.isArray(parsed.lessons) || parsed.lessons.length === 0;
    const termsEmpty = !parsed.terms || Object.keys(parsed.terms).length === 0;
    const notOnboarded = !parsed.settings?.onboarded;
    return lessonsEmpty && termsEmpty && notOnboarded;
  } catch {
    return true;
  }
}

export async function renderDevApp(
  rootEl: HTMLElement,
  AppComponent: React.ComponentType,
  opts: { isTauri?: boolean } = {},
) {
  const isTauri = Boolean(opts.isTauri);
  const params = new URLSearchParams(window.location.search);

  if (!isTauri && params.get("onboarding") !== "1" && mockDbNeedsSeed(localStorage.getItem("milah-mock-db"))) {
    try {
      const res = await fetch("/__dev/sample-db.json");
      if (res.ok) {
        const text = await res.text();
        if (text) localStorage.setItem("milah-mock-db", text);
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
