import appIcon from "../../src-tauri/icons/128x128@2x.png";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { useCompact } from "../components/MobileNav";
import { Orb, Switch } from "../components/ui";
import { api, errorText } from "../lib/api";
import { formatWhen, isCloud, pickBackupFolder, placeDir, reloadProgress, restoreStage, useBackup } from "../lib/backup";
import { count, t } from "../lib/i18n";
import { LANGS, STARTERS, featuredLangs, flagOf, langInfo, langLower, starterCollection, type LangInfo } from "../lib/langs";
import { useChatGpt } from "../lib/online";
import { inFolder, isIOS } from "../lib/platform";
import { PROFILES, useRecommendedProfile } from "../lib/profiles";
import { formatBytes, formatNumber, useApp } from "../lib/store";
import type { BackupInfo, BackupRestored, LangCode } from "../lib/types";
import { NAME_MAX, userFrom } from "../lib/user";
import { useDraft } from "./ProfileSection";

const CHATGPT_FEATURE_SETTINGS: [string, string][] = [
  ["online_provider", "chatgpt"],
  ["online_translation_engine", "provider"],
  ["online_chat_engine", "provider"],
  ["translation_preload_engine", "chatgpt"],
  ["online_explain_engine", "chatgpt"],
  ["online_deep_explain_engine", "chatgpt"],
];

const LOCAL_FEATURE_SETTINGS: [string, string][] = [
  ["online_translation_engine", "local"],
  ["online_chat_engine", "local"],
  ["translation_preload_engine", "local"],
  ["online_explain_engine", "local"],
  ["online_deep_explain_engine", "local"],
];

