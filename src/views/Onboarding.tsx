import appIcon from "../../src-tauri/icons/128x128@2x.png";
import { useEffect, useRef, useState } from "react";
import { Avatar, AvatarArt } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { useCompact } from "../components/MobileNav";
import { Orb, Segmented, Switch } from "../components/ui";
import { api, errorText } from "../lib/api";
import { formatWhen, isCloud, pickBackupFolder, placeDir, reloadProgress, restoreStage, useBackup } from "../lib/backup";
import { count, t, type UiLang } from "../lib/i18n";
import { LANGS, STARTERS, featuredLangs, flagOf, langInfo, langLower, starterCollection, type LangInfo } from "../lib/langs";
import { inFolder, isIOS } from "../lib/platform";
import { PROFILES, useRecommendedProfile } from "../lib/profiles";
import { formatBytes, formatNumber, useApp } from "../lib/store";
import type { BackupInfo, BackupRestored, LangCode } from "../lib/types";
import { HUES, NAME_MAX, avatarString, avatarStyles, choosePhoto, newSeed, userFrom, type AvatarStyle } from "../lib/user";
import { useDraft } from "./ProfileSection";

function UiLangSwitch() {
  const ui = (useApp((s) => s.settings.ui_lang) || "fr") as UiLang;
  const setSetting = useApp((s) => s.setSetting);
  return (
    <div className="ob-uilang no-drag">
      <Segmented
        id="onboarding-interface-language"
        label="Langue · Language"
        value={ui}
        onChange={(code) => void setSetting("ui_lang", code)}
        options={[
          { value: "fr", label: <span lang="fr">Français</span> },
          { value: "en", label: <span lang="en">English</span> },
        ]}
      />
    </div>
  );
}

