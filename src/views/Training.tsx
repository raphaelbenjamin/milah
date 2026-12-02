import { motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Segmented, Switch } from "../components/ui";
import { ToolButton, WindowBar } from "../presentation/WindowControls";
import { api, errorText, isTauri } from "../lib/api";
import { t } from "../lib/i18n";
import { naturalVoiceReady, pronounce, stopPronunciation } from "../lib/pronounce";
import { speak, ttsAvailable } from "../lib/tts";
import { useApp } from "../lib/store";
import { lessonClipId, lessonClips, needsTraining, readTrainingDeck, type Difficulty, type LessonClip, type TrainingCard, type TrainingTask } from "../lib/training";
import type { LangCode, Term } from "../lib/types";
import "../styles/training.css";
import { LightningCards } from "./training/LightningCards";

type DrillCard = Term & { clipId?: string };
type ClipTarget = { term: string; clip: LessonClip };

type RecallFilter = "all" | "unchecked" | "checked";

export function Training() {
  const lang = useApp((s) => s.lang)();
  const [lightning, setLightning] = useState(false);
  return lightning
    ? <LightningCards key={lang} lang={lang} onBack={() => setLightning(false)} />
    : <TrainingDeckView key={lang} lang={lang} onLightning={() => setLightning(true)} />;
}

