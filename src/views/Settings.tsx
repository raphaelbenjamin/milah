import pinyinLicense from "../lib/pinyin-license.txt?raw";
import { PinyinOptions } from "./reader/ChineseStudy";
import appIcon from "../../src-tauri/icons/128x128@2x.png";
import { canUpdate, useUpdate } from "../lib/updater";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar } from "../components/Avatar";
import { Icon, type IconName } from "../components/Icon";
import { useCompact } from "../components/MobileNav";
import { Segmented, Switch } from "../components/ui";
import { SearchField, WindowBar } from "../presentation/WindowControls";
import { api, isTauri } from "../lib/api";
import { useBackup } from "../lib/backup";
import { confirmAsk } from "../lib/dialogs";
import { openShortcuts } from "../lib/menu";
import { count, formatNumber, t } from "../lib/i18n";
import { LANGS, STARTERS, inLang, langInfo, langLower, starterCollection, theLang } from "../lib/langs";
import { useDictStatus } from "../lib/dicts";
import { levelName, openSource, unitsLabel, useLevel } from "../lib/discover";
import { useLingq } from "../lib/lingq";
import { isIOS, isWindows } from "../lib/platform";
import { LOCAL_FEATURE_SETTINGS, PROFILES, useRecommendedProfile } from "../lib/profiles";
import { formatBytes, useApp, type SettingsTab } from "../lib/store";
import { naturalVoiceFor, naturalVoices, naturalVoiceSpeaks, pronounce } from "../lib/pronounce";
import { loadVoices, sayWord, voicesFor } from "../lib/tts";
import type { GpuInfo, LangCode, ModelRow } from "../lib/types";
import { BackupSection } from "./BackupSection";
import { StorageSection } from "./StorageSection";
import { LingqSection } from "./LingqSection";
import { OnlineSection } from "./OnlineSection";
import { useOnline } from "../lib/online";
import { PodcastSection } from "./PodcastSection";
import { ProfileSection } from "./ProfileSection";
import { useUser } from "../lib/user";
import { shortName, writerFor } from "../lib/writers";

/* Réglages : un menu de catégories à gauche, une page par catégorie à droite.
   Chaque page ne montre que son domaine ; la recherche du menu retrouve un réglage. */

/** Dépôt public du code de Milah (GPL-3.0). */
const SOURCE_URL = "https://github.com/raphaelbenjamin/milah";

interface Tab {
  id: SettingsTab;
  icon: IconName;
  label: string;
  /** mots de la recherche, dans les deux langues */
  keys: string;
}

const settingsTabs = (): Tab[] => [
  {
    id: "profile",
    icon: "user",
    label: t("Profil", "Profile"),
    keys: "profil nom prenom pseudo avatar photo image initiale teinte couleur motivation pourquoi apprendre centres interet passions loisirs accords feminin masculin chat icloud profile name first nickname picture photo initial hue color motivation why learning interests hobbies agreement feminine masculine gender",
  },
  {
    id: "general",
    icon: "settings",
    label: "General",
    keys: "theme appearance auto light paper dark system clair papier sombre library view cards large small list sort",
  },
  {
    id: "langs",
    icon: "globe",
    label: t("Langues", "Languages"),
    keys: "langues etudiees ajouter retirer dictionnaire hors ligne languages study add remove dictionary offline",
  },
  {
    id: "reading",
    icon: "book",
    label: t("Apprentissage", "Learning"),
    keys:
      "lecture page pages defilement mise en page police taille texte couleur auto clair papier sombre interligne largeur lignes marquage teinte soulignement terminer connus traduire phrase prononcer automatique panneau mot flottant droite immersion petit ecran tourner pages audio voix suivre lanterne reading layout scroll font size color auto light paper dark line spacing width highlighting tint underline finish known translate sentence pronounce panel word floating docked immersion small screen turn pages playback audio voice follow lantern aa apprentissage learning sauvegarder clips training progress pronunciation chinese mandarin pinyin hanzi",
  },
  {
    id: "voice",
    icon: "speaker",
    label: t("Voix", "Voice"),
    keys: "voix naturelle supertonic systeme lecture a voix haute prononciation audio natural voice system read aloud pronunciation speech",
  },
  {
    id: "discover",
    icon: "sparkle",
    label: t("Découvrir", "Discover"),
    keys: "decouvrir sources niveau a1 a2 b1 b2 c1 chaque jour podcasts videos articles chansons musique recherche youtube lemmes mots differents discover level daily songs music search lemmas",
  },
  {
    id: "podcasts",
    icon: "podcast",
    label: t("Podcasts", "Podcasts"),
    keys: "podcasts podcast gemini notebook notebooklm google ai studio cle api voix creer sur mesure sujet niveau duree key voices create custom topic level length",
  },
  {
    id: "ai",
    icon: "cpu",
    label: t("IA", "AI"),
    keys: "ia locale tuteur insight explore prechargement preload moteur engine simplification modele modeles qwen whisper asr transcription traduction chat expliquer explain tutor profil leger equilibre maximum telecharger en ligne api cle fournisseur deepseek gemini nvidia nemotron gratuit mistral openai chatgpt claude anthropic openrouter ollama lm studio serveur abonnement carte graphique gpu vulkan processeur nvidia geforce amd radeon intel local ai model models translation profile light balanced download online key provider free server subscription graphics card processor",
  },
  {
    id: "videos",
    icon: "video",
    label: t("Vidéos en ligne", "Online videos"),
    keys: "videos en ligne youtube dailymotion navigateur cookies yt-dlp composants online videos browser components",
  },
  {
    id: "backup",
    icon: "cloud",
    label: t("Sauvegarde et synchro", "Backup & sync"),
    keys: "sauvegarde importer copie bibliotheque import library copy icloud drive dropbox google drive onedrive box proton pcloud nextcloud nuage cloud dossier cle usb disque emplacement restaurer historique audio videos synchroniser synchronisation fusionner appareils iphone ipad mac backup folder usb disk location restore history sync merge devices",
  },
  {
    id: "storage",
    icon: "disk",
    label: t("Stockage", "Storage"),
    keys: "stockage espace disque place occupee go mo videos sons audio compression compresser alleger allegement leger lourd hevc h265 aac mono qualite originale compacte 720p 1080p modeles dictionnaires storage disk space used compress lighten lighter heavy quality original compact models dictionaries",
  },
  {
    id: "lingq",
    icon: "import",
    label: "LingQ",
    keys: "lingq import cle api vocabulaire lecons key vocabulary lessons",
  },
  {
    id: "about",
    icon: "info",
    label: t("À propos", "About"),
    keys: "a propos version mises a jour nouveautes visite guidee guide raccourcis clavier touches accueil credits dossier donnees about updates what's new whats new tour keyboard shortcuts keys welcome credits data folder code source logiciel libre licence gpl github source code free software license open source",
  },
];

