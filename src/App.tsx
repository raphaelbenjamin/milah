import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { GlassSystemProvider } from "open-glass-ui";
import { Suspense, lazy, useEffect, useState } from "react";
import { Icon } from "./components/Icon";
import { ImmersiveDock } from "./components/ImmersiveDock";
import { News, useNewsOnUpdate } from "./components/News";
import { MobileNav, useCompact } from "./components/MobileNav";
import { WindowControls } from "./components/WindowControls";
import { Orb, Toasts } from "./components/ui";
import { api, isTauri } from "./lib/api";
import { MEDIA_EXT, TEXT_EXT, extOf } from "./lib/importers";
import { startBackupEvents } from "./lib/backup";
import { setUiLang, t } from "./lib/i18n";
import { usePreview } from "./lib/preview";
import { useMenu, useAppMenu, useWindowsKeys } from "./lib/menu";
import { isMobile, playableCodecs } from "./lib/platform";
import { useApp } from "./lib/store";
import { ImportQueueCard } from "./components/ImportQueueCard";
import { Library } from "./views/Library";

// Keep the initial Library independent of lesson tools and secondary routes.
const Guide = lazy(() => import("./components/Guide").then((m) => ({ default: m.Guide })));
const Preview = lazy(() => import("./components/Preview").then((m) => ({ default: m.Preview })));
const Reader = lazy(() => import("./views/reader/Reader").then((m) => ({ default: m.Reader })));
const ImportSheet = lazy(() => import("./views/ImportSheet").then((m) => ({ default: m.ImportSheet })));
const Shortcuts = lazy(() => import("./components/Shortcuts").then((m) => ({ default: m.Shortcuts })));
const Tour = lazy(() => import("./components/Tour").then((m) => ({ default: m.Tour })));
const Chat = lazy(() => import("./views/Chat").then((m) => ({ default: m.Chat })));
const DiscoverView = lazy(() => import("./views/Discover").then((m) => ({ default: m.DiscoverView })));
const Onboarding = lazy(() => import("./views/Onboarding").then((m) => ({ default: m.Onboarding })));
const Playlists = lazy(() => import("./views/Playlists").then((m) => ({ default: m.Playlists })));
const Progress = lazy(() => import("./views/Progress").then((m) => ({ default: m.Progress })));
const Settings = lazy(() => import("./views/Settings").then((m) => ({ default: m.Settings })));
const Training = lazy(() => import("./views/Training").then((m) => ({ default: m.Training })));
const Vocabulary = lazy(() => import("./views/Vocabulary").then((m) => ({ default: m.Vocabulary })));

// Keep opened sheets mounted for their exit animations and in-flight work.
function Deferred({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [loaded, setLoaded] = useState(active);
  if (active && !loaded) setLoaded(true);
  return loaded ? <Suspense fallback={null}>{children}</Suspense> : null;
}

function Overlays() {
  const importing = useApp((s) => s.importOpen);
  const preview = usePreview((s) => !!s.item);
  const guide = useApp((s) => s.guide !== null);
  const tour = useApp((s) => s.tour !== null);
  const shortcuts = useMenu((s) => s.shortcuts);
  return <>
    <Deferred active={importing}><ImportSheet /></Deferred>
    <Deferred active={preview}><Preview /></Deferred>
    <Deferred active={guide}><Guide /></Deferred>
    <Deferred active={tour}><Tour /></Deferred>
    <Deferred active={shortcuts}><Shortcuts /></Deferred>
    <News />
  </>;
}

type ResolvedTheme = "light" | "paper" | "dark";

function resolveTheme(theme: string | undefined, prefersDark: boolean): ResolvedTheme {
  if (theme === "paper") return "paper";
  if (theme === "dark") return "dark";
  if (theme === "light") return "light";
  return prefersDark ? "dark" : "light";
}

function useTheme(): { resolved: ResolvedTheme; appearance: "light" | "dark" } {
  const theme = useApp((s) => s.settings.theme);
  const [resolved, setResolved] = useState<ResolvedTheme>(() => {
    const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    return resolveTheme(theme, prefersDark);
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const next = resolveTheme(theme, mq.matches);
      document.documentElement.dataset.theme = next;
      setResolved(next);
    };
    apply();
    mq.addEventListener("change", apply);
    if (isTauri && !isMobile) {
      const winTheme = theme === "system" ? null : resolveTheme(theme, mq.matches) === "dark" ? "dark" : "light";
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(winTheme))
        .catch(() => {});
    }
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  return { resolved, appearance: resolved === "dark" ? "dark" : "light" };
}

function useReduceTransparency(initial: boolean | undefined): boolean {
  const [reduced, setReduced] = useState(() => Boolean(initial));

  useEffect(() => {
    if (typeof initial === "boolean") setReduced(initial);
  }, [initial]);

  useEffect(() => {
    document.documentElement.dataset.reduceTransparency = reduced ? "1" : "0";
  }, [reduced]);

  useEffect(() => {
    if (!isTauri || isMobile) return;
    const sync = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const active = await invoke<boolean>("macos_accessibility_state");
        setReduced(Boolean(active));
      } catch {
        /* fallback keeps current state */
      }
    };
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, []);

  return reduced;
}