export function Onboarding() {
  const setSetting = useApp((s) => s.setSetting);
  const download = useApp((s) => s.download);
  const models = useApp((s) => s.models);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const openLesson = useApp((s) => s.openLesson);
  const replay = useApp((s) => s.replay);
  const setReplay = useApp((s) => s.setReplay);
  const compact = useCompact();
  const [n, setN] = useState(0);
  // en relecture, les langues déjà choisies restent cochées
  const [langs, setLangs] = useState<LangCode[]>(() => (replay ? useApp.getState().langs() : []));
  const [profile, setProfile] = useState("balanced");
  // iPhone et iPad : le profil conseillé selon la mémoire de l'appareil, tant que rien n'est choisi
  const advised = useRecommendedProfile();
  const chose = useRef(false);
  useEffect(() => {
    if (!chose.current) setProfile(advised);
  }, [advised]);
  // « Qu'est-ce qu'un modèle ? » déplié à l'étape de l'IA
  const [what, setWhat] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  // sauvegarde : retrouver une progression (étape 4), ou sauvegarder la nouvelle
  const backup = useBackup((s) => s.status);
  const restoring = useBackup((s) => s.restoring);
  const restoreError = useBackup((s) => s.restoreError);
  const [found, setFound] = useState<BackupInfo[] | null>(null);
  // iPhone et iPad : le dossier « Milah » d'iCloud Drive se choisit d'abord dans l'app Fichiers
  const [needFolder, setNeedFolder] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [restored, setRestored] = useState<BackupRestored | null>(null);
  // le profil de la sauvegarde restaurée (« Bon retour, Léa »)
  const [restoredUser, setRestoredUser] = useState<ReturnType<typeof userFrom> | null>(null);
  // profil : le nom se tape ici, l'avatar suit aussitôt
  const [meName, setMeName, saveMeName] = useDraft("user_name", NAME_MAX);
  const meAvatar = useApp((s) => s.settings.user_avatar ?? "");
  const mePhoto = useApp((s) => s.settings.user_photo ?? "");
  const me = userFrom(meName, meAvatar, mePhoto);
  const firstName = useApp((s) => (s.settings.user_name ?? "").trim());
  const [saveCloud, setSaveCloud] = useState(true);
  // nuages du Mac : sans iCloud Drive, la sauvegarde va dans le premier autre (Dropbox, Google Drive…)
  const places = useBackup((s) => s.places);
  const fallback = backup && !backup.dir ? places?.find((p) => p.kind !== "icloud") : undefined;
  // proposée tant que l'utilisateur n'a pas choisi (pas en relecture d'une sauvegarde déjà réglée)
  const offerBackup = !!backup && (!!backup.dir || !!fallback) && !backup.decided;
  // « iCloud Drive », « Dropbox »… ; vide pour un dossier ordinaire
  const cloudName = backup?.dir ? (backup.icloud ? "iCloud Drive" : isCloud(backup.place) ? backup.place.name : "") : (fallback?.name ?? "");
  // là où l'on cherche une sauvegarde à restaurer : seulement l'emplacement retenu
  const hereName = backup?.dir ? cloudName : "";

  useEffect(() => {
    void useBackup.getState().refresh();
    void useBackup.getState().loadPlaces();
  }, []);

  useEffect(() => {
    stageRef.current?.scrollTo(0, 0);
  }, [n]);

  const toggle = (c: LangCode) => setLangs((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]));
  const featured = ["he", ...featuredLangs()].map(langInfo);
  const others = LANGS.filter((l) => !featured.some((f) => f.code === l.code));

  const langCard = (l: LangInfo) => {
    const on = langs.includes(l.code);
    return (
      <button
        key={l.code}
        className={`ob-card ${on ? "on" : ""}`}
        onClick={() => toggle(l.code)}
        aria-pressed={on}
        title={`${l.name} · ${l.native}`}
      >
        <span className="hello" lang={l.code} dir={l.rtl ? "rtl" : undefined}>
          {l.hello}
        </span>
        <span className="meta">
          <span className="dot-lang" style={{ background: l.color }} />
          {featured.some((f) => f.code === l.code) && l.name !== l.native ? `${l.name} · ${l.native}` : l.name}
        </span>
        {on && (
          <span className="tick">
            <Icon name="check" size={14} stroke={2.6} />
          </span>
        )}
      </button>
    );
  };

  // iPhone : un drapeau et le nom de la langue, trois par ligne
  const flagTile = (l: LangInfo) => {
    const on = langs.includes(l.code);
    return (
      <button
        key={l.code}
        className={`ob-flag ${on ? "on" : ""}`}
        onClick={() => toggle(l.code)}
        aria-pressed={on}
      >
        <span className="ob-flag-art" aria-hidden="true">
          {flagOf(l)}
        </span>
        <span className="ob-flag-name">{l.name}</span>
        {on && (
          <span className="tick">
            <Icon name="check" size={11} stroke={3} />
          </span>
        )}
      </button>
    );
  };

  const startDownload = () => {
    const p = PROFILES.find((x) => x.id === profile)!;
    void setSetting("llm_model", p.llm);
    void setSetting("asr_model", p.asr);
    if (!models.find((m) => m.id === p.llm)?.installed) void download(p.llm);
    setN(4);
  };

  // ---------- retrouver une progression ----------

  const search = async () => {
    setFound(null);
    setSearchError("");
    try {
      const list = (await api().backupList()).filter((b) => !b.newer);
      setFound(list);
      setPicked(list[0]?.key ?? null);
    } catch (e) {
      setFound([]);
      setSearchError(errorText(e));
    }
  };

  const openRestore = () => {
    useBackup.setState({ restoreError: "" });
    setN(5);
    if (isIOS && !backup?.dir) {
      setNeedFolder(true);
      return;
    }
    void search();
  };

  const chooseFolder = async () => {
    const dir = await pickBackupFolder();
    if (!dir) return;
    setNeedFolder(false);
    if (!isIOS) await setSetting("backup_dir", dir);
    await useBackup.getState().refresh();
    void search();
  };

  // la sauvegarde d'un autre Mac peut être dans un autre nuage que celui de ce Mac
  const otherPlaces = (places ?? []).filter((p) => (p.kind === "icloud" ? !backup?.icloud : !inFolder(backup?.dir ?? "", p.path) || backup?.dir === p.path));
  const searchIn = async (p: NonNullable<typeof places>[number]) => {
    const dir = await placeDir(p);
    if (dir === null) return;
    await setSetting("backup_dir", dir);
    await useBackup.getState().refresh();
    void search();
  };

  const doRestore = async () => {
    const info = found?.find((b) => b.key === picked);
    if (!info) return;
    const r = await useBackup.getState().restore(info, null);
    if (!r) return;
    setRestored(r);
    setRestoredUser(userFrom(info.name, info.avatar, info.photo));
    // les modèles d'IA ne voyagent pas avec la sauvegarde : on propose de les télécharger
    setN(models.some((m) => m.kind === "llm" && m.installed) ? 4 : 3);
  };

  const finishRestored = async () => {
    await reloadProgress();
    setReplay(false);
  };

  const finish = async () => {
    await setSetting("langs", langs.join(","));
    await setSetting("lang", langs[0]);
    let first = 0;
    for (const l of langs) {
      const s = STARTERS[l];
      // pas de doublon si la leçon d'accueil existe déjà (relecture de l'accueil)
      const existing = (await api().lessonsList(l)).find((x) => x.title === s.title);
      const id = existing ? existing.id : await api().lessonCreate({ lang: l, title: s.title, text: s.text, collection: starterCollection(), kind: "text" });
      if (!first) first = id;
    }
    await refreshKnown();
    if (offerBackup && saveCloud && fallback) {
      const dir = await placeDir(fallback);
      if (dir !== null) await setSetting("backup_dir", dir);
    }
    if (offerBackup) await setSetting("backup_on", saveCloud ? "1" : "0");
    // les nouveautés de cette version ne concernent pas qui découvre Milah
    const version = useApp.getState().info?.version.match(/\d+\.\d+\.\d+/)?.[0];
    if (version) await setSetting("seen_version", version);
    await setSetting("onboarded", "1");
    setReplay(false);
    openLesson(first);
    // puis la visite guidée, dans cette première leçon
    void useApp.getState().startTour();
    // macOS demande l'accès au nuage maintenant, juste après le choix
    if (offerBackup && saveCloud) void useBackup.getState().save();
  };

  const completeSetup = async () => {
    if (finishing) return;
    setFinishing(true);
    setFinishError("");
    try {
      await (restored ? finishRestored() : finish());
    } catch (error) {
      setFinishError(errorText(error));
      setFinishing(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && n === 0 && e.target === document.body) setN(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);

  return (
    <main className="ob">
      <header className="ob-top drag" data-tauri-drag-region>
        <UiLangSwitch />
      </header>
      <div className="ob-stage" ref={stageRef}>
        {n === 0 && (
          <div className="ob-step welcome">
            <img src={appIcon} width={104} height={104} alt="" />
            <h1 className="ob-word">Milah</h1>
            <p className="ob-sub">{t("Apprenez une langue en lisant et en écoutant.", "Learn a language by reading and listening.")}</p>
            <div className="ob-welcome-actions">
              <button className="btn primary ob-cta" onClick={() => setN(1)}>
                {t("Commencer", "Get started")} <Icon name="forward" size={16} />
              </button>
              {!replay && (
                <button className="btn ghost" onClick={openRestore}>
                  {t("Restaurer une sauvegarde…", "Restore a backup…")}
                </button>
              )}
            </div>
          </div>
        )}

        {n === 1 && (
          <div key="1" className="ob-step form">
            <h2>{t("Profil", "Profile")}</h2>
            <p className="ob-sub">
              {t(
                "Votre profil reste sur cet appareil et dans votre sauvegarde.",
                "Your profile stays on this device and in your backup.",
              )}
            </p>
            <div className="ob-me">
                <Avatar size={56} spec={me.avatar} name={me.name} photo={me.photo} empty={me.empty} />
              <input
                className="input ob-name"
                value={meName}
                placeholder={t("Votre prénom ou un pseudo", "Your first name or a nickname")}
                onChange={(e) => setMeName(e.target.value)}
                onBlur={saveMeName}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  saveMeName();
                  setN(2);
                }}
                aria-label={t("Votre prénom ou un pseudo", "Your first name or a nickname")}
                spellCheck={false}
                autoComplete="off"
                autoFocus
              />
              <ObAvatarPicker name={me.name} />
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(0)}>
                {t("Retour", "Back")}
              </button>
              <button
                className="btn primary ob-cta"
                onClick={() => {
                  saveMeName();
                  setN(2);
                }}
              >
                {meName.trim() || !me.empty ? t("Continuer", "Continue") : t("Plus tard", "Later")} <Icon name="forward" size={16} stroke={2} />
              </button>
            </div>
          </div>
        )}

        {n === 2 && (
          <div key="2" className="ob-step form">
            {/* « voulez-vous » ne se coupe pas au trait d'union (gare au petit écran de l'iPhone) */}
            <h2>
              {firstName
                ? t(`${firstName}, quelles langues voulez-\u2060vous apprendre ?`, `${firstName}, which languages do you want to learn?`)
                : t("Quelles langues voulez-\u2060vous apprendre ?", "Which languages do you want to learn?")}
            </h2>
            <p className="ob-sub">
              {t(
                "Chacune a son dictionnaire hors ligne, sa bibliothèque et son vocabulaire. Vous pourrez en ajouter ou en retirer plus tard.",
                "Each one has its own offline dictionary, library and vocabulary. You can add or remove languages later.",
              )}
            </p>
            <div className="ob-langs-scroll">
              <div className="ob-group">{t("Les plus étudiées", "Most studied")}</div>
              {compact ? (
                <div className="ob-grid flags">{featured.map(flagTile)}</div>
              ) : (
                <div className="ob-grid langs">{featured.map(langCard)}</div>
              )}
              <div className="ob-group">{t("Autres langues", "More languages")}</div>
              {compact ? (
                <div className="ob-grid flags">{others.map(flagTile)}</div>
              ) : (
                <div className="ob-grid langs">{others.map(langCard)}</div>
              )}
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(1)}>
                {t("Retour", "Back")}
              </button>
              <button className="btn primary ob-cta" disabled={!langs.length} onClick={() => setN(3)}>
                {t("Continuer", "Continue")} <Icon name="forward" size={16} stroke={2} />
              </button>
            </div>
          </div>
        )}

        {n === 3 && (
          <div key="3" className="ob-step form">
            <h2>{t("Traduction sur cet appareil", "On-device translation")}</h2>
            <p className="ob-sub">
              {t(
                "Elle traduit chaque mot dans son contexte, sans jamais rien envoyer en ligne. Le modèle se télécharge pendant que vous commencez à lire.",
                "It translates every word in its context, without ever sending anything online. The model downloads while you start reading.",
              )}
            </p>
            <button className="btn soft ob-what" onClick={() => setWhat((w) => !w)} aria-expanded={what}>
              <Icon name="bulb" size={15} /> {t("Qu'est-ce qu'un modèle ?", "What is a model?")}
              <span className={`chev ${what ? "on" : ""}`}>
                <Icon name="chevron" size={14} />
              </span>
            </button>
                            {what && (
                <div
                  className="ob-explain"
                >
                  <p>
                    {t(
                      "C'est le « cerveau » de l'IA : un gros fichier qui a lu des milliards de phrases et appris à les comprendre. Plus il est grand, plus il saisit les nuances, mais plus il pèse et plus il demande de mémoire. Il travaille sur votre Mac, même sans Internet, et vous pourrez en changer à tout moment dans les Réglages.",
                      "It's the AI's “brain”: a big file that has read billions of sentences and learned to understand them. The bigger it is, the more nuance it catches, but the more space and memory it needs. It works on your Mac, even offline, and you can switch at any time in Settings.",
                    )}
                  </p>
                </div>
              )}
                          <div className="ob-grid profiles">
              {PROFILES.map((p) => (
                <button
                  key={p.id}
                  className={`ob-card ${profile === p.id ? "on" : ""}`}
                  aria-pressed={profile === p.id}
                  onClick={() => {
                    chose.current = true;
                    setProfile(p.id);
                  }}

                >
                  <strong className="pname">{p.name}</strong>
                  <span className="pdesc">{p.desc}</span>
                  <span className="psize">
                    {formatBytes(p.size)}
                    {isIOS && p.id === advised && <em className="padvised">{t("Conseillé pour ce Mac", "Advised for this Mac")}</em>}
                  </span>
                </button>
              ))}
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(4)}>
                {t("Plus tard", "Later")}
              </button>
              <button className="btn primary ob-cta" onClick={startDownload}>
                <Icon name="download" size={16} stroke={2} /> {t("Télécharger et continuer", "Download and continue")}
              </button>
            </div>
          </div>
        )}

        {n === 4 && restored && (
          <div key="4r" className="ob-step ready">
            {restoredUser && !restoredUser.empty && (
              <span
                className="ob-me-back"
              >
                <Avatar size={64} spec={restoredUser.avatar} name={restoredUser.name} photo={restoredUser.photo} empty={false} />
              </span>
            )}
            <h2>{restoredUser?.name ? t(`Bon retour, ${restoredUser.name}`, `Welcome back, ${restoredUser.name}`) : t("Bon retour", "Welcome back")}</h2>
            <p className="ob-sub">
              {t(
                `${formatNumber(restored.counts.known)} mots connus et ${count(restored.counts.lessons, "leçon", "leçons", "", "")} vous attendent, exactement là où vous les aviez laissés.`,
                `${formatNumber(restored.counts.known)} known words and ${count(restored.counts.lessons, "", "", "lesson", "lessons")} are waiting for you, exactly where you left them.`,
              )}
            </p>
            {finishError && <p className="ob-error" role="alert">{finishError}</p>}
            <button className="btn primary ob-cta" onClick={completeSetup} disabled={finishing}>
              {t("Retrouver ma bibliothèque", "Back to my library")} <Icon name="library" size={16} />
            </button>
          </div>
        )}

        {n === 4 && !restored && (
          <div key="4" className="ob-step ready">
            <h2>{firstName ? t(`Tout est prêt, ${firstName}`, `Everything is ready, ${firstName}`) : t("Tout est prêt", "Everything is ready")}</h2>
            <p className="ob-sub">
              {t(
                "Une courte histoire vous attend dans chaque langue choisie. Touchez les mots inconnus, écoutez la page, puis terminez-la : les mots compris rejoignent votre vocabulaire.",
                "A short story is waiting for you in each language you chose. Tap the unknown words, listen to the page, then finish it: the words you understood join your vocabulary.",
              )}
            </p>
            {offerBackup && (
              <label className="ob-backup">
                <Icon name="cloud" size={20} />
                <span>
                  <strong>
                    {cloudName
                      ? t(`Sauvegarder ma progression dans ${cloudName}`, `Back up my progress to ${cloudName}`)
                      : t("Sauvegarder ma progression dans le dossier choisi", "Back up my progress to the chosen folder")}
                  </strong>
                  <small>{t("Une copie à l'abri, retrouvée en un clic si ce Mac s'efface ou sur un nouveau Mac.", "A safe copy, back in one click if this Mac is wiped, or on a new Mac.")}</small>
                </span>
                <Switch on={saveCloud} onChange={setSaveCloud} label={t("Sauvegarder ma progression", "Back up my progress")} />
              </label>
            )}
            {finishError && <p className="ob-error" role="alert">{finishError}</p>}
            <button className="btn primary ob-cta" onClick={completeSetup} disabled={finishing || !langs.length}>
              {t("Ouvrir ma première lecture", "Open my first reading")} <Icon name="book" size={16} />
            </button>
            {!langs.length && (
              <button className="btn ghost" onClick={() => setN(2)}>
                {t("Choisir une langue d'abord", "Choose a language first")}
              </button>
            )}
          </div>
        )}

        {n === 5 && (
          <div key="5" className="ob-step form">
            <h2>{t("Restaurer une sauvegarde", "Restore a backup")}</h2>
            <p className="ob-sub">{t("Vos mots, vos expressions, vos leçons et vos réglages reviennent tels que vous les aviez laissés.", "Your words, phrases, lessons and settings come back just as you left them.")}</p>
            {needFolder ? (
              <div className="ob-folder-help">
                <Icon name="cloud" size={26} />
                <p>
                  {t(
                    "Sur votre\u00a0Mac, Milah sauvegarde votre progression dans un dossier « Milah » : dans iCloud Drive, ou dans le nuage choisi dans ses Réglages (Google Drive, Dropbox…). Touchez « Choisir le dossier », trouvez ce dossier Milah dans l'app Fichiers, puis touchez « Ouvrir » : Milah y retrouvera tout, et pourra y revenir ensuite.",
                    "On your\u00a0Mac, Milah backs up your progress to a “Milah” folder: in iCloud Drive, or in the cloud chosen in its Settings (Google Drive, Dropbox…). Tap “Choose the folder”, find that Milah folder in the Files app, then tap “Open”: Milah will find everything there, and can come back to it later.",
                  )}
                </p>
                <small>
                  {t(
                    "Google Drive ou Dropbox : leur app doit être installée sur cet appareil pour apparaître dans Fichiers. Pas de dossier Milah ? Sur le\u00a0Mac, ouvrez Milah › Réglages › Sauvegarde et activez la sauvegarde.",
                    "Google Drive or Dropbox: their app must be installed on this device to show up in Files. No Milah folder? On the\u00a0Mac, open Milah › Settings › Backup and turn on the backup.",
                  )}
                </small>
              </div>
            ) : restoring ? (
              <div className="ob-restoring">
                <Orb size={30} />
                <strong>{restoreStage(restoring.stage) ?? t("Restauration…", "Restoring…")}</strong>
                <div className="ob-progress">
                  <i style={{ width: `${restoring.stage === "media" ? 8 + restoring.value * 92 : restoring.stage === "apply" ? 100 : 8}%` }} />
                </div>
              </div>
            ) : found === null ? (
              <div className="ob-search">
                <Orb size={20} />{" "}
                {backup?.icloud === false
                  ? hereName
                    ? t(`Recherche dans ${hereName}…`, `Searching ${hereName}…`)
                    : t("Recherche dans le dossier choisi…", "Searching the chosen folder…")
                  : t("Recherche dans votre iCloud Drive…", "Searching your iCloud Drive…")}
              </div>
            ) : found.length ? (
              <div className="ob-grid backups">
                {found.map((b) => (
                  <button
                    key={b.key}
                    className={`ob-card backup ${picked === b.key ? "on" : ""}`}
                    onClick={() => setPicked(b.key)}
                    aria-pressed={picked === b.key}

                  >
                    <BackupWho b={b} />
                    <strong className="pname">{count(b.counts.known, "mot connu", "mots connus", "known word", "known words")}</strong>
                    <span className="pdesc">
                      {count(b.counts.lessons, "leçon", "leçons", "lesson", "lessons")}
                      {b.counts.langs.length ? t(` en ${b.counts.langs.map((l) => langLower(l)).join(", ")}`, ` in ${b.counts.langs.map((l) => langLower(l)).join(", ")}`) : ""}
                      <br />
                      {t(`Sauvegardée ${formatWhen(b.saved_at)}`, `Backed up ${formatWhen(b.saved_at)}`)}
                    </span>
                                            {picked === b.key && (
                        <span className="tick">
                          <Icon name="check" size={14} stroke={2.6} />
                        </span>
                      )}
                                        </button>
                ))}
              </div>
            ) : (
              <p className="ob-empty">
                {searchError ||
                  (backup?.icloud === false
                    ? hereName
                      ? t(`Aucune sauvegarde de Milah dans ${hereName}.`, `No Milah backup in ${hereName}.`)
                      : t("Aucune sauvegarde de Milah dans ce dossier.", "No Milah backup in this folder.")
                    : t("Aucune sauvegarde de Milah dans votre iCloud Drive.", "No Milah backup in your iCloud Drive."))}
              </p>
            )}
            {restoreError && !restoring && <p className="ob-error">{restoreError}</p>}
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(0)} disabled={!!restoring}>
                {t("Retour", "Back")}
              </button>
              {needFolder ? (
                <button className="btn primary ob-cta" onClick={chooseFolder}>
                  {t("Choisir le dossier", "Choose the folder")} <Icon name="forward" size={16} stroke={2} />
                </button>
              ) : found !== null && !found.length ? (
                <>
                  {!isIOS && otherPlaces.slice(0, 3).map((p) => (
                    <button key={p.path || p.kind} className="btn ghost" onClick={() => void searchIn(p)}>
                      {t(`Chercher dans ${p.name}`, `Look in ${p.name}`)}
                    </button>
                  ))}
                  <button className="btn ghost" onClick={chooseFolder}>
                    {isIOS ? t("Choisir un autre dossier…", "Choose another folder…") : t("Choisir un dossier…", "Choose a folder…")}
                  </button>
                  <button className="btn primary ob-cta" onClick={() => setN(1)}>
                    {t("Commencer sans sauvegarde", "Start without a backup")} <Icon name="forward" size={16} stroke={2} />
                  </button>
                </>
              ) : (
                <button className="btn primary ob-cta" onClick={doRestore} disabled={!picked || !!restoring || found === null}>
                  {t("Restaurer", "Restore")} <Icon name="forward" size={16} stroke={2} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="ob-dots" aria-hidden="true">
        {/* la restauration (étape 5) n'a pas de point : elle remplace les étapes 1 à 4 */}
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className={i === n ? "on" : ""} />
        ))}
      </div>

    </main>
  );
}

