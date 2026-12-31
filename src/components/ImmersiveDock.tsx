import { Button, Dock, IconButton, Menu, MenuItem } from "open-glass-ui";
import { Icon, type IconName } from "./Icon";
import { DockQueueControl } from "./ImportQueueCard";
import { useChat } from "../lib/chat";
import { useDiscoverNews } from "../lib/discover";
import { t } from "../lib/i18n";
import { LANGS, langInfo } from "../lib/langs";
import { useApp, type View } from "../lib/store";
import type { LangCode } from "../lib/types";

const PRIMARY_ITEMS: { view: View; label: () => string; icon: IconName }[] = [
  { view: "library", label: () => t("Bibliothèque", "Library"), icon: "library" },
  { view: "reader", label: () => t("Lecture", "Reader"), icon: "book" },
  { view: "vocab", label: () => t("Vocabulaire", "Vocabulary"), icon: "vocab" },
  { view: "training", label: () => t("Entraînement", "Training"), icon: "training" },
];

type ResolvedTheme = "light" | "paper" | "dark";

const THEME_CYCLE: Record<ResolvedTheme, { next: ResolvedTheme; icon: IconName; label: () => string }> = {
  light: {
    next: "paper",
    icon: "moon",
    label: () => t("Thème : Clair → Papier", "Theme: Light → Paper"),
  },
  paper: {
    next: "dark",
    icon: "book",
    label: () => t("Thème : Papier → Sombre", "Theme: Paper → Dark"),
  },
  dark: {
    next: "light",
    icon: "sun",
    label: () => t("Thème : Sombre → Clair", "Theme: Dark → Light"),
  },
};

function readDomTheme(fallback: "light" | "dark"): ResolvedTheme {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.dataset.theme;
    if (attr === "light" || attr === "paper" || attr === "dark") return attr;
  }
  return fallback;
}

export function ImmersiveDock({
  appearance,
  resolvedTheme,
  theme,
}: {
  appearance: "light" | "dark";
  resolvedTheme?: ResolvedTheme;
  theme?: ResolvedTheme;
}) {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const lessonId = useApp((s) => s.lessonId);
  const openLesson = useApp((s) => s.openLesson);
  const openPlaylist = useApp((s) => s.openPlaylist);
  const openImport = useApp((s) => s.openImport);
  const openSettings = useApp((s) => s.openSettings);
  const setSetting = useApp((s) => s.setSetting);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const lang = useApp((s) => s.lang());
  const langs = useApp((s) => s.langs)();
  const chatBusy = useChat((s) => !!s.pending);
  const news = useDiscoverNews(lang);
  const fresh = view === "discover" ? 0 : news.fresh;

  const li = langInfo(lang);
  const studiedLangs = LANGS.filter((l) => langs.includes(l.code) || l.code === lang);

  const switchLang = async (code: LangCode) => {
    if (code === lang) return;
    go(view === "discover" ? "discover" : "library");
    await setSetting("lang", code);
    if (!langs.includes(code)) await setSetting("langs", [...langs, code].join(","));
    await refreshKnown();
  };

  const activeTheme: ResolvedTheme = resolvedTheme ?? theme ?? readDomTheme(appearance);
  const cycle = THEME_CYCLE[activeTheme];
  const toggleAppearance = () => {
    void setSetting("theme", cycle.next);
  };

  if (view === "reader") return null;

  return (
    <div className="immersive-dock-wrap no-drag" data-tour="dock" role="region" aria-label={t("Navigation principale", "Main navigation")}>
      <Dock label={t("Navigation", "Navigation")} material="frosted" className="immersive-dock">
        {PRIMARY_ITEMS.map((item) => {
          const active = view === item.view;
          const disabled = item.view === "reader" && !lessonId;
          const label = item.label();
          return (
            <Button
              key={item.view}
              variant="quiet"
              size="small"
              disabled={disabled}
              aria-current={active ? "page" : undefined}
              aria-label={label}
              title={label}
              leadingIcon={<Icon name={item.icon} size={14} stroke={1.5} />}
              onClick={() => (item.view === "reader" && lessonId ? openLesson(lessonId) : go(item.view))}
            >
              {active ? label : null}
            </Button>
          );
        })}

        <Menu
          label={t("Plus de vues", "More views")}
          placement="end"
          trigger={
            <IconButton
              variant={view === "playlists" || view === "discover" || view === "chat" ? "secondary" : "quiet"}
              size="small"
              aria-label={t("Plus", "More")}
              title={t("Playlists, Découvrir, Chat", "Playlists, Discover, Chat")}
            >
              <Icon name="more" size={15} stroke={1.5} />
            </IconButton>
          }
        >
          <MenuItem onClick={() => openPlaylist(null)}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Icon name="playlist" size={14} stroke={1.5} />
                <span>Playlists</span>
              </span>
              {view === "playlists" && <Icon name="check" size={13} stroke={1.5} />}
            </span>
          </MenuItem>
          <MenuItem onClick={() => go("discover")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Icon name="sparkle" size={14} stroke={1.5} />
                <span>{t("Découvrir", "Discover")}</span>
              </span>
              {fresh > 0 ? <span className="immersive-menu-count num">{fresh > 99 ? "99+" : fresh}</span> : view === "discover" ? <Icon name="check" size={13} stroke={1.5} /> : null}
            </span>
          </MenuItem>
          <MenuItem onClick={() => go("chat")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Icon name="chat" size={14} stroke={1.5} />
                <span>Chat</span>
              </span>
              {chatBusy ? <span className="nav-live" /> : view === "chat" ? <Icon name="check" size={13} stroke={1.5} /> : null}
            </span>
          </MenuItem>
        </Menu>

        <div className="immersive-dock-sep" aria-hidden="true" />

        <Menu
          label={t("Changer de langue", "Select language")}
          placement="end"
          trigger={
            <Button
              variant="quiet"
              size="small"
              leadingIcon={<Icon name="languages" size={14} stroke={1.5} />}
              trailingIcon={<Icon name="chevron" size={13} stroke={1.5} />}
              aria-label={t(`Langue : ${li.name}`, `Language: ${li.name}`)}
              title={t(`Langue étudiée : ${li.name}`, `Study language: ${li.name}`)}
            >
              <span>{li.name}</span>
            </Button>
          }
        >
          {studiedLangs.map((item) => (
            <MenuItem key={item.code} onClick={() => void switchLang(item.code)}>
              <span className="immersive-menu-row">
                <span>
                  {item.name} <span className="immersive-menu-native">{item.native}</span>
                </span>
                {item.code === lang && <Icon name="check" size={13} stroke={1.5} />}
              </span>
            </MenuItem>
          ))}
          <MenuItem onClick={() => openSettings("langs")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Icon name="plus" size={13} stroke={1.5} />
                <span>{t("Ajouter une langue…", "Add a language…")}</span>
              </span>
            </span>
          </MenuItem>
        </Menu>

        <IconButton
          variant="quiet"
          size="small"
          className="immersive-theme-btn"
          aria-label={cycle.label()}
          title={cycle.label()}
          onClick={toggleAppearance}
        >
          <Icon name={cycle.icon} size={14} stroke={1.5} />
        </IconButton>

        <Button
          variant="secondary"
          size="small"
          leadingIcon={<Icon name="plus" size={13} stroke={1.5} />}
          onClick={() => openImport()}
          data-tour="import"
        >
          {t("Importer", "Import")}
        </Button>

        <DockQueueControl />
      </Dock>
    </div>
  );
}