/** Sans accents ni majuscules, pour la recherche. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function matches(tab: Tab, q: string): boolean {
  const hay = fold(`${tab.label} ${tab.keys}`);
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/** Petit voyant d'une catégorie : téléchargement en cours, à faire, mise à jour. */
function useBadges(): Partial<Record<SettingsTab, "busy" | "warn" | "light">> {
  const models = useApp((s) => s.models);
  const downloading = useApp((s) => Object.values(s.downloads).some(d => !d.error));
  const downloadFailed = useApp((s) => Object.values(s.downloads).some(d => !!d.error));
  const backupError = useBackup((s) => !!s.status?.enabled && !!s.status.error && !s.status.running);
  const lingq = useLingq((s) => s.phase === "importing");
  const online = useOnline();
  const chatgptReady = useApp((s) => !!s.settings.online_key_chatgpt);
  const usesChatGpt = useApp((s) => s.settings.translation_preload_engine === "chatgpt");
  // rien pour traduire ni converser : ni modèle sur ce Mac, ni IA en ligne prête pour les deux
  const noLlm = models.length > 0 && !models.some((m) => m.kind === "llm" && m.installed) && !(online.ready && online.words && online.chat);
  return {
    ai: downloading ? "busy" : downloadFailed || noLlm || (online.on && !online.ready) || ((online.explain || usesChatGpt) && !chatgptReady) ? "warn" : undefined,
    backup: backupError ? "warn" : undefined,
    lingq: lingq ? "busy" : undefined,
  };
}

/** Le profil en tête du menu, comme le compte dans les Réglages Système : l'avatar et le nom. */
function ProfileNavItem({ on, onClick, focusable }: { on: boolean; onClick(): void; focusable: boolean }) {
  const me = useUser();
  return (
    <button data-tab="profile" role="tab" aria-selected={on} tabIndex={focusable ? 0 : -1} className={`set-nav-item set-nav-me ${on ? "on" : ""}`} onClick={onClick} title={t("Profil", "Profile")}>
      <Avatar size={30} />
      <span className="set-nav-label">
        <strong>{me.name || t("Votre profil", "Your profile")}</strong>
        {me.name && <small>{t("Profil", "Profile")}</small>}
      </span>
    </button>
  );
}

export function Settings() {
  const tab = useApp((s) => s.settingsTab);
  const openSettings = useApp((s) => s.openSettings);
  // iPhone : la liste des catégories, puis la page choisie (« ‹ Réglages » y ramène)
  const compact = useCompact();
  const paneOpen = useApp((s) => s.settingsPane);
  const [query, setQuery] = useState("");
  const mainRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const badges = useBadges();
  const tabs = settingsTabs();
  const current = tabs.find((x) => x.id === tab) ?? tabs[0];
  const found = query.trim() ? tabs.filter((x) => matches(x, query)) : tabs;

  // Desktop consolidates 13 destinations into 5 clear groups while preserving all deep links.
  const sections: { label: string; ids: SettingsTab[] }[] = [
    { label: t("Général", "General"), ids: ["general", "reading", "profile"] },
    { label: t("Langues et voix", "Languages & Voice"), ids: ["langs", "voice"] },
    { label: t("Contenu et import", "Content & Import"), ids: ["discover", "podcasts", "videos", "lingq"] },
    { label: t("IA et modèles", "AI & Models"), ids: ["ai"] },
    { label: t("Données et à propos", "Data & About"), ids: ["backup", "storage", "about"] },
  ];
  const section = sections.find((g) => g.ids.includes(current.id))!;
  const grouped = !compact && !query.trim();
  const navigation = grouped ? sections.map((g) => {
    const id = section === g ? current.id : g.ids[0];
    const first = tabs.find((x) => x.id === g.ids[0])!;
    return { ...first, label: g.label, id, badge: g.ids.map((key) => badges[key]).find(Boolean) };
  }) : found.map((x) => ({ ...x, badge: badges[x.id] }));

  const pick = (id: SettingsTab) => {
    if (id !== tab) mainRef.current?.scrollTo(0, 0);
    if (id !== tab || (compact && !paneOpen)) openSettings(id);
  };

  // ↑ ↓ dans le menu : page précédente ou suivante (parmi celles trouvées)
  const onNavKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if ((e.target as HTMLElement).closest("input")) return;
    e.preventDefault();
    const i = navigation.findIndex((x) => x.id === tab);
    const next = navigation[(i + (e.key === "ArrowDown" ? 1 : -1) + navigation.length) % navigation.length];
    if (!next) return;
    pick(next.id);
    navRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
  };

  return (
    <>
      <WindowBar hideTitle />
      <div className={`settings-shell ${compact ? (paneOpen ? "m-pane" : "m-list") : ""}`}>
        <nav className="set-nav" ref={navRef} aria-label={t("Catégories des réglages", "Settings categories")} onKeyDown={onNavKey}>
          <h1 className="set-nav-title">{t("Réglages", "Settings")}</h1>
          <SearchField
            label={t("Rechercher un réglage", "Search settings")}
            value={query}
            onChange={setQuery}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "Enter" && found[0]) { pick(found[0].id); setQuery(""); }
            }}
          />
          <div className="set-nav-list" role="tablist" aria-orientation="vertical">
            {navigation.map((x, index) => {
              const on = x.id === tab;
              const badge = x.badge;
              const focusable = on || (index === 0 && !navigation.some((entry) => entry.id === tab));
              if (x.id === "profile") return <ProfileNavItem key={x.id} on={on} focusable={focusable} onClick={() => pick(x.id)} />;
              return (
                <button
                  key={x.id}
                  data-tab={x.id}
                  role="tab"
                  aria-selected={on}
                  tabIndex={focusable ? 0 : -1}
                  className={`set-nav-item ${on ? "on" : ""}`}
                  onClick={() => pick(x.id)}
                  title={x.label}
                >
                  <Icon name={x.icon} size={16} />
                  <span className="set-nav-label">{x.label}</span>
                  {badge && <span className={`set-badge ${badge}`} />}
                </button>
              );
            })}
            {!found.length && <p className="set-nav-empty">{t("Aucun réglage ne correspond.", "No setting matches.")}</p>}
          </div>
        </nav>

        <div className="set-main" ref={mainRef} role="tabpanel" aria-label={current.label}>
          <div className="set-pane">
            {compact && (
              <button className="set-back" onClick={() => useApp.setState({ settingsPane: false })}>
                <Icon name="back" size={18} /> {t("Réglages", "Settings")}
              </button>
            )}
            <header className="set-pane-head">
              <h2>{grouped ? section.label : current.label}</h2>
              {current.id === "ai" && (
                <button className="btn sm soft" onClick={() => useApp.getState().openGuide(3)}>
                  {t("Guide des modèles", "Model guide")}
                </button>
              )}
            </header>
            {grouped && section.ids.length > 1 && (
              <div className="settings-topics" role="group" aria-label={section.label}>
                {section.ids.map((id) => (
                  <button type="button" key={id} aria-pressed={id === tab} onClick={() => pick(id)}>
                    {tabs.find((x) => x.id === id)?.label}
                  </button>
                ))}
              </div>
            )}
            <Pane key={current.id} tab={current.id} />
          </div>
        </div>
      </div>
    </>
  );
}