function TrainingDeckView({ lang, onLightning }: { lang: LangCode; onLightning(): void }) {
  const key = `training_deck_${lang}`;
  const saved = useApp((s) => s.settings[key]);
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const deck = useMemo(() => readTrainingDeck(saved), [saved]);
  const [words, setWords] = useState<Term[]>();
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");
  const [filter, setFilter] = useState<RecallFilter>("all");
  const [resetting, setResetting] = useState(false);
  const delay = useApp((s) => s.settings.training_reveal_delay || "0");
  const revealPicker = (
    <label className="training-shuffle">
      {t("Révélation automatique", "Auto-reveal")}
      <select className="input" value={delay} onChange={(e) => {
        const value = e.currentTarget.value;
        if (drill) e.currentTarget.blur();
        void setSetting("training_reveal_delay", value).catch((error) => toast(errorText(error), "error"));
      }}>
        <option value="0">{t("Désactivée", "Off")}</option>
        {[1, 2, 3, 5].map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}
      </select>
    </label>
  );
  const audioMode = useApp((s) => s.settings.training_audio_mode || "both");
  const audioModePicker = (
    <label className="training-shuffle">
      {t("Contenu audio", "Audio content")}
      <select className="input" value={audioMode} onChange={(e) => {
        const value = e.currentTarget.value;
        e.currentTarget.blur();
        void setSetting("training_audio_mode", value).catch((error) => toast(errorText(error), "error"));
      }}>
        <option value="word">{t("Mot", "Word")}</option>
        <option value="sentence">{t("Phrase", "Sentence")}</option>
        <option value="both">{t("Les deux", "Both")}</option>
      </select>
    </label>
  );
  const autoplayAudio = useApp((s) => s.settings.training_audio_autoplay === "1");
  const installedVoice = useApp((s) => s.models.some((model) => model.kind === "tts" && model.installed));
  const [azureRegion, setAzureRegion] = useState("");
  const [azureKey, setAzureKey] = useState("");
  const [azureSaved, setAzureSaved] = useState<string | null>(null);
  const [azureSaving, setAzureSaving] = useState(false);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const azureEnabled = useApp((s) => s.settings.training_audio_provider === "azure");
  const configuredVoice = useApp((s) => s.settings[`training_azure_voice_${lang}`]);
  const defaultVoice = ({ he: "he-IL-HilaNeural", de: "de-DE-KatjaNeural", en: "en-US-JennyNeural",
    es: "es-ES-ElviraNeural", it: "it-IT-ElsaNeural", fr: "fr-FR-DeniseNeural",
    zh: "zh-CN-XiaoxiaoNeural", ja: "ja-JP-NanamiNeural" } as Partial<Record<LangCode, string>>)[lang] || "";
  const voice = (configuredVoice ?? defaultVoice).trim();
  const player = useRef<HTMLAudioElement | null>(null);
  const playback = useRef<AbortController | null>(null);
  const [audioError, setAudioError] = useState<string>();
  useEffect(() => {
    if (!isTauri) return;
    let here = true;
    void api().azureSpeechConfig().then((region) => {
      if (here) {
        setAzureSaved(region);
        setAzureRegion(region ?? "");
      }
    }).catch((error) => { if (here) toast(errorText(error), "error"); });
    return () => { here = false; };
  }, [toast]);
  const canPrepareAudio = azureEnabled ? !!(azureSaved && voice) : installedVoice && naturalVoiceReady(lang);
  const [audioProgress, setAudioProgress] = useState<{ done: number; total: number }>();
  const preparingAudio = useRef(false);
  const [shuffle, setShuffle] = useState(false);
  const [drill, setDrill] = useState<DrillCard[] | null>(null);
  const [position, setPosition] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [limit, setLimit] = useState(100);
  const [busy, setBusy] = useState<{ task: TrainingTask; done: number; total: number }>();
  const job = useRef<AbortController | null>(null);
  const grading = useRef(false);
  const translationJob = useRef<AbortController | null>(null);
  const [translating, setTranslating] = useState(false);
  useEffect(() => () => translationJob.current?.abort(), []);
  useEffect(() => {
    let stale = false;
    void api().termsList({ lang, filter: "learning", limit: -1, offset: 0 }).then(({ items }) => {
      if (!stale) setWords(items);
    }).catch((error) => { if (!stale) toast(errorText(error), "error"); });
    return () => { stale = true; job.current?.abort(); };
  }, [lang, toast]);

  const save = async (updates: [string, TrainingCard][]) => {
    const latest = readTrainingDeck(useApp.getState().settings[key]);
    for (const [term, patch] of updates) latest[term] = { ...latest[term], ...patch };
    await setSetting(key, JSON.stringify(latest));
  };

  const updateClips = async (updates: { term: string; clip: LessonClip; patch: Partial<Pick<LessonClip, "translation" | "recalled">> }[]) => {
    const latest = readTrainingDeck(useApp.getState().settings[key]);
    let changed = false;
    for (const { term, clip, patch } of updates) {
      const card = latest[term];
      const clips = [...lessonClips(card)];
      const index = clips.findIndex((item) => lessonClipId(item) === lessonClipId(clip) && item.text === clip.text);
      if (index < 0) continue;
      clips[index] = { ...clips[index], ...patch };
      latest[term] = { ...card, clip: undefined, clips };
      changed = true;
    }
    if (changed) await setSetting(key, JSON.stringify(latest));
  };

  const translateClips = async (targets: ClipTarget[]) => {
    if (translationJob.current || !targets.length) return;
    const run = new AbortController();
    translationJob.current = run;
    setTranslating(true);
    try {
      const texts = [...new Set(targets.map(({ clip }) => clip.text))];
      const grouped = new Map<string, ClipTarget[]>();
      for (const target of targets) {
        const group = grouped.get(target.clip.text) ?? [];
        group.push(target);
        grouped.set(target.clip.text, group);
      }
      let missing = 0;
      for (let start = 0; start < texts.length && !run.signal.aborted; start += 16) {
        const batch = texts.slice(start, start + 16);
        const answers = await api().learningPhraseGlosses(lang, batch);
        if (run.signal.aborted) break;
        await updateClips(batch.flatMap((text, index) => {
          const translation = answers[index];
          if (!translation) {
            missing++;
            return [];
          }
          return (grouped.get(text) ?? []).map((target) => ({ ...target, patch: { translation } }));
        }));
      }
      if (missing && !run.signal.aborted) toast(t("Certaines traductions manquent. Réessayez pour les obtenir.", "Some sentences are still missing translations. Try again to fill them in."));
    } catch (error) {
      if (!run.signal.aborted) toast(errorText(error), "error");
    } finally {
      translationJob.current = null;
      if (!run.signal.aborted) setTranslating(false);
    }
  };

  const generate = async (task: TrainingTask, targets: Term[]) => {
    if (job.current || resetting || !targets.length) return;
    const run = new AbortController();
    job.current = run;
    let done = 0;
    let omitted = 0;
    setBusy({ task, done, total: targets.length });
    try {
      for (let start = 0; start < targets.length && !run.signal.aborted; start += 24) {
        const batch = targets.slice(start, start + 24);
        const answers = await api().trainingGenerate(lang, task, batch.map(({ term, context }) => ({ term, context })));
        if (run.signal.aborted) break;
        const updates: [string, TrainingCard][] = answers.flatMap(({ index, value, literal, note, highlight }) => {
          if (!batch[index] || !value) return [];
          const patch: TrainingCard = { [task]: value };
          if (task === "example") Object.assign(patch, { literal, note, highlight });
          if (task === "definition") patch.concise = true;
          return [[batch[index].term, patch]];
        });
        await save(updates);
        omitted += batch.length - updates.length;
        done += updates.length;
        setBusy({ task, done, total: targets.length });
      }
      if (omitted && !run.signal.aborted) toast(t(`${omitted} mots restent à préparer. Relancez pour les compléter.`, `${omitted} words still need preparation. Run again to fill them in.`));
    } catch (error) {
      if (!run.signal.aborted) toast(errorText(error), "error");
    } finally {
      job.current = null;
      if (!run.signal.aborted) setBusy(undefined);
    }
  };

  const tiers = [
    { value: "beginner", label: t("Débutant · A1–A2", "Beginner · A1–A2") },
    { value: "intermediate", label: t("Intermédiaire · B1–B2", "Intermediate · B1–B2") },
    { value: "advanced", label: t("Avancé · C1+", "Advanced · C1+") },
    { value: "misc", label: t("Divers", "Misc") },
  ] as const;
  // Previously archived cards rejoin the list if their word is still Learning.
  const activeWords = useMemo(() => {
    const learning = words ?? [];
    const present = new Set(learning.map(({ term }) => term));
    const saved = Object.entries(deck).flatMap(([term, entry]): Term[] => {
      const first = lessonClips(entry)[0];
      return first && !present.has(term) ? [{
        term, translation: entry.definition ?? "", context: first.text, status: 1,
        lemma: "", note: "", updated_at: 0,
      }] : [];
    });
    return [...learning, ...saved];
  }, [deck, words]);
  const eligible = activeWords.filter(({ term }) => difficulty === "all" || deck[term]?.difficulty === difficulty);
  const matchesRecall = (recalled?: boolean) => filter === "all" || (filter === "checked" ? recalled === true : recalled !== true);
  const matchingCards = new Map<string, DrillCard[]>();
  for (const word of eligible) {
    const entry = deck[word.term];
    const clips = lessonClips(entry);
    const cards = clips.length
      ? clips.filter((clip) => matchesRecall(clip.recalled)).map((clip) => ({ ...word, clipId: lessonClipId(clip) }))
      : matchesRecall(entry?.recalled) ? [word] : [];
    if (cards.length) matchingCards.set(word.term, cards);
  }
  const matches = eligible.filter(({ term }) => matchingCards.has(term));
  const candidates = [...matchingCards.values()].flat();
  const practice = candidates.filter(({ term, translation, clipId }) => clipId || deck[term]?.definition?.trim() || translation.trim());
  const card = drill?.[position];
  const entry = card ? deck[card.term] : undefined;
  const currentClip = card?.clipId ? lessonClips(entry).find((clip) => lessonClipId(clip) === card.clipId) : undefined;
  const example = entry?.example?.trim();
  const audioTexts = (term: string, sentence?: string) =>
    [audioMode !== "sentence" ? term : "", audioMode !== "word" ? sentence?.trim() || "" : ""].filter(Boolean);

  const localVoice = useApp((s) => s.settings[`tts_voice_${lang}`] ?? s.settings.tts_voice ?? "0");
  const audioSource = azureEnabled ? `azure:${voice}` : `local:${localVoice}:${installedVoice}`;
  const [audioCache, setAudioCache] = useState<{ source: string; texts: Set<string> }>();
  const readyAudio = audioCache?.source === audioSource ? audioCache.texts : undefined;
  const clipList = useMemo(() => JSON.stringify([...new Set(activeWords.flatMap(({ term }) =>
    [term, deck[term]?.example?.trim()].filter(Boolean)))]), [activeWords, deck]);
  const markAudioReady = useCallback((texts: string[]) => {
    setAudioCache((previous) => ({
      source: audioSource,
      texts: new Set([...(previous?.source === audioSource ? previous.texts : []), ...texts]),
    }));
  }, [audioSource]);
  useEffect(() => {
    if (!isTauri) return;
    let active = true;
    void api().trainingAudioReady(lang, JSON.parse(clipList), azureEnabled ? voice : null)
      .then((texts) => { if (active) markAudioReady(texts); })
      .catch((error) => { if (active) toast(errorText(error), "error"); });
    return () => { active = false; };
  }, [lang, clipList, azureEnabled, voice, markAudioReady, toast]);

  const generateClip = (text: string) => azureEnabled
    ? api().azureSpeechClip(lang, text, voice, false)
    : api().ttsSay(lang, text, false);

  const stopAudio = () => {
    playback.current?.abort();
    player.current?.pause();
    stopPronunciation();
  };

  const playAudio = async (texts: string[], automatic = false, clip?: LessonClip) => {
    stopAudio();
    setAudioError(undefined);
    if (!texts.length && !clip) return;
    const run = new AbortController();
    playback.current = run;
    const system = !azureEnabled && !canPrepareAudio;
    if (system && !clip) {
      await pronounce(texts.join(". "), lang);
      return;
    }
    let played = false;
    for (const source of [...texts, ...(clip ? [clip] : [])]) {
      if (run.signal.aborted) break;
      try {
        if (typeof source === "string" && system) {
          if (ttsAvailable()) {
            await new Promise<void>((resolve) => {
              const stop = () => speech.stop();
              const speech = speak(source, { lang, rate: 0.9, onWord() {}, onEnd() {
                run.signal.removeEventListener("abort", stop);
                resolve();
              } });
              run.signal.addEventListener("abort", stop, { once: true });
            });
            played = true;
          }
          continue;
        }
        const path = typeof source === "string" ? await generateClip(source) : await api().lessonAudioSource(source.lessonId);
        if (run.signal.aborted) break;
        if (!path) throw new Error(t("Clip indisponible.", "Audio clip unavailable."));
        if (typeof source === "string") markAudioReady([source]);
        if (played) {
          await new Promise<void>((resolve) => {
            const finish = () => {
              window.clearTimeout(timer);
              run.signal.removeEventListener("abort", finish);
              resolve();
            };
            const timer = window.setTimeout(finish, 650);
            run.signal.addEventListener("abort", finish, { once: true });
          });
          if (run.signal.aborted) break;
        }
        const audio = player.current ??= new Audio();
        await new Promise<void>((resolve, reject) => {
          const limit = () => {
            if (typeof source !== "string" && audio.currentTime >= source.end) {
              audio.pause();
              done();
            }
          };
          const paused = () => {
            if (typeof source !== "string" && audio.currentTime >= source.end - 0.05) done();
          };
          const done = () => {
            audio.removeEventListener("ended", done);
            audio.removeEventListener("error", failed);
            audio.removeEventListener("timeupdate", limit);
            audio.removeEventListener("pause", paused);
            run.signal.removeEventListener("abort", done);
            resolve();
          };
          const failed = () => {
            reject(new Error(t("Lecture audio impossible.", "Couldn’t play audio.")));
            done();
          };
          run.signal.addEventListener("abort", done, { once: true });
          audio.addEventListener("ended", done, { once: true });
          audio.addEventListener("error", failed, { once: true });
          audio.addEventListener("timeupdate", limit);
          audio.addEventListener("pause", paused);
          audio.src = api().mediaUrl(path) + (typeof source === "string" ? "" : `#t=${source.start.toFixed(3)},${source.end.toFixed(3)}`);
          void audio.play().catch((error) => { reject(error); done(); });
        });
        played = true;
      } catch (error) {
        if (run.signal.aborted) break;
        if (automatic) setAudioError(errorText(error));
        else toast(errorText(error), "error");
      }
    }
  };
  useEffect(() => {
    setAudioError(undefined);
    const clip = audioMode !== "word" ? currentClip : undefined;
    if (card && autoplayAudio) void playAudio(audioTexts(card.term, clip ? undefined : example), true, clip);
    return () => { if (card) stopAudio(); };
  }, [card, lang, autoplayAudio, audioMode, example, currentClip?.lessonId, currentClip?.start, currentClip?.end, azureEnabled, voice, canPrepareAudio, localVoice]);

  const saveAzure = async () => {
    if (azureSaving) return;
    setAzureSaving(true);
    try {
      const region = await api().azureSpeechConfig(azureRegion, azureKey);
      setAzureSaved(region);
      setAzureKey("");
      await setSetting("training_audio_provider", "azure");
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      setAzureSaving(false);
    }
  };
  const prepareAudio = async (texts: string[]) => {
    if (preparingAudio.current || !canPrepareAudio || !texts.length) return;
    preparingAudio.current = true;
    setAudioProgress({ done: 0, total: texts.length });
    try {
      for (let i = 0; i < texts.length; i++) {
        await generateClip(texts[i]);
        markAudioReady([texts[i]]);
        setAudioProgress({ done: i + 1, total: texts.length });
      }
      toast(t("Audio prêt", "Audio ready"));
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      preparingAudio.current = false;
      setAudioProgress(undefined);
    }
  };
  const resetWord = async (term: string) => {
    if (job.current || grading.current) return;
    grading.current = true;
    setResetting(true);
    try {
      await api().termSet({ lang, term, status: 0 });
      setWords((previous) => previous?.filter((word) => word.term !== term));
      if (card?.term === term) {
        setRevealed(false);
        setDrill((previous) => previous?.filter((item, index) => index < position || item.term !== term) ?? null);
      }
      const latest = readTrainingDeck(useApp.getState().settings[key]);
      delete latest[term];
      const app = useApp.getState();
      app.bumpLibrary();
      void app.refreshKnown().catch((error) => toast(errorText(error), "error"));
      await setSetting(key, JSON.stringify(latest));
      toast(t(`« ${term} » est à nouveau nouveau.`, `“${term}” reset to New.`));
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      grading.current = false;
      setResetting(false);
    }
  };
  const grade = async (correct: boolean) => {
    if (!card || grading.current) return;
    grading.current = true;
    try {
      if (currentClip) await updateClips([{ term: card.term, clip: currentClip, patch: { recalled: correct } }]);
      else await save([[card.term, { recalled: correct }]]);
      setRevealed(false);
      setPosition((n) => n + 1);
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      grading.current = false;
    }
  };
  useLayoutEffect(() => {
    if (!card) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
          (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))) return;
      if (event.key.toLowerCase() === "q" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void resetWord(card.term);
      } else if (event.code === "Space" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !grading.current) {
          if (revealed) void grade(true);
          else setRevealed(true);
        }
      } else if (event.key === ",") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void grade(false);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        setRevealed(true);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void grade(event.key === "ArrowRight");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  useEffect(() => {
    const seconds = Number(delay);
    if (!card || revealed || ![1, 2, 3, 5].includes(seconds)) return;
    const timer = window.setTimeout(() => setRevealed(true), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [card, position, delay, revealed]);

  const start = () => {
    const cards = [...practice];
    if (shuffle) {
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
    }
    setRevealed(false);
    setPosition(0);
    setDrill(cards);
  };
  const unsorted = needsTraining(activeWords, deck, "difficulty");
  const labels = {
    difficulty: t("Classer les nouveaux mots", "Sort new words"),
    definition: t("Créer les définitions", "Generate definitions"),
    example: t("Créer les exemples", "Generate examples"),
  };

  return (
    <>
      <WindowBar title={t("Entraînement", "Training")}>
        {!drill && (
          <ToolButton onClick={onLightning}>
            <Icon name="cards" size={15} /> {t("Cartes éclair", "Lightning cards")}
          </ToolButton>
        )}
      </WindowBar>
      <div className="view training-view">
        <div className="view-inner">
          {!drill && (
            <header className="page-head">
              <h1>{t("Entraînement", "Training")}</h1>
            </header>
          )}
      {drill ? (
        <section className="training-drill" aria-label={t("Exercice", "Practice drill")}>
          <div className="training-toolbar">
            <button className="btn ghost" onClick={() => setDrill(null)}>{t("Retour aux mots", "Back to words")}</button>
            {revealPicker}
            <label className="training-shuffle">
              {t("Lecture automatique", "Autoplay audio")}
              <Switch label={t("Lecture automatique", "Autoplay audio")} on={autoplayAudio}
                onChange={(on) => void setSetting("training_audio_autoplay", on ? "1" : "0").catch((error) => toast(errorText(error), "error"))} />
            </label>
            {audioModePicker}
            <span className="muted">{Math.min(position + 1, drill.length)} / {drill.length}</span>
          </div>
          {card ? (
            <>
              <RecallCard key={JSON.stringify([position, card.term, card.clipId])} card={card} entry={entry} clip={currentClip} lang={lang} revealed={revealed} reveal={() => setRevealed(true)} />
              {audioError && <p className="muted" role="status">{audioError}</p>}
              <div className="training-toolbar">
                <button className="btn ghost" onClick={() => void playAudio([card.term])}>
                  <Icon name="speaker" size={16} /> {t("Écouter le mot", "Play word")}
                </button>
                {currentClip && <>
                  <button className="btn ghost" onClick={() => void playAudio([], false, currentClip)}>
                    <Icon name="speaker" size={16} /> {t("Écouter l’original", "Play original")}
                  </button>
                  <button className="btn ghost" onClick={() => {
                    const clip = currentClip;
                    stopAudio();
                    useApp.getState().openLesson(clip.lessonId, { jump: { position: clip.start, token: clip.token } });
                  }}>{t("Ouvrir la source", "Open source")}</button>
                  {canTranslate(currentClip) && <button className="btn soft" disabled={translating}
                    onClick={() => void translateClips([{ term: card.term, clip: currentClip }])}>
                    {translating ? t("Traduction…", "Translating…") : t("Traduire la phrase", "Translate sentence")}
                  </button>}
                </>}
                {example && !currentClip && <button className="btn ghost" onClick={() => void playAudio([example])}>
                  <Icon name="speaker" size={16} /> {t("Écouter l’exemple", "Play example")}
                </button>}
                <button className="btn soft" disabled={revealed} onClick={() => setRevealed(true)}>{t("Révéler · Espace / ↓", "Reveal · Space / ↓")}</button>
                <button className="btn ghost" disabled={!!busy || resetting} onClick={() => void resetWord(card.term)}
                  title={t("Supprime le mot du vocabulaire (Q)", "Remove from vocabulary (Q)")}>{t("Rétablir comme nouveau", "Reset to New")} · Q</button>
                <button className="btn soft" onClick={() => void grade(false)}>{t("Revoir · , / ←", "Again · , / ←")}</button>
                <button className="btn primary" onClick={() => void grade(true)}>{t("Connu · Espace / →", "Known · Space / →")}</button>
              </div>
            </>
          ) : <p role="status">{t("Entraînement terminé.", "Drill complete.")}</p>}
        </section>
      ) : (
        <>
          <div className="training-toolbar">
            <button className="btn soft" disabled={!!busy || resetting || !unsorted.length} onClick={() => void generate("difficulty", unsorted)}>
              {labels.difficulty} · {unsorted.length}
            </button>
            <button className="btn ghost" disabled={!!busy || resetting || !activeWords.some(({ term }) => !!deck[term]?.difficulty)}
              onClick={() => void generate("difficulty", activeWords.filter(({ term }) => !!deck[term]?.difficulty))}>
              {t("Revérifier les catégories", "Recheck categories")}
            </button>
            {isTauri && <button className="btn ghost" onClick={() => setShowAudioSettings((value) => !value)}
              aria-expanded={showAudioSettings}>{t("Réglages audio", "Audio settings")}</button>}
            {audioProgress && <span role="status">{t("Audio", "Audio")} · {audioProgress.done}/{audioProgress.total}</span>}
            {busy && <span className="muted" role="status">ChatGPT · {labels[busy.task]} · {busy.done}/{busy.total}</span>}
          </div>
          {showAudioSettings && (
            <div className="training-list"><section>
              <h2>{t("Audio des cartes", "Card audio")}</h2>
              {audioModePicker}
              <h2>Azure Speech</h2>
              <div className="training-toolbar">
                <Switch label="Azure Speech" on={azureEnabled}
                  onChange={(on) => void setSetting("training_audio_provider", on ? "azure" : "local").catch((error) => toast(errorText(error), "error"))} />
                <span>{t("Utiliser Azure", "Use Azure")}</span>
                <span className="muted">{azureSaved ? t("Clé enregistrée", "Key saved") : t("Non configuré", "Not configured")}</span>
              </div>
              <div className="training-toolbar">
                <label>{t("Région Azure", "Azure region")} <input className="input" placeholder="westeurope" value={azureRegion} onChange={(e) => setAzureRegion(e.target.value)} /></label>
                <label>{t("Clé Speech", "Speech key")} <input className="input" type="password" autoComplete="off" value={azureKey} onChange={(e) => setAzureKey(e.target.value)} /></label>
                <button className="btn primary" disabled={azureSaving || !azureRegion.trim() || !azureKey.trim()} onClick={() => void saveAzure()}>{t("Enregistrer", "Save")}</button>
              </div>
              <label>{t("Voix pour cette langue", "Voice for this language")} <input className="input" value={configuredVoice ?? defaultVoice}
                onChange={(e) => void setSetting(`training_azure_voice_${lang}`, e.target.value).catch((error) => toast(errorText(error), "error"))} /></label>
              <p className="muted">{t("Les clips manquants sont créés à la lecture et mis en cache. Azure utilise votre quota.", "Missing clips are generated on first play and saved. Azure generation uses your speech quota.")}</p>
            </section></div>
          )}
          <section className="training-setup" aria-label={t("Exercice", "Drill setup")}>
            <h2 className="training-setup-title">{t("Exercice", "Drill setup")}</h2>
            <Segmented id="training-difficulty" label={t("Difficulté", "Difficulty")} value={difficulty}
              onChange={(v) => { setDifficulty(v); setLimit(100); }}
              options={[{ value: "all", label: t("Toutes", "All levels") }, ...tiers]} />
            <div className="training-toolbar">
              <Segmented id="training-recall" label={t("Dernier résultat", "Last result")} value={filter}
                onChange={(v) => { setFilter(v); setLimit(100); }}
                options={[
                  { value: "all", label: t("Tous", "All words") },
                  { value: "unchecked", label: t("Non cochés", "Unchecked") },
                  { value: "checked", label: t("Cochés", "Checked") },
                ]} />
              <div className="training-shuffle">
                <span>{t("Mélanger", "Shuffle")}</span>
                <Switch label={t("Mélanger", "Shuffle")} on={shuffle} onChange={setShuffle} />
              </div>
              {revealPicker}
              <button className="btn primary" disabled={!practice.length} onClick={start}>{t("S’entraîner", "Start drill")} · {practice.length}</button>
            </div>
          </section>
          {candidates.length > practice.length && <p className="muted">{t("Ajoutez une définition pour inclure un mot dans l’exercice.", "Add a definition to include a word in the drill.")}</p>}
          <div className="training-list">
            {[...tiers, { value: "unsorted", label: t("Non classés", "Unsorted") }].map(({ value, label }) => {
              const levelWords = eligible.filter(({ term }) => (deck[term]?.difficulty ?? "unsorted") === value);
              if (!levelWords.length) return null;
              const selectedClips = [...new Set(levelWords.flatMap(({ term }) => audioTexts(term, lessonClips(deck[term]).length ? undefined : deck[term]?.example)))];
              const missingClips = selectedClips.filter((text) => !readyAudio?.has(text));
              const group = matches.filter(({ term }) => (deck[term]?.difficulty ?? "unsorted") === value);
              group.sort((a, b) => Number(allRecalled(deck[a.term])) - Number(allRecalled(deck[b.term])));
              const untranslated = levelWords.flatMap(({ term }) =>
                lessonClips(deck[term]).filter(canTranslate).map((clip) => ({ term, clip })));
              return <section key={value}>
                <div className="training-level-head">
                  <h2>{label} <small>{levelWords.length}</small></h2>
                  {(["definition", "example"] as const).map((task) => {
                    const targets = needsTraining(levelWords, deck, task);
                    return <button key={task} className="btn sm soft" disabled={!!busy || resetting || !targets.length}
                      onClick={() => void generate(task, targets)}>{labels[task]} · {targets.length}</button>;
                  })}
                  {untranslated.length > 0 && <button className="btn sm soft" disabled={translating || resetting}
                    onClick={() => void translateClips(untranslated)}>
                    {translating ? t("Traduction…", "Translating…") : t("Traduire les phrases", "Translate saved sentences")} · {untranslated.length}
                  </button>}
                  {canPrepareAudio && readyAudio && selectedClips.length > 0 && (missingClips.length
                    ? <button className="btn sm soft" disabled={!!audioProgress}
                        onClick={() => void prepareAudio(missingClips)}>{t("Préparer l’audio manquant", "Prepare missing audio")} · {missingClips.length}</button>
                    : <small className="muted">{t("Audio prêt", "Audio ready")}</small>)}
                </div>
                {group.slice(0, limit).map(({ term, translation }) => {
                  const entry = deck[term];
                  const clips = lessonClips(entry);
                  const recalled = allRecalled(entry);
                  const toggle = () => {
                    const patch = { recalled: !recalled };
                    const change = clips.length ? updateClips(clips.map((clip) => ({ term, clip, patch }))) : save([[term, patch]]);
                    void change.catch((error) => toast(errorText(error), "error"));
                  };
                  return <motion.div layout="position" key={term} className="training-row">
                    <button type="button" className="training-check" aria-label={term} aria-pressed={recalled} onClick={toggle}>
                      {recalled && <Icon name="check" size={12} stroke={2.5} />}
                    </button>
                    <div><strong lang={lang} dir="auto">{term}</strong>
                      {(entry?.definition || translation) && <span>{entry?.definition || translation}</span>}
                      {(clips[0]?.text || entry?.example) && <small lang={lang} dir="auto">{clips[0]?.text || entry?.example}</small>}
                      {clips.length > 1 && <details>
                        <summary className="muted">{clips.length} {t("exemples audio", "audio examples")}</summary>
                        {clips.slice(1).map((clip) => <small key={lessonClipId(clip)} lang={lang} dir="auto">{clip.text}</small>)}
                      </details>}
                    </div>
                    {(readyAudio || clips.length > 0) && <div className="training-audio-status">
                      <AudioReady label={t("Mot", "Word")} ready={!!readyAudio?.has(term)} />
                      <AudioReady label={t("Phrase", "Sentence")} ready={clips.length > 0 || (!!entry?.example && !!readyAudio?.has(entry.example.trim()))} />
                    </div>}
                    <button className="btn sm ghost training-reset" disabled={!!busy || resetting} onClick={() => void resetWord(term)}
                      title={t("Supprime le mot du vocabulaire", "Remove from vocabulary")}>{t("Rétablir comme nouveau", "Reset to New")}</button>
                  </motion.div>;
                })}
                {group.length > limit && <button className="btn ghost" onClick={() => setLimit((n) => n + 100)}>{t("Voir plus", "Show more")}</button>}
              </section>;
            })}
            {words && !matches.length && <p className="muted">{t("Aucun mot dans cette sélection.", "No words match this selection.")}</p>}
          </div>
        </>
      )}
        </div>
      </div>
    </>
  );
}

function AudioReady({ label, ready }: { label: string; ready: boolean }) {
  const status = ready ? t("Audio prêt", "Audio ready") : t("Audio manquant", "Audio missing");
  return <span className="training-audio-indicator" title={status} aria-label={`${label} · ${status}`} role="img">
    <span className="training-audio-box" aria-hidden="true">{ready && <Icon name="check" size={10} stroke={2.5} />}</span>
    {label}
  </span>;
}

function allRecalled(entry?: TrainingCard) {
  const clips = lessonClips(entry);
  return clips.length ? clips.every((clip) => clip.recalled === true) : entry?.recalled === true;
}

function canTranslate(clip: LessonClip) {
  return !clip.translation && !!clip.text.trim() && Array.from(clip.text).length <= 350;
}

function RecallCard({ card, entry, clip, lang, revealed, reveal }: {
  card: Term;
  entry?: TrainingCard;
  clip?: LessonClip;
  lang: LangCode;
  revealed: boolean;
  reveal(): void;
}) {
  const [hovered, setHovered] = useState(false);
  const showAnswer = revealed || hovered;

  return (
    <button type="button" className="training-flashcard"
      aria-expanded={showAnswer} onClick={reveal}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
      onPointerLeave={() => setHovered(false)}>
      <strong lang={lang} dir="auto">{card.term}</strong>
      {clip || entry?.example ? <span className="training-example" lang={lang} dir="auto">
        {clip ? highlightExample(clip.text, clip.highlight) : highlightExample(entry?.example ?? "", entry?.highlight || card.term)}
      </span> : null}
      <span className="training-answer" lang="en" aria-hidden={!showAnswer}>
        <b>{entry?.definition?.trim() || card.translation.trim()}</b>
        {(clip ? clip.translation : entry?.literal) && <span>{clip ? clip.translation : entry?.literal}</span>}
        {!clip && entry?.note && <small>{entry.note}</small>}
      </span>
    </button>
  );
}

function highlightExample(example: string, target: string) {
  const index = example.indexOf(target);
  const start = index >= 0 ? index : example.toLowerCase().indexOf(target.toLowerCase());
  if (start < 0) return example;
  return <>{example.slice(0, start)}<mark>{example.slice(start, start + target.length)}</mark>{example.slice(start + target.length)}</>;
}
