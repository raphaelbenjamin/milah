import { Button, Dock, IconButton, Menu, MenuItem } from "open-glass-ui";
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronDown,
  Languages,
  Layers,
  Library,
  ListMusic,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Plus,
  Settings,
  Sparkles,
  Sun,
  TrendingUp,
  User,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useChat } from "../lib/chat";
import { useDiscoverNews } from "../lib/discover";
import { t } from "../lib/i18n";
import { LANGS, langInfo } from "../lib/langs";
import { formatNumber, useApp, type View } from "../lib/store";
import type { LangCode } from "../lib/types";

const PRIMARY_ITEMS: { view: View; label: () => string; icon: typeof Library }[] = [
  { view: "library", label: () => t("Bibliothèque", "Library"), icon: Library },
  { view: "reader", label: () => t("Lecture", "Reader"), icon: BookOpen },
  { view: "vocab", label: () => t("Vocabulaire", "Vocabulary"), icon: BookMarked },
  { view: "training", label: () => t("Entraînement", "Training"), icon: Layers },
  { view: "progress", label: () => t("Progrès", "Progress"), icon: TrendingUp },
];

export function ImmersiveDock({ appearance }: { appearance: "light" | "dark" }) {
  const view = useApp((s) => s.view);
  const go = useApp((s) => s.go);
  const lessonId = useApp((s) => s.lessonId);
  const openLesson = useApp((s) => s.openLesson);
  const openPlaylist = useApp((s) => s.openPlaylist);
  const openImport = useApp((s) => s.openImport);
  const openSettings = useApp((s) => s.openSettings);
  const streak = useApp((s) => s.streak);
  const setSetting = useApp((s) => s.setSetting);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const lang = useApp((s) => s.lang)();
  const langs = useApp((s) => s.langs)();
  const chatBusy = useChat((s) => !!s.pending);
  const news = useDiscoverNews(lang);
  const fresh = view === "discover" ? 0 : news.fresh;

  const [narrowDock, setNarrowDock] = useState(() => (typeof window !== "undefined" ? window.innerWidth < 940 : false));
  useEffect(() => {
    const onResize = () => setNarrowDock(window.innerWidth < 940);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const li = langInfo(lang);
  const studiedLangs = LANGS.filter((l) => langs.includes(l.code) || l.code === lang);

  const switchLang = async (code: LangCode) => {
    if (code === lang) return;
    go(view === "discover" ? "discover" : "library");
    await setSetting("lang", code);
    if (!langs.includes(code)) await setSetting("langs", [...langs, code].join(","));
    await refreshKnown();
  };

  const toggleAppearance = () => {
    void setSetting("theme", appearance === "dark" ? "light" : "dark");
  };

  if (view === "reader") return null;

  return (
    <div className="immersive-dock-wrap no-drag" role="region" aria-label={t("Navigation principale", "Main navigation")}>
      <Dock label={t("Navigation", "Navigation")} material="frosted" className="immersive-dock">
        {PRIMARY_ITEMS.map((item) => {
          const Glyph = item.icon;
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
              leadingIcon={<Glyph size={14} strokeWidth={1.5} />}
              onClick={() => (item.view === "reader" && lessonId ? openLesson(lessonId) : go(item.view))}
            >
              {active ? label : null}
              {item.view === "progress" && streak && streak.current > 0 && !narrowDock ? (
                <span className="immersive-dock-badge num">{formatNumber(streak.current)}</span>
              ) : null}
            </Button>
          );
        })}

        <Menu
          label={t("Plus de vues", "More views")}
          placement="end"
          trigger={
            <IconButton
              variant={view === "playlists" || view === "discover" || view === "chat" || view === "settings" ? "secondary" : "quiet"}
              size="small"
              aria-label={t("Plus", "More")}
              title={t("Playlists, Découvrir, Chat, Réglages", "Playlists, Discover, Chat, Settings")}
            >
              <MoreHorizontal size={15} strokeWidth={1.5} />
            </IconButton>
          }
        >
          <MenuItem onClick={() => openPlaylist(null)}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <ListMusic size={14} strokeWidth={1.5} />
                <span>Playlists</span>
              </span>
              {view === "playlists" && <Check size={13} strokeWidth={1.75} />}
            </span>
          </MenuItem>
          <MenuItem onClick={() => go("discover")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Sparkles size={14} strokeWidth={1.5} />
                <span>{t("Découvrir", "Discover")}</span>
              </span>
              {fresh > 0 ? <span className="immersive-menu-count num">{fresh > 99 ? "99+" : fresh}</span> : view === "discover" ? <Check size={13} strokeWidth={1.75} /> : null}
            </span>
          </MenuItem>
          <MenuItem onClick={() => go("chat")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <MessageSquare size={14} strokeWidth={1.5} />
                <span>Chat</span>
              </span>
              {chatBusy ? <span className="nav-live" /> : view === "chat" ? <Check size={13} strokeWidth={1.75} /> : null}
            </span>
          </MenuItem>
          <MenuItem onClick={() => go("settings")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Settings size={14} strokeWidth={1.5} />
                <span>{t("Réglages", "Settings")}</span>
              </span>
              {view === "settings" && <Check size={13} strokeWidth={1.75} />}
            </span>
          </MenuItem>
          <MenuItem onClick={() => openSettings("profile")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <User size={14} strokeWidth={1.5} />
                <span>{t("Profil", "Profile")}</span>
              </span>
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
              leadingIcon={<Languages size={14} strokeWidth={1.5} />}
              trailingIcon={<ChevronDown size={13} strokeWidth={1.5} />}
              aria-label={t(`Langue : ${li.name}`, `Language: ${li.name}`)}
              title={t(`Langue étudiée : ${li.name}`, `Study language: ${li.name}`)}
            >
              <span>{narrowDock ? li.badge : li.name}</span>
            </Button>
          }
        >
          {studiedLangs.map((item) => (
            <MenuItem key={item.code} onClick={() => void switchLang(item.code)}>
              <span className="immersive-menu-row">
                <span>
                  {item.name} <span className="immersive-menu-native">{item.native}</span>
                </span>
                {item.code === lang && <Check size={13} strokeWidth={1.75} />}
              </span>
            </MenuItem>
          ))}
          <MenuItem onClick={() => openSettings("langs")}>
            <span className="immersive-menu-row">
              <span className="immersive-menu-left">
                <Plus size={13} strokeWidth={1.75} />
                <span>{t("Ajouter une langue…", "Add a language…")}</span>
              </span>
            </span>
          </MenuItem>
        </Menu>

        <IconButton
          variant="quiet"
          size="small"
          aria-label={appearance === "dark" ? t("Passer au thème clair", "Switch to light appearance") : t("Passer au thème sombre", "Switch to dark appearance")}
          title={appearance === "dark" ? t("Thème clair", "Light appearance") : t("Thème sombre", "Dark appearance")}
          onClick={toggleAppearance}
        >
          {appearance === "dark" ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
        </IconButton>

        <Button
          variant="secondary"
          size="small"
          leadingIcon={<Plus size={13} strokeWidth={1.75} />}
          onClick={() => openImport()}
          data-tour="import"
        >
          {t("Importer", "Import")}
        </Button>
      </Dock>
    </div>
  );
}