function Pane({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case "profile":
      return <ProfileSection />;
    case "general":
      return <GeneralPane />;
    case "langs":
      return <LangsPane />;
    case "reading":
      return <ReadingPane />;
    case "voice":
      return <VoicePane />;
    case "discover":
      return <DiscoverPane />;
    case "podcasts":
      return <PodcastSection />;
    case "ai":
      return <AiPane />;
    case "videos":
      return <VideosPane />;
    case "backup":
      return <BackupSection />;
    case "storage":
      return <StorageSection />;
    case "lingq":
      return <LingqSection />;
    case "about":
      return <AboutPane />;
  }
}

/** Une partie d'une page : petit titre, explication facultative, puis ses réglages. */
function Section({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="set-section">
      {title && <h3>{title}</h3>}
      {note && <p>{note}</p>}
      {children}
    </section>
  );
}

// ---------- Général ----------

function GeneralPane() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  return (
    <>
      <Section
        title="Appearance & layout"
        note="Choose how Milah looks across your Library, Reader, and menus."
      >
        <div className="set-card">
          <div className="set-row">
            <div className="grow">
              <strong>Theme</strong>
              <span>Follow macOS automatically, or pick Light, warm Paper, or Dark.</span>
            </div>
            <Segmented
              id="appearance"
              label="Theme"
              value={settings.theme || "system"}
              onChange={(v) => void setSetting("theme", v)}
              options={[
                { value: "system", label: "Auto" },
                { value: "light", label: "Light" },
                { value: "paper", label: "Paper" },
                { value: "dark", label: "Dark" },
              ]}
            />
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>Library view</strong>
              <span>Show covers as large cards, a compact grid, or a sortable list.</span>
            </div>
            <Segmented
              id="set-lib-view"
              label="Library view"
              value={settings.library_view || "large"}
              onChange={(v) => void setSetting("library_view", v)}
              options={[
                { value: "large", label: "Large gallery" },
                { value: "small", label: "Small gallery" },
                { value: "list", label: "List" },
              ]}
            />
          </div>
        </div>
      </Section>
    </>
  );
}

// ---------- Langues ----------

/** « · dictionnaire hors ligne inclus », « · dictionnaire en téléchargement… » */
function DictNote({ code }: { code: LangCode }) {
  const d = useDictStatus(code);
  if (!d) return null;
  if (!d.exists) return <>{t(" · traduction par l'IA et voix naturelle", " · AI translation and natural voice")}</>;
  if (d.bundled) return <>{t(" · dictionnaire hors ligne inclus", " · offline dictionary included")}</>;
  if (d.ready) return <>{t(" · dictionnaire hors ligne prêt", " · offline dictionary ready")}</>;
  if (d.downloading) return <>{t(" · dictionnaire en téléchargement…", " · dictionary downloading…")}</>;
  return <>{t(" · dictionnaire hors ligne, téléchargé au premier usage", " · offline dictionary, downloaded on first use")}</>;
}