/** Choix de l'avatar à l'accueil : la photo, l'initiale ou une lumière, puis sa teinte. */
function ObAvatarPicker({ name }: { name: string }) {
  const avatar = useApp((s) => s.settings.user_avatar ?? "");
  const photo = useApp((s) => s.settings.user_photo ?? "");
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const me = userFrom(name, avatar, photo);
  // rien de choisi : aucune option n'est allumée
  const current: AvatarStyle | null = avatar ? me.avatar.style : null;
  // pas encore de graine : celle des aperçus, pour que la lumière choisie soit bien celle qu'on a vue
  const [fallback] = useState(newSeed);
  const seed = me.avatar.seed || fallback;
  const set = (style: AvatarStyle, hue = me.avatar.hue) => void setSetting("user_avatar", avatarString({ style, hue, seed }));

  const pickPhoto = async () => {
    try {
      const data = await choosePhoto();
      if (!data) return;
      await setSetting("user_photo", data);
      set("photo");
    } catch (e) {
      toast(errorText(e), "error");
    }
  };

  return (
    <div className="ob-me-picker">
      <div className="ob-me-styles" role="radiogroup" aria-label={t("Avatar", "Avatar")}>
        <button
          role="radio"
          aria-checked={current === "photo"}
          className={`ob-me-opt ${current === "photo" ? "on" : ""}`}
          onClick={() => (photo && current !== "photo" ? set("photo") : void pickPhoto())}
          title={photo ? t("Votre photo (toucher à nouveau pour en changer)", "Your photo (tap again to change it)") : t("Choisir une photo…", "Choose a photo…")}
        >
          <span className={`avatar ${photo ? "" : "ob-me-nophoto"}`} style={{ width: 42, height: 42 }}>
            {photo ? <img className="avatar-img" src={photo} alt="" draggable={false} /> : <Icon name="image" size={17} />}
          </span>
        </button>
        {avatarStyles().map((s) => (
          <button key={s.id} role="radio" aria-checked={current === s.id} className={`ob-me-opt ${current === s.id ? "on" : ""}`} onClick={() => set(s.id)} title={s.label}>
            <span className="avatar" style={{ width: 42, height: 42 }}>
              <AvatarArt spec={{ style: s.id, hue: me.avatar.hue, seed }} name={name} />
            </span>
          </button>
        ))}
      </div>
      <div className="ob-me-hues" role="radiogroup" aria-label={t("Teinte", "Hue")}>
        {HUES.map((h) => (
          <button
            key={h}
            role="radio"
            aria-checked={me.avatar.hue === h}
            aria-label={t(`Teinte ${h}°`, `Hue ${h}°`)}
            className={`me-hue ${me.avatar.hue === h ? "on" : ""}`}
            style={{ ["--h" as string]: h }}
            onClick={() => set(current && current !== "photo" ? current : "initial", h)}
          />
        ))}
      </div>
    </div>
  );
}

/** Une sauvegarde trouvée à l'accueil : l'avatar et le nom de son profil, sinon le Mac. */
function BackupWho({ b }: { b: BackupInfo }) {
  const who = userFrom(b.name, b.avatar, b.photo);
  return (
    <span className="ob-device">
      {who.empty ? <Icon name="laptop" size={15} /> : <Avatar size={22} spec={who.avatar} name={who.name} photo={who.photo} empty={false} />}
      {who.name ? t(`${who.name} · ${b.device_name}`, `${who.name} · ${b.device_name}`) : b.device_name}
    </span>
  );
}