function useFileDrop(enabled: boolean) {
  const openImport = useApp((s) => s.openImport);
  const toast = useApp((s) => s.toast);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!isTauri || isMobile || !enabled) return;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/webview").then(async ({ getCurrentWebview }) => {
      unlisten = await getCurrentWebview().onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "enter" || p.type === "over") setOver(true);
        else if (p.type === "leave") setOver(false);
        else if (p.type === "drop") {
          setOver(false);
          const ok = p.paths.filter((f) => [...MEDIA_EXT, ...TEXT_EXT].includes(extOf(f)));
          if (ok.length) openImport(ok);
          else toast(t("Ce type de fichier n'est pas encore pris en charge.", "This type of file isn't supported yet."), "error");
        }
      });
    });
    return () => unlisten?.();
  }, [enabled, openImport, toast]);
  return over;
}

export function App() {
  const ready = useApp((s) => s.ready);
  const info = useApp((s) => s.info);
  const init = useApp((s) => s.init);
  const view = useApp((s) => s.view);
  const onboarded = useApp((s) => s.settings.onboarded);
  const replay = useApp((s) => s.replay);
  setUiLang("en");
  const [failed, setFailed] = useState<string | null>(null);
  const compact = useCompact();
  useEffect(() => {
    document.documentElement.classList.toggle("compact", compact);
  }, [compact]);

  const { resolved: resolvedTheme, appearance } = useTheme();
  const reduceTransparency = useReduceTransparency(info?.reduce_transparency);
  useAppMenu();
  useWindowsKeys();
  const dropping = useFileDrop(ready && !!onboarded);
  useNewsOnUpdate();

  useEffect(() => {
    if (isTauri && !isMobile && navigator.userAgent.includes("Mac")) {
      document.documentElement.classList.add("vibrant", "macos");
    }
    api()
      .mediaCodecs(playableCodecs())
      .catch(() => {});
    init()
      .then(() => {
        startBackupEvents();
      })
      .catch((e) => setFailed(String(e)));
  }, [init]);

  useEffect(() => {
    if (!isTauri) return;
    const block = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("input, textarea")) e.preventDefault();
    };
    window.addEventListener("contextmenu", block);
    return () => window.removeEventListener("contextmenu", block);
  }, []);

  let body: React.ReactNode;
  if (failed) {
    body = (
      <>
        <div className="empty drag" data-tauri-drag-region style={{ height: "100%", justifyContent: "center" }}>
          <Orb size={40} />
          <h3>{t("Milah n'a pas pu démarrer", "Milah couldn't start")}</h3>
          <p>{failed}</p>
        </div>
        <WindowControls />
      </>
    );
  } else if (!ready) {
    body = (
      <>
        <div className="drag milah-boot-canvas" data-tauri-drag-region>
          <span className="milah-boot-spinner">
            <Orb size={24} />
          </span>
        </div>
        <WindowControls />
      </>
    );
  } else if (!onboarded || replay) {
    body = (
      <>
        <Suspense fallback={<div className="milah-boot-canvas" />}>
          <Onboarding />
        </Suspense>
        <WindowControls />
      </>
    );
  } else {
    body = (
      <div className={`app immersive ${compact ? "compact" : ""}`}>
        <main className="main immersive-main">
          <div className="milah-route" data-view={view}>
            <Suspense fallback={<div className="milah-boot-canvas"><Orb size={22} /></div>}>
              {view === "library" && <Library />}
              {view === "discover" && <DiscoverView />}
              {view === "playlists" && <Playlists />}
              {view === "reader" && <Reader />}
              {view === "chat" && <Chat />}
              {view === "vocab" && <Vocabulary />}
              {view === "training" && <Training />}
              {view === "progress" && <Progress />}
              {view === "settings" && <Settings />}
            </Suspense>
          </div>
        </main>
        {!compact && <ImmersiveDock appearance={appearance} resolvedTheme={resolvedTheme} />}
        {compact && <MobileNav />}
        {compact && <ImportQueueCard />}
        <Overlays />
        <Toasts />
        <WindowControls />
        <AnimatePresence>
          {dropping && (
            <motion.div className="dropzone-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <motion.div className="dropzone-card" initial={{ scale: 0.96 }} animate={{ scale: 1 }} transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}>
                <Icon name="import" size={28} />
                <h3>{t("Déposez pour importer", "Drop to import")}</h3>
                <p className="muted">{t("Livres, articles, PDF, sous-titres, audio et vidéo", "Books, articles, PDFs, subtitles, audio and video")}</p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <GlassSystemProvider
        renderer="css"
        motion={reduceTransparency ? "off" : "system"}
        toasts={false}
        theme={{
          appearance,
          theme: { preset: "cobalt", contrast: "standard", glass: "clear" },
        }}
      >
        {body}
      </GlassSystemProvider>
    </MotionConfig>
  );
}