function LangsPane() {
  const setSetting = useApp((s) => s.setSetting);
  const lang = useApp((s) => s.lang());
  const langs = useApp((s) => s.langs)();
  const refreshKnown = useApp((s) => s.refreshKnown);
  const bump = useApp((s) => s.bumpLibrary);

  const toggleLang = async (code: LangCode) => {
    const has = langs.includes(code);
    if (has && langs.length === 1) return;
    const next = has ? langs.filter((l) => l !== code) : [...langs, code];
    await setSetting("langs", next.join(","));
    if (!has) {
      // la leçon d'accueil, sans doublon si la langue avait déjà été étudiée
      const s = STARTERS[code];
      const exists = (await api().lessonsList(code)).some((x) => x.title === s.title);
      if (!exists) await api().lessonCreate({ lang: code, title: s.title, text: s.text, collection: starterCollection() });
      bump();
    }
    if (has && code === lang) {
      await setSetting("lang", next[0]);
      await refreshKnown();
    }
  };

  return (
    <>
      <Section title={t("Vos langues", "Your languages")}>
        <div className="set-card">
          {langs.map((code) => {
            const l = langInfo(code);
            return (
              <div key={l.code} className="set-row">
                <span className="lang-badge" style={{ background: l.color }}>
                  {l.badge}
                </span>
                <div className="grow">
                  <strong>{l.name}</strong>
                  <span>
                    {l.native}
                    <DictNote code={l.code} />
                  </span>
                </div>
                <Switch on onChange={() => toggleLang(l.code)} label={t(`Ne plus étudier ${langLower(l.code)}`, `Stop studying ${l.name}`)} />
              </div>
            );
          })}
        </div>
      </Section>
      <Section title={t("Ajouter une langue", "Add a language")} note={t(`${LANGS.length} langues, chacune avec son dictionnaire hors ligne et sa voix naturelle.`, `${LANGS.length} languages, each with its offline dictionary and natural voice.`)}>
        <div className="lang-chips">
          {LANGS.filter((l) => !langs.includes(l.code)).map((l) => (
            <button key={l.code} className="lang-chip" onClick={() => toggleLang(l.code)} title={`${l.name} · ${l.native}`}>
              <span className="lang-badge" style={{ background: l.color }}>
                {l.badge}
              </span>
              {l.name}
              <Icon name="plus" size={13} stroke={2.2} />
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

// ---------- Lecture ----------

function ReadingPane() {
  const settings = useApp((s) => s.settings);
  const set = useApp((s) => s.setSetting);
  function option(key: string, label: string, fallback: boolean, hint?: string) {
    return (
      <div className="set-row">
        <div className="grow"><strong>{label}</strong>{hint && <span>{hint}</span>}</div>
        <Switch label={label} on={settings[key] === undefined ? fallback : settings[key] === "1"}
          onChange={(v) => void set(key, v ? "1" : "0")} />
      </div>
    );
  }
  return (
    <>
      <Section title={t("Au clic sur un mot", "When selecting a word")} note="Controls what happens automatically when you tap a word in the Reader.">
        <div className="set-card">
          {option("auto_sentence", t("Traduire la phrase", "Translate the sentence"), true,
            t("Affiche la traduction de toute la phrase sous le mot sélectionné.", "Shows the full sentence translation beneath the selected word."))}
          {option("auto_pronounce", t("Prononcer la sélection", "Pronounce the selection"), true,
            t("Uniquement en pause.", "Only when playback is paused."))}
        </div>
      </Section>
      <Section title={t("Chinois mandarin", "Mandarin Chinese")} note="Configure pinyin and script display for Mandarin lessons.">
        <div className="set-card"><PinyinOptions /></div>
      </Section>
      <Section title={t("Progression et entraînement", "Progress and training")} note="Choose how Milah tracks known words and saves listening clips.">
        <div className="set-card">
          {option("finish_marks_known", t("Marquer les mots bleus comme connus en fin de page", "Mark blue words as known on page completion"), true,
            t("Les mots bleus non touchés deviennent connus quand vous terminez une page.", "Untapped blue words automatically become Known when you finish a page."))}
          {option("auto_save_word_audio", t("Enregistrer les extraits audio", "Save word audio to Training"), false,
            t("Au clic sur un mot dans une leçon audio.", "Saves a clip when you select a word in an audio lesson."))}
          {settings.auto_save_word_audio === "1" && option("auto_save_more_word_audio",
            t("Garder plusieurs extraits par mot", "Keep multiple clips per word"), false)}
        </div>
      </Section>
      <p className="set-reader-tip">{t("Dans une leçon, ouvrez Aa pour régler la page, les aides et la lecture audio.",
        "Open Aa in a lesson for page layout, study aids and playback.")}</p>
    </>
  );
}

// ---------- Voix ----------

function VoicePane() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const models = useApp((s) => s.models);
  const lang = useApp((s) => s.lang());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const voiceKey = `voice_${lang}`;

  useEffect(() => {
    loadVoices().then(() => setVoices(voicesFor(lang)));
  }, [lang]);

  return (
    <>
      <Section
        title={t("Voix naturelle", "Natural voice")}
        note={t(
          "Elle prononce les mots et les expressions que vous touchez, et lit toute une leçon de texte avec le bouton « Créer l'audio ». Elle est calculée sur votre Mac, seulement quand vous en avez besoin.",
          "It pronounces the words and phrases you tap, and reads a whole text lesson with the “Create audio” button. It is computed on your Mac, only when you need it.",
        )}
      >
        <div className="set-card">
          {models
            .filter((m) => m.kind === "tts")
            .map((m) => (
              <ModelLine key={m.id} m={m} />
            ))}
          {!naturalVoiceSpeaks(lang) && (
            <div className="set-row">
              <div className="grow">
                <strong>{t(`Pas encore de voix naturelle pour ${theLang(lang)}`, `No natural voice for ${langLower(lang)} yet`)}</strong>
                <span>{t("La voix du système prononce les mots et lit les leçons, ci-dessous.", "The system voice pronounces words and reads lessons, below.")}</span>
              </div>
            </div>
          )}
          {models.some((m) => m.kind === "tts" && m.installed) && naturalVoiceSpeaks(lang) && (
            <div className="set-row">
              <div className="grow">
                <strong>{t(`Voix pour ${theLang(lang)}`, `Voice for ${theLang(lang)}`)}</strong>
                <span>{t("10 voix, comprises dans le téléchargement ; elle lit aussi l'audio créé pour vos leçons", "10 voices, included in the download; it also reads the audio created for your lessons")}</span>
              </div>
              <select className="select" value={naturalVoiceFor(lang)} onChange={(e) => setSetting(`tts_voice_${lang}`, e.target.value)} aria-label={t("Voix naturelle", "Natural voice")}>
                {[...new Set(naturalVoices().map((v) => v.group))].map((g) => (
                  <optgroup key={g} label={g}>
                    {naturalVoices()
                      .filter((v) => v.group === g)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <button
                className="icon-btn"
                onClick={() => void pronounce(STARTERS[lang].text.split(/[.!?。]/)[0].split(/\s+/).slice(0, 8).join(" "), lang, settings[voiceKey])}
                aria-label={t("Écouter la voix naturelle", "Listen to the natural voice")}
              >
                <Icon name="speaker" />
              </button>
            </div>
          )}
        </div>
      </Section>
      <Section title={t("Lecture à voix haute", "Reading aloud")} note={t("Les voix du système lisent la leçon à voix haute sans préparation.", "The system voices read the lesson aloud with no preparation.")}>
        <div className="set-card">
          <div className="set-row">
            <div className="grow">
              <strong>{t(`Voix du système pour ${theLang(lang)}`, `System voice for ${theLang(lang)}`)}</strong>
              <span className="num">
                {voices.length
                  ? t(`${voices.length} voix disponible${voices.length > 1 ? "s" : ""}`, `${voices.length} voice${voices.length > 1 ? "s" : ""} available`)
                  : t("Aucune voix installée pour cette langue", "No voice installed for this language")}
                {isWindows
                  ? t(" · d'autres voix dans Paramètres › Heure et langue › Voix", " · more voices in Settings › Time & language › Speech")
                  : t(" · d'autres voix dans Réglages Système › Accessibilité › Contenu énoncé", " · more voices in System Settings › Accessibility › Spoken Content")}
              </span>
            </div>
            <select className="select" value={settings[voiceKey] ?? ""} onChange={(e) => setSetting(voiceKey, e.target.value)} aria-label={t("Voix", "Voice")}>
              <option value="">{t("Automatique (la plus naturelle)", "Automatic (the most natural)")}</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} · {v.lang}
                </option>
              ))}
            </select>
            <button
              className="icon-btn"
              onClick={() => sayWord(STARTERS[lang].text.split(".")[0], lang, settings[voiceKey], Number(settings.tts_rate) || 0.95)}
              aria-label={t("Écouter la voix", "Listen to the voice")}
            >
              <Icon name="speaker" />
            </button>
          </div>
        </div>
      </Section>
    </>
  );
}

// ---------- Découvrir ----------

/** Réglages › Découvrir : la lecture quotidienne des sources, et le niveau de la langue active. */
function DiscoverPane() {
  const lang = useApp((s) => s.lang());
  const auto = useApp((s) => s.settings.discover_auto) !== "0";
  const setSetting = useApp((s) => s.setSetting);
  const { level, auto: estimatedLevel, estimated, estimate } = useLevel(lang);
  const forms = count(estimate.forms, "mot connu", "mots connus", "known word", "known words");
  return (
    <Section
      note={t("Seules les listes publiques sont consultées en arrière-plan.", "Background refresh checks public feeds only.")}
    >
      <div className="set-card">
        <div className="set-row">
          <div className="grow">
            <strong>{t("Actualisation en arrière-plan", "Background refresh")}</strong>
            <span>{t("Désactivez pour actualiser manuellement dans Découvrir.", "Turn off to refresh manually in Discover.")}</span>
          </div>
          <Switch on={auto} onChange={(v) => setSetting("discover_auto", v ? "1" : "0")} label={t("Chercher en arrière-plan", "Look in the background")} />
        </div>
        <div className="set-row">
          <div className="grow">
            <strong>{t(`Votre niveau en ${langLower(lang)}`, `Your level in ${langLower(lang)}`)}</strong>
            <span>
              {estimatedLevel
                ? t(`Estimé d'après ${unitsLabel(estimate)}`, `Estimated from ${unitsLabel(estimate)}`)
                : t(`Choisi par vous (estimé : ${levelName(estimated)})`, `Chosen by you (estimated: ${levelName(estimated)})`)}
            </span>
          </div>
          <button type="button" className="btn sm soft" onClick={() => useApp.getState().go("discover")}>
            {levelName(level)} · {t("Modifier dans Découvrir", "Change in Discover")}
          </button>
        </div>
        <details className="level-details">
          <summary>{t("Comment le niveau est estimé", "How the estimate works")}</summary>
          <LevelExplained lang={lang} forms={forms} />
        </details>
      </div>
    </Section>
  );
}

/** Comment le niveau est estimé : les formes connues regroupées par mot de base, et le prochain palier. */
function LevelExplained({ lang, forms }: { lang: LangCode; forms: string }) {
  const { estimate: e } = useLevel(lang);
  const span = e.next ? e.next - e.floor : 0;
  const pct = span ? Math.min(100, Math.max(3, ((e.units - e.floor) / span) * 100)) : 100;
  let how: string;
  if (e.unit === "kanji") how = t("En japonais, Milah compte les kanji que vous connaissez : c'est eux qui ouvrent les textes.", "In Japanese, Milah counts the kanji you know: they are what opens up texts.");
  else if (e.unit === "syllables") how = t("En vietnamien, Milah compte les syllabes que vous connaissez : un mot en compte une ou deux.", "In Vietnamese, Milah counts the syllables you know: a word has one or two.");
  else if (lang === "zh")
    how = t(
      "En chinois, les mots ne changent pas de forme : chacun de vos mots connus compte une fois. Les paliers suivent ceux du HSK (environ 1 300 mots au niveau 2, 4 300 au niveau 5).",
      "In Chinese, words never change form: each word you know counts once. The steps follow the HSK (about 1,300 words at level 2, 4,300 at level 5).",
    );
  else if (e.exact)
    how = t(
      `Vos ${forms} sont regroupés par mot de base grâce au dictionnaire, comme « parle », « parlait » et « parlé » ne comptent qu'une fois. Les mots que le dictionnaire ignore (noms propres) comptent pour moitié.`,
      `Your ${forms} are grouped by base word thanks to the dictionary, the way “speak”, “spoke” and “spoken” count only once. Words the dictionary doesn't know (proper names) count for half.`,
    );
  else
    how = t(
      `Le dictionnaire ${inLang(lang)} n'est pas encore sur ce Mac : Milah estime le nombre de mots de base d'après vos ${forms}, selon le nombre de formes qu'ont les mots dans cette langue.`,
      `The ${langLower(lang)} dictionary isn't on this Mac yet: Milah estimates the number of base words from your ${forms}, based on how many forms words have in this language.`,
    );
  return (
    <div className="set-row level-explained">
      <div className="grow">
        <strong>
          {unitsLabel(e)} · {levelName(e.level)}
        </strong>
        <span>{how}</span>
        {e.next > 0 && (
          <>
            <div className="bar" style={{ marginTop: 10, maxWidth: 360 }}>
              <i style={{ width: `${pct}%` }} />
            </div>
            <span className="num" style={{ marginTop: 6 }}>
              {t(
                `${levelName(e.level + 1)} à partir de ${formatNumber(e.next)} : encore ≈ ${formatNumber(e.next - e.units)}`,
                `${levelName(e.level + 1)} from ${formatNumber(e.next)}: about ${formatNumber(e.next - e.units)} to go`,
              )}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- IA ----------

function ModelLine({ m, recommended }: { m: ModelRow; recommended?: boolean }) {
  const profile = PROFILES.find(p => p.llm === m.id);
  const dl = useApp((s) => s.downloads[m.id]);
  const download = useApp((s) => s.download);
  const cancel = useApp((s) => s.cancelDownload);
  const refresh = useApp((s) => s.refreshModels);
  const setSetting = useApp((s) => s.setSetting);
  const settings = useApp((s) => s.settings);
  // la voix n'a qu'un modèle : pas de choix « Utiliser »
  const activeKey = m.kind === "llm" ? "llm_model" : m.kind === "asr" ? "asr_model" : null;
  const isActive = !!activeKey && settings[activeKey] === m.id;

  const select = async () => {
    if (profile) await setSetting("asr_model", profile.asr);
    if (activeKey) await setSetting(activeKey, m.id);
    if (!m.installed) await download(m.id);
  };

  const remove = async () => {
    const ok = await confirmAsk(
      t(`Supprimer ${m.name} (${formatBytes(m.size)}) de ce Mac ?`, `Delete ${m.name} (${formatBytes(m.size)}) from this Mac?`),
      t("Supprimer le modèle", "Delete the model"),
      t("Supprimer", "Delete"),
    );
    if (!ok) return;
    await api().modelDelete(m.id);
    await refresh();
    if (isActive && activeKey) {
      const fallback = useApp.getState().models.find(x => x.kind === m.kind && x.installed);
      if (fallback) await setSetting(activeKey, fallback.id);
    }
  };

  return (
    <div className="set-row model-row">
      <div className="grow">
        <strong>
          {profile ? `${profile.name} · ${m.name}` : m.name} {recommended && !(isActive && m.installed) && <span className="chip">{t("Conseillé", "Suggested")}</span>} {isActive && m.installed && <span className="chip light" style={{ marginLeft: 6, height: 22 }}>{t("Actif", "Active")}</span>}
        </strong>
        <span>
          {formatBytes(m.size)} · {profile?.desc ?? m.detail}
        </span>
        {dl && !dl.error && (
          <>
            <div className="bar live">
              <i style={{ width: `${(dl.received / Math.max(1, dl.total)) * 100}%` }} />
            </div>
            <span className="num">
              {t(`${formatBytes(dl.received)} sur ${formatBytes(dl.total)}`, `${formatBytes(dl.received)} of ${formatBytes(dl.total)}`)}
              {dl.speed > 0 ? ` · ${formatBytes(dl.speed)}/s` : ""}
            </span>
          </>
        )}
        {dl?.error && <span style={{ color: "var(--danger)" }}>{dl.error}</span>}
      </div>
      {m.installed ? (
        <>
          {activeKey && !isActive && (
            <button className="btn sm soft" onClick={select}>
              {t("Utiliser", "Use")}
            </button>
          )}
          <button className="icon-btn" onClick={remove} aria-label={t(`Supprimer ${m.name}`, `Delete ${m.name}`)}>
            <Icon name="trash" size={16} />
          </button>
        </>
      ) : dl && !dl.error ? (
        <button className="btn sm ghost" onClick={() => cancel(m.id)}>
          {t("Annuler", "Cancel")}
        </button>
      ) : (
        <button className="btn sm outline" onClick={select}>
          <Icon name="download" size={14} /> {m.partial > 0 || dl?.error ? t("Reprendre", "Resume") : t("Télécharger", "Download")}
        </button>
      )}
    </div>
  );
}

function AiPane() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const models = useApp((s) => s.models);
  const lang = settings.lang;
  const writer = writerFor(models, lang);
  const online = useOnline();
  const local = !online.on && !online.explain && settings.translation_preload_engine !== "chatgpt";
  const advised = useRecommendedProfile();
  const installedLlm = models.find((m) => m.kind === "llm" && m.installed && m.id === settings.llm_model) ?? models.find((m) => m.kind === "llm" && m.installed);
  const lines = (kind: ModelRow["kind"]) => models.filter((m) => m.kind === kind).map((m) => <ModelLine key={m.id} m={m} recommended={PROFILES.some(p => p.id === advised && p.llm === m.id)} />);

  return (
    <>
      <Section title={t("IA locale", "Local AI")} note={t(
        "Téléchargez un modèle pour lire hors ligne, sans abonnement.",
        "Download one model to use AI offline. Smaller models prepare chapters faster and use less memory.",
      )}>
        <div className="set-card">
          {lines("llm")}
          {!!installedLlm && !local && (
            <div className="set-row">
              <span className="grow">Use {installedLlm.name} for all AI features</span>
              <button className="btn soft sm" onClick={async () => {
                for (const key of LOCAL_FEATURE_SETTINGS) await setSetting(key, "local");
              }}>Use local AI</button>
            </div>
          )}
        </div>
      </Section>
      {isWindows && <GpuSection />}
      <OnlineSection />
      <details className="model-details">
        <summary>{t("Transcription audio et vidéo", "Audio and video transcription")}</summary>
        <Section title="Whisper" note={t("Whisper transcrit et synchronise les mots avec le son.", "Whisper transcribes speech and aligns each word with the audio.")}>
          <div className="set-card">{lines("asr")}</div>
        </Section>
        <Section
          title={t("Texte des transcriptions", "Transcript text")}
          note={
            t(
              "Un modèle facultatif peut améliorer le texte pendant que Whisper synchronise les mots. Qwen3-ASR prend en charge 15 langues et Parakeet 18 langues européennes.",
              "An optional model can improve the transcript while Whisper aligns the words. Qwen3-ASR supports 15 languages and Parakeet supports 18 European languages.",
            ) +
            " " +
            (writer
              ? t(`${capital(inLang(lang))}, ${shortName(writer)} écrit le texte.`, `${capital(inLang(lang))}, ${shortName(writer)} writes the text.`)
              : t(`${capital(inLang(lang))}, Whisper écrit seul le texte.`, `${capital(inLang(lang))}, Whisper writes the text alone.`))
          }
        >
          <div className="set-card">{lines("asrtext")}</div>
        </Section>
      </details>
    </>
  );
}

/** « en italien » → « En italien ». */
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Mémoire d'une carte graphique, comptée comme ses fabricants (8 Go, 12 Go). */
function gpuMemory(bytes: number): string {
  const gb = bytes / 2 ** 30;
  const n = gb < 2 ? gb.toFixed(1) : String(Math.round(gb));
  return t(`${n.replace(".", ",")} Go`, `${n} GB`);
}

/** Windows : la carte graphique sur laquelle l'IA locale calcule (Vulkan), ou le processeur. */
function GpuSection() {
  const on = useApp((s) => s.settings.ai_gpu !== "0");
  const setSetting = useApp((s) => s.setSetting);
  const [info, setInfo] = useState<GpuInfo | null>(null);
  // relue après un changement : le modèle se recharge sur la carte ou sur le processeur
  useEffect(() => {
    let alive = true;
    api()
      .gpuInfo()
      .then((i) => alive && setInfo(i))
      .catch(() => alive && setInfo({ vulkan: false, devices: [], model_on_gpu: null }));
    return () => {
      alive = false;
    };
  }, [on]);
  const gpu = info?.devices[0];

  let detail: string;
  if (!info) detail = t("Recherche de la carte graphique…", "Looking for the graphics card…");
  else if (!gpu)
    detail = info.vulkan
      ? t("Elle ne prend pas en charge Vulkan 1.2, que demande l'IA : tout se calcule sur le processeur.", "It doesn't support Vulkan 1.2, which the AI needs: everything runs on the processor.")
      : t(
          "Son pilote ne fournit pas Vulkan : tout se calcule sur le processeur. Le pilote du fabricant (NVIDIA, AMD, Intel) l'apporte souvent.",
          "Its driver doesn't provide Vulkan: everything runs on the processor. The manufacturer's driver (NVIDIA, AMD, Intel) often adds it.",
        );
  else {
    detail = gpu.integrated
      ? t(`Intégrée au processeur, ${gpuMemory(gpu.memory)} de mémoire partagée`, `Built into the processor, ${gpuMemory(gpu.memory)} of shared memory`)
      : t(`${gpuMemory(gpu.memory)} de mémoire`, `${gpuMemory(gpu.memory)} of memory`);
    if (!on) detail += t(" · inutilisée : l'IA calcule sur le processeur", " · unused: the AI runs on the processor");
    else if (info.model_on_gpu === false)
      detail += t(" · le modèle choisi n'y tient pas : il calcule sur le processeur", " · the chosen model doesn't fit: it runs on the processor");
  }

  return (
    <Section
      title={t("Carte graphique", "Graphics card")}
      note={t(
        "L'IA locale et la transcription calculent sur la carte graphique, bien plus vite que sur le processeur. Sans carte compatible, ou quand sa mémoire ne suffit pas au modèle, le processeur prend le relais.",
        "The local AI and transcription run on the graphics card, much faster than on the processor. Without a compatible card, or when its memory can't hold the model, the processor takes over.",
      )}
    >
      <div className="set-card">
        <div className="set-row">
          <div className="grow">
            <strong>{gpu ? gpu.name : info ? t("Aucune carte graphique compatible", "No compatible graphics card") : t("Carte graphique", "Graphics card")}</strong>
            <span>{detail}</span>
          </div>
          {gpu && <Switch on={on} onChange={(v) => setSetting("ai_gpu", v ? "1" : "0")} label={t("Calculer sur la carte graphique", "Compute on the graphics card")} />}
        </div>
      </div>
    </Section>
  );
}

// ---------- Vidéos en ligne ----------

function VideosPane() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const info = useApp((s) => s.info);
  // iPhone et iPad : ni yt-dlp ni cookies du navigateur, Milah lit lui-même YouTube et Dailymotion
  if (isIOS)
    return (
      <Section note={t("Collez un lien dans « Importer » : Milah en fait une leçon que vous regardez avec la transcription synchronisée.", "Paste a link in “Import”: Milah turns it into a lesson you watch with the transcript in sync.")}>
        <div className="set-card">
          <div className="set-row">
            <div className="grow">
              <strong>{t("YouTube et Dailymotion", "YouTube and Dailymotion")}</strong>
              <span>{t("Lus directement par Milah, rien à installer. Le son est transcrit sur ce Mac, l'image téléchargée dans un format que l'écran lit sans effort.", "Read directly by Milah, nothing to install. The sound is transcribed on this Mac, the picture downloaded in a format the screen plays effortlessly.")}</span>
            </div>
            <span className="dot ok" />
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>{t("Podcasts, articles, fichiers", "Podcasts, articles, files")}</strong>
              <span>{t("Flux des podcasts, Apple Podcasts, pages web et liens directs vers un son ou une vidéo.", "Podcast feeds, Apple Podcasts, web pages and direct links to audio or video.")}</span>
            </div>
            <span className="dot ok" />
          </div>
          <div className="set-row">
            <div className="grow">
              <strong>{t("Autres sites vidéo", "Other video sites")}</strong>
              <span>{t("TikTok, Instagram, Vimeo… : importez la leçon depuis Milah sur votre ordinateur, elle arrivera ici avec la sauvegarde.", "TikTok, Instagram, Vimeo…: import the lesson from Milah on your computer, it will arrive here with the backup.")}</span>
            </div>
          </div>
        </div>
      </Section>
    );
  return (
    <Section note={t("Collez un lien dans « Importer » : Milah en fait une leçon que vous regardez avec la transcription synchronisée.", "Paste a link in “Import”: Milah turns it into a lesson you watch with the transcript in sync.")}>
      <div className="set-card">
        <div className="set-row">
          <div className="grow">
            <strong>{t("Navigateur connecté à YouTube", "Browser signed in to YouTube")}</strong>
            <span>{t("Utilisé seulement si YouTube demande de se connecter pour une vidéo.", "Used only if YouTube asks you to sign in for a video.")}</span>
          </div>
          <select className="select" value={settings.youtube_browser ?? ""} onChange={(e) => setSetting("youtube_browser", e.target.value)} aria-label={t("Navigateur", "Browser")}>
            <option value="">{t("Aucun", "None")}</option>
            <option value="safari">Safari</option>
            <option value="chrome">Chrome</option>
            <option value="firefox">Firefox</option>
            <option value="brave">Brave</option>
            <option value="edge">Edge</option>
            <option value="vivaldi">Vivaldi</option>
            <option value="opera">Opera</option>
          </select>
        </div>
        <div className="set-row">
          <div className="grow">
            <strong>{t("Composants vidéo", "Video components")}</strong>
            <span>
              {info?.ytdlp
                ? t("Installés et tenus à jour automatiquement.", "Installed and kept up to date automatically.")
                : t("Installés automatiquement au premier import (environ 40 Mo).", "Installed automatically on the first import (about 40 MB).")}
            </span>
          </div>
          <span className={`dot ${info?.ytdlp ? "ok" : ""}`} />
        </div>
      </div>
    </Section>
  );
}

// ---------- À propos ----------

function AboutPane() {
  const info = useApp((s) => s.info);
  const openGuide = useApp((s) => s.openGuide);
  const openNews = useApp((s) => s.openNews);
  const startTour = useApp((s) => s.startTour);
  const version = info?.version.match(/\d+\.\d+\.\d+/)?.[0] ?? "";

  const update = useUpdate();
  const installingLine =
    update.stage === "verifying"
      ? t("Vérification de l’empreinte et de la signature…", "Verifying checksum and signature…")
      : update.stage === "extracting"
        ? t("Décompression de la mise à jour…", "Extracting update…")
        : update.stage === "installing"
          ? t("Remplacement de Milah.app…", "Installing update…")
          : update.percent > 0
            ? t(`Téléchargement… ${update.percent} %`, `Downloading… ${update.percent}%`)
            : t("Téléchargement et vérification…", "Downloading and verifying…");
  const updateLine = {
    idle: t("Vérifier les nouvelles versions sur GitHub.", "Check GitHub Releases for new versions."),
    checking: t("Recherche en cours…", "Checking…"),
    available: update.canInstall
      ? t(`Version ${update.version} disponible.`, `Version ${update.version} is available.`)
      : `${t(`Version ${update.version} disponible.`, `Version ${update.version} is available.`)} ${update.blockedReason}`.trim(),
    installing: installingLine,
    ready: t("Redémarrez pour ouvrir la nouvelle version.", "Restart to open the new version."),
    current: t("Vous avez la dernière version.", "You have the latest version."),
    error: update.error,
  }[update.phase];

  return (
    <>
      <div className="about-hero">
        <img src={appIcon} width={72} height={72} alt="" />
        <div>
          <strong className="about-name">Milah</strong>
          {version && <span className="about-version num">{t(`Version ${version}`, `Version ${version}`)}</span>}
        </div>
      </div>

      <Section title={t("Découvrir Milah", "Getting to know Milah")}>
        <div className="set-card">
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="sparkle" size={16} />
            </span>
            <div className="grow">
              <strong>{t("Nouveautés", "What's new")}</strong>
              <span>{t("Ce qui a changé dans chaque version de Milah.", "What changed in each version of Milah.")}</span>
            </div>
            <button className="btn sm soft" onClick={() => openNews("all")}>
              {t("Voir les nouveautés", "See what's new")}
            </button>
          </div>
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="book" size={16} />
            </span>
            <div className="grow">
              <strong>Guided tour</strong>
              <span>Step by step inside a real lesson: word colors, contextual lookup, AI models, and synced audio.</span>
            </div>
            <button className="btn sm primary" onClick={() => void startTour()}>
              Start the tour
            </button>
          </div>
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="bulb" size={16} />
            </span>
            <div className="grow">
              <strong>{t("Petit guide", "Short guide")}</strong>
              <span>{t("Le principe de Milah et le rôle de chaque modèle d'IA, en quatre images.", "How Milah works and what each AI model does, in four pictures.")}</span>
            </div>
            <button className="btn sm soft" onClick={() => openGuide()}>
              {t("Ouvrir le guide", "Open the guide")}
            </button>
          </div>
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="keyboard" size={16} />
            </span>
            <div className="grow">
              <strong>{t("Raccourcis clavier", "Keyboard shortcuts")}</strong>
              <span>
                {isWindows
                  ? t("Tout ce qui se fait au clavier, dans une leçon et partout ailleurs. Aussi avec Ctrl+/.", "Everything you can do from the keyboard, in a lesson and everywhere else. Also with Ctrl+/.")
                  : t("Tout ce qui se fait au clavier, dans une leçon et partout ailleurs. Aussi dans le menu Aide, ⌘/.", "Everything you can do from the keyboard, in a lesson and everywhere else. Also in the Help menu, ⌘/.")}
              </span>
            </div>
            <button className="btn sm soft" onClick={openShortcuts}>
              {t("Voir les raccourcis", "See shortcuts")}
            </button>
          </div>
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="sun" size={16} />
            </span>
            <div className="grow">
              <strong>{t("Écran d'accueil", "Welcome screen")}</strong>
              <span>{t("Revoir l’accueil de Milah. Vos leçons et votre vocabulaire restent intacts.", "See Milah’s welcome again. Your lessons and vocabulary stay intact.")}</span>
            </div>
            <button className="btn sm soft" onClick={() => useApp.getState().setReplay(true)}>
              {t("Revoir l'accueil", "Replay the welcome")}
            </button>
          </div>
        </div>
      </Section>

      <Section title={t("Cette installation", "This installation")}>
        <div className="set-card">
          {canUpdate && (
            <div className="set-row">
              <div className="grow">
                <strong>{t("Mises à jour", "Updates")}</strong>
                <span>{updateLine}</span>
              </div>
              {update.phase === "ready" ? (
                <button className="btn sm primary" onClick={() => void api().appRelaunch()}>{t("Redémarrer", "Restart")}</button>
              ) : update.phase === "available" ? (
                <button className="btn sm primary" onClick={() => void update.install()}>
                  {update.canInstall ? t("Installer", "Install Update") : t("Télécharger sur GitHub", "Download on GitHub")}
                </button>
              ) : (
                <button className="btn sm soft" disabled={update.phase === "checking" || update.phase === "installing"} onClick={() => void update.check()}>
                  {t("Rechercher les mises à jour", "Check for Updates")}
                </button>
              )}
            </div>
          )}
          <div className="set-row">
            <div className="grow">
              <strong>{t("Données", "Data")}</strong>
              <span className="set-path">{info?.data_dir ?? ""}</span>
            </div>
            {isTauri && info && (
              <button className="btn sm soft" onClick={() => import("@tauri-apps/plugin-opener").then((o) => o.revealItemInDir(info.data_dir))}>
                {t("Ouvrir le dossier", "Open the folder")}
              </button>
            )}
          </div>
        </div>
      </Section>

      <Section title={t("Crédits", "Credits")}>
        <div className="set-card">
          <div className="set-row">
            <span className="set-row-icon">
              <Icon name="globe" size={16} />
            </span>
            <div className="grow">
              <strong>Source code</strong>
              <span>GPL-3.0 · Open-source macOS language-learning app.</span>
            </div>
            <button className="btn sm soft" onClick={() => void openSource(SOURCE_URL)}>
              {t("Voir sur GitHub", "View on GitHub")}
            </button>
          </div>
        </div>
        <p className="set-credits">
          {t(
            "Dictionnaires : Wiktionnaire via Kaikki / Wiktextract, CC-CEDICT (MDBG), CFDICT (Chine Informations) ; JMdict et KANJIDIC2, selon la licence de l'Electronic Dictionary Research and Development Group ; corpus Universal Dependencies (tous CC BY-SA 4.0). Traduction : Qwen3.5 (Apache 2.0) par llama.cpp (MIT). Transcription : Qwen3-ASR (Apache 2.0) par llama.cpp, Parakeet TDT 0.6B v3 de NVIDIA (CC BY 4.0) par sherpa-onnx, et Whisper (MIT) par whisper.cpp. Voix : Supertonic 3 par sherpa-onnx (Apache 2.0). Polices : Literata, Newsreader, Geist (OFL).",
            "Dictionaries: Wiktionary via Kaikki / Wiktextract, CC-CEDICT (MDBG), CFDICT (Chine Informations); JMdict and KANJIDIC2, used under the Electronic Dictionary Research and Development Group licence; Universal Dependencies treebanks (all CC BY-SA 4.0). Translation: Qwen3.5 (Apache 2.0) with llama.cpp (MIT). Transcription: Qwen3-ASR (Apache 2.0) with llama.cpp, NVIDIA's Parakeet TDT 0.6B v3 (CC BY 4.0) with sherpa-onnx, and Whisper (MIT) with whisper.cpp. Voice: Supertonic 3 with sherpa-onnx (Apache 2.0). Fonts: Literata, Newsreader, Geist (OFL).",
          )}
        </p>
        <details className="set-credits">
          <summary>Mandarin pronunciation · pinyin-pro (MIT) and @pinyin-pro/data (ISC)</summary>
          <p style={{ whiteSpace: "pre-line" }}>{pinyinLicense}</p>
        </details>
      </Section>
    </>
  );
}