export function Onboarding() {
  const setSetting = useApp((s) => s.setSetting);
  const download = useApp((s) => s.download);
  const models = useApp((s) => s.models);
  const downloads = useApp((s) => s.downloads);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const openLesson = useApp((s) => s.openLesson);
  const replay = useApp((s) => s.replay);
  const setReplay = useApp((s) => s.setReplay);
  const compact = useCompact();

  // Steps: 0 Welcome, 1 Languages, 2 AI setup, 3 Ready, 4 Restore backup
  const [n, setN] = useState(0);
  const [langs, setLangs] = useState<LangCode[]>(() => (replay ? useApp.getState().langs() : []));
  const [profile, setProfile] = useState("balanced");
  const advised = useRecommendedProfile();
  const chose = useRef(false);
  useEffect(() => {
    if (!chose.current) setProfile(advised);
  }, [advised]);

  const { status: chatgptStatus, set: setChatGptStatus } = useChatGpt();
  const [chatgptBusy, setChatgptBusy] = useState(false);
  const [chatgptError, setChatgptError] = useState("");
  const [localChosen, setLocalChosen] = useState(false);

  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);

  const backup = useBackup((s) => s.status);
  const restoring = useBackup((s) => s.restoring);
  const restoreError = useBackup((s) => s.restoreError);
  const [found, setFound] = useState<BackupInfo[] | null>(null);
  const [needFolder, setNeedFolder] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [restored, setRestored] = useState<BackupRestored | null>(null);
  const [restoredUser, setRestoredUser] = useState<ReturnType<typeof userFrom> | null>(null);

  const [meName, setMeName, saveMeName] = useDraft("user_name", NAME_MAX);
  const meAvatar = useApp((s) => s.settings.user_avatar ?? "");
  const mePhoto = useApp((s) => s.settings.user_photo ?? "");
  const me = userFrom(meName, meAvatar, mePhoto);
  const [saveCloud, setSaveCloud] = useState(true);
  const [runTour, setRunTour] = useState(true);
  const places = useBackup((s) => s.places);
  const fallback = backup && !backup.dir ? places?.find((p) => p.kind !== "icloud") : undefined;
  const offerBackup = !!backup && (!!backup.dir || !!fallback) && !backup.decided;
  const cloudName = backup?.dir ? (backup.icloud ? "iCloud Drive" : isCloud(backup.place) ? backup.place.name : "") : (fallback?.name ?? "");
  const hereName = backup?.dir ? cloudName : "";

  const chatgptConnected = !!chatgptStatus?.signed_in && chatgptStatus.plan && !chatgptStatus.expired;
  const selectedProfile = PROFILES.find((x) => x.id === profile) ?? PROFILES[1];
  const selectedLocalModel = models.find((m) => m.id === selectedProfile.llm);
  const anyLocalInstalled = models.some((m) => m.kind === "llm" && m.installed);
  const activeLocalDownload = Object.entries(downloads).find(([id, d]) => !d.error && models.some((m) => m.id === id && m.kind === "llm"))?.[1];
  const aiConfigured = chatgptConnected || localChosen || anyLocalInstalled || !!activeLocalDownload;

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

  const connectChatGpt = async () => {
    setChatgptBusy(true);
    setChatgptError("");
    try {
      const s = await api().chatgptSignIn();
      setChatGptStatus(s);
      if (!s.plan) {
        setChatgptError("Signed in, but this account didn't grant plan access. A ChatGPT Plus or Pro subscription is required—accept “Use your plan” in the ChatGPT window.");
        return;
      }
      for (const [k, v] of CHATGPT_FEATURE_SETTINGS) {
        await setSetting(k, v);
      }
      await setSetting("online_chatgpt_welcomed", "1");
      setLocalChosen(false);
    } catch (e) {
      const m = errorText(e);
      if (m !== "annulé") setChatgptError(m);
    } finally {
      setChatgptBusy(false);
    }
  };

  const startLocalDownload = () => {
    const p = selectedProfile;
    void setSetting("llm_model", p.llm);
    void setSetting("asr_model", p.asr);
    if (!chatgptConnected) {
      for (const [k, v] of LOCAL_FEATURE_SETTINGS) void setSetting(k, v);
    }
    if (!models.find((m) => m.id === p.llm)?.installed) void download(p.llm);
    setLocalChosen(true);
  };

  // ---------- Restore backup ----------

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
    setN(4);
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
    setN(chatgptConnected || models.some((m) => m.kind === "llm" && m.installed) ? 3 : 2);
  };

  const finishRestored = async () => {
    await reloadProgress();
    setReplay(false);
  };

  const finish = async () => {
    saveMeName();
    await setSetting("langs", langs.join(","));
    await setSetting("lang", langs[0]);
    let first = 0;
    for (const l of langs) {
      const s = STARTERS[l];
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
    const version = useApp.getState().info?.version.match(/\d+\.\d+\.\d+/)?.[0];
    if (version) await setSetting("seen_version", version);
    await setSetting("onboarded", "1");
    setReplay(false);
    openLesson(first);
    if (runTour) void useApp.getState().startTour();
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
        {replay && (
          <button type="button" className="btn ghost sm no-drag" onClick={() => setReplay(false)}>
            Close
          </button>
        )}
      </header>

      <div className="ob-stage" ref={stageRef}>
        {n === 0 && (
          <div className="ob-step welcome">
            <img className="ob-icon" src={appIcon} width={92} height={92} alt="" />
            <h1 className="ob-word">Milah</h1>
            <p className="ob-sub">Read, listen, and learn any language—at your own pace.</p>
            <div className="ob-pillars">
              <div className="ob-pillar">
                <span className="ob-pillar-icon" aria-hidden="true"><Icon name="book" size={16} /></span>
                <div>
                  <strong>Live vocabulary tracking</strong>
                  <span>New words appear in blue, learning words in amber, and known words fade into clean prose.</span>
                </div>
              </div>
              <div className="ob-pillar">
                <span className="ob-pillar-icon" aria-hidden="true"><Icon name="sparkle" size={16} /></span>
                <div>
                  <strong>Meaning in context</strong>
                  <span>Click any word for its exact meaning in the sentence, Tutor usage notes, and Reader Chat.</span>
                </div>
              </div>
              <div className="ob-pillar">
                <span className="ob-pillar-icon" aria-hidden="true"><Icon name="wave" size={16} /></span>
                <div>
                  <strong>Read &amp; listen on Mac or iPhone</strong>
                  <span>Import books, articles, podcasts, or YouTube videos with synced audio, and pair your iPhone in Settings for offline reading.</span>
                </div>
              </div>
            </div>
            <div className="ob-welcome-actions">
              <button className="btn primary ob-cta" onClick={() => setN(1)}>
                Get started <Icon name="forward" size={16} />
              </button>
              {!replay && (
                <button className="btn ghost" onClick={openRestore}>
                  Restore a backup…
                </button>
              )}
            </div>
          </div>
        )}

        {n === 1 && (
          <div key="1" className="ob-step form">
            <h2>Which languages do you want to learn?</h2>
            <p className="ob-sub">
              Each language gets its own library, offline dictionary, and vocabulary. You can add or change languages anytime.
            </p>
            <div className="ob-langs-scroll">
              <div className="ob-group">Most studied</div>
              {compact ? (
                <div className="ob-grid flags">{featured.map(flagTile)}</div>
              ) : (
                <div className="ob-grid langs">{featured.map(langCard)}</div>
              )}
              <div className="ob-group">More languages</div>
              {compact ? (
                <div className="ob-grid flags">{others.map(flagTile)}</div>
              ) : (
                <div className="ob-grid langs">{others.map(langCard)}</div>
              )}
            </div>
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(0)}>
                Back
              </button>
              <button className="btn primary ob-cta" disabled={!langs.length} onClick={() => setN(2)}>
                Continue <Icon name="forward" size={16} stroke={2} />
              </button>
            </div>
          </div>
        )}

        {n === 2 && (
          <div key="2" className="ob-step form ob-ai-step">
            <h2>Choose how Milah translates &amp; explains</h2>
            <p className="ob-sub">
              Offline dictionaries work immediately. For contextual translations, Word Tutor insights, and Reader Chat, connect ChatGPT or download a local model.
            </p>

            <div className="ob-ai-grid">
              <section className={`ob-ai-card ${chatgptConnected ? "on" : ""}`}>
                <div className="ob-ai-card-head">
                  <div className="ob-ai-title">
                    <Icon name="sparkle" size={16} />
                    <strong>ChatGPT Plus or Pro</strong>
                  </div>
                  <span className="ob-pill recommended">Recommended</span>
                </div>
                <p className="ob-ai-copy">
                  Best accuracy for contextual word meanings, grammar insights, and fast chapter preloading. Uses your existing ChatGPT subscription—no API key needed.
                </p>
                <div className="ob-ai-action">
                  {chatgptConnected ? (
                    <span className="ob-ai-status ok">
                      <Icon name="check" size={14} stroke={2.4} />
                      Connected{chatgptStatus?.email ? ` · ${chatgptStatus.email}` : ""}
                    </span>
                  ) : chatgptBusy ? (
                    <div className="ob-ai-busy">
                      <Orb size={15} />
                      <span>Finish signing in in your browser…</span>
                      <button type="button" className="btn ghost sm" onClick={() => void api().modelCancel("chatgpt")}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn primary" onClick={() => void connectChatGpt()}>
                      Continue with ChatGPT
                    </button>
                  )}
                  {chatgptError && <p className="ob-error ob-ai-error" role="alert">{chatgptError}</p>}
                </div>
              </section>

              <section className={`ob-ai-card ${localChosen || (!chatgptConnected && (anyLocalInstalled || !!activeLocalDownload)) ? "on" : ""}`}>
                <div className="ob-ai-card-head">
                  <div className="ob-ai-title">
                    <Icon name="cpu" size={16} />
                    <strong>Local on-device model</strong>
                  </div>
                  <span className="ob-pill">Free · Offline</span>
                </div>
                <p className="ob-ai-copy">
                  Runs privately on your Mac with no subscription or internet required. Downloads in the background while you read.
                </p>
                <div className="ob-profile-pills" role="radiogroup" aria-label="Local model size">
                  {PROFILES.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      role="radio"
                      aria-checked={profile === p.id}
                      className={`ob-profile-pill ${profile === p.id ? "on" : ""}`}
                      onClick={() => {
                        chose.current = true;
                        setProfile(p.id);
                      }}
                    >
                      <strong>{p.name}</strong>
                      <span className="num">
                        {formatBytes(p.size)}
                        {isIOS && p.id === advised ? " · Advised" : ""}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="ob-ai-action">
                  {selectedLocalModel?.installed ? (
                    <span className="ob-ai-status ok">
                      <Icon name="check" size={14} stroke={2.4} />
                      {selectedLocalModel.name} installed
                    </span>
                  ) : activeLocalDownload ? (
                    <span className="ob-ai-status">
                      <Orb size={14} />
                      Downloading ({formatBytes(activeLocalDownload.received)} / {formatBytes(activeLocalDownload.total)})
                    </span>
                  ) : (
                    <button type="button" className="btn soft" onClick={startLocalDownload}>
                      <Icon name="download" size={14} /> Download {selectedProfile.name} ({formatBytes(selectedProfile.size)})
                    </button>
                  )}
                </div>
              </section>
            </div>

            <details className="ob-details">
              <summary>How AI models &amp; other providers work</summary>
              <ul>
                <li><strong>Offline dictionaries</strong> work out of the box with no AI needed for base definitions.</li>
                <li><strong>ChatGPT Plus vs. local models:</strong> You can mix and match per feature (translations, preloading, Tutor, Chat) anytime in <strong>Settings → AI &amp; models</strong>.</li>
                <li><strong>Other providers:</strong> DeepSeek, Gemini, Claude, OpenAI API, OpenRouter, Ollama, and LM Studio are also supported in Settings.</li>
              </ul>
            </details>

            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(restored ? 4 : 1)}>
                Back
              </button>
              {!aiConfigured ? (
                <button className="btn ghost" onClick={() => setN(3)}>
                  Skip for now
                </button>
              ) : null}
              <button className={`btn ${aiConfigured ? "primary" : "soft"} ob-cta`} onClick={() => setN(3)}>
                Continue <Icon name="forward" size={16} stroke={2} />
              </button>
            </div>
          </div>
        )}

        {n === 3 && restored && (
          <div key="3r" className="ob-step ready">
            {restoredUser && !restoredUser.empty && (
              <span className="ob-me-back">
                <Avatar size={64} spec={restoredUser.avatar} name={restoredUser.name} photo={restoredUser.photo} empty={false} />
              </span>
            )}
            <h2>{restoredUser?.name ? `Welcome back, ${restoredUser.name}` : "Welcome back"}</h2>
            <p className="ob-sub">
              {`${formatNumber(restored.counts.known)} known words and ${count(restored.counts.lessons, "", "", "lesson", "lessons")} are waiting for you, right where you left them.`}
            </p>
            {finishError && <p className="ob-error" role="alert">{finishError}</p>}
            <button className="btn primary ob-cta" onClick={completeSetup} disabled={finishing}>
              Back to my library <Icon name="library" size={16} />
            </button>
          </div>
        )}

        {n === 3 && !restored && (
          <div key="3" className="ob-step ready">
            <h2>{meName.trim() ? `You’re all set, ${meName.trim()}` : "You’re all set"}</h2>
            <p className="ob-sub">
              A short starter story is ready in each language you chose. Click unknown words as you read, listen along, then finish the page to grow your vocabulary.
            </p>

            <div className="ob-ready-card">
              <div className="ob-ready-row">
                <Avatar size={42} spec={me.avatar} name={meName} photo={me.photo} empty={!meName.trim() && me.empty} />
                <div className="ob-ready-field">
                  <label htmlFor="ob-name">Your name (optional)</label>
                  <input
                    id="ob-name"
                    className="input"
                    value={meName}
                    placeholder="First name or nickname"
                    onChange={(e) => setMeName(e.target.value)}
                    onBlur={saveMeName}
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
              </div>
              <label className="ob-ready-row ob-ready-backup">
                <span className="ob-pillar-icon" aria-hidden="true"><Icon name="book" size={16} /></span>
                <span className="ob-ready-field">
                  <strong>1-minute interactive walkthrough</strong>
                  <small>Highlights word colors, contextual lookup, audio, Library, and Settings inside your first story.</small>
                </span>
                <Switch on={runTour} onChange={setRunTour} label="Start with interactive walkthrough" />
              </label>
              {offerBackup && (
                <label className="ob-ready-row ob-ready-backup">
                  <span className="ob-pillar-icon" aria-hidden="true"><Icon name="cloud" size={16} /></span>
                  <span className="ob-ready-field">
                    <strong>
                      {cloudName
                        ? `Back up progress to ${cloudName}`
                        : "Back up progress to the chosen folder"}
                    </strong>
                    <small>Keeps your vocabulary, lessons, and settings safe across Macs.</small>
                  </span>
                  <Switch on={saveCloud} onChange={setSaveCloud} label="Back up my progress" />
                </label>
              )}
            </div>

            {finishError && <p className="ob-error" role="alert">{finishError}</p>}
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(2)} disabled={finishing}>
                Back
              </button>
              <button className="btn primary ob-cta" onClick={completeSetup} disabled={finishing || !langs.length}>
                Open my first reading <Icon name="book" size={16} />
              </button>
            </div>
            {!langs.length && (
              <button className="btn ghost" onClick={() => setN(1)}>
                Choose a language first
              </button>
            )}
          </div>
        )}

        {n === 4 && (
          <div key="4" className="ob-step form">
            <h2>Restore a backup</h2>
            <p className="ob-sub">Your words, phrases, lessons, and settings come back just as you left them.</p>
            {needFolder ? (
              <div className="ob-folder-help">
                <Icon name="cloud" size={24} />
                <p>
                  {t(
                    "",
                    "On your Mac, Milah backs up your progress to a “Milah” folder in iCloud Drive or your chosen cloud folder. Tap “Choose the folder”, select that Milah folder, then tap “Open”.",
                  )}
                </p>
              </div>
            ) : restoring ? (
              <div className="ob-restoring">
                <Orb size={28} />
                <strong>{restoreStage(restoring.stage) ?? "Restoring…"}</strong>
                <div className="ob-progress">
                  <i style={{ width: `${restoring.stage === "media" ? 8 + restoring.value * 92 : restoring.stage === "apply" ? 100 : 8}%` }} />
                </div>
              </div>
            ) : found === null ? (
              <div className="ob-search">
                <Orb size={18} />{" "}
                {backup?.icloud === false
                  ? hereName
                    ? `Searching ${hereName}…`
                    : "Searching the chosen folder…"
                  : "Searching your iCloud Drive…"}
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
                    <strong className="pname">{count(b.counts.known, "", "", "known word", "known words")}</strong>
                    <span className="pdesc">
                      {count(b.counts.lessons, "", "", "lesson", "lessons")}
                      {b.counts.langs.length ? ` in ${b.counts.langs.map((l) => langLower(l)).join(", ")}` : ""}
                      <br />
                      {`Backed up ${formatWhen(b.saved_at)}`}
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
                      ? `No Milah backup found in ${hereName}.`
                      : "No Milah backup found in this folder."
                    : "No Milah backup found in your iCloud Drive.")}
              </p>
            )}
            {restoreError && !restoring && <p className="ob-error">{restoreError}</p>}
            <div className="ob-actions">
              <button className="btn ghost" onClick={() => setN(0)} disabled={!!restoring}>
                Back
              </button>
              {needFolder ? (
                <button className="btn primary ob-cta" onClick={chooseFolder}>
                  Choose the folder <Icon name="forward" size={16} stroke={2} />
                </button>
              ) : found !== null && !found.length ? (
                <>
                  {!isIOS && otherPlaces.slice(0, 3).map((p) => (
                    <button key={p.path || p.kind} className="btn ghost" onClick={() => void searchIn(p)}>
                      {`Look in ${p.name}`}
                    </button>
                  ))}
                  <button className="btn ghost" onClick={chooseFolder}>
                    {isIOS ? "Choose another folder…" : "Choose a folder…"}
                  </button>
                  <button className="btn primary ob-cta" onClick={() => setN(1)}>
                    Start without a backup <Icon name="forward" size={16} stroke={2} />
                  </button>
                </>
              ) : (
                <button className="btn primary ob-cta" onClick={doRestore} disabled={!picked || !!restoring || found === null}>
                  Restore <Icon name="forward" size={16} stroke={2} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {n < 4 && (
        <div className="ob-dots" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={i === n ? "on" : ""} />
          ))}
        </div>
      )}
    </main>
  );
}

function BackupWho({ b }: { b: BackupInfo }) {
  const who = userFrom(b.name, b.avatar, b.photo);
  return (
    <span className="ob-device">
      {who.empty ? <Icon name="laptop" size={15} /> : <Avatar size={22} spec={who.avatar} name={who.name} photo={who.photo} empty={false} />}
      {who.name ? `${who.name} · ${b.device_name}` : b.device_name}
    </span>
  );
}
