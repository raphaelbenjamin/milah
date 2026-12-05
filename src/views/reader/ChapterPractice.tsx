import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Sheet } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { naturalVoiceReady, pronounce, stopPronunciation } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { trainingAzureVoice } from "../../lib/training";
import { ttsAvailable } from "../../lib/tts";
import type { ChapterPracticeCard, LessonSummary } from "../../lib/types";
import "../../styles/chapter-practice.css";

export function ChapterPractice({ lesson, open, onClose, generate, markKnown, isKnown }: {
  lesson: Pick<LessonSummary, "title" | "lang">;
  open: boolean;
  onClose(): void;
  generate(previous: string[]): Promise<ChapterPracticeCard[]>;
  markKnown(term: string): Promise<void>;
  isKnown(term: string): boolean;
}) {
  const [cards, setCards] = useState<ChapterPracticeCard[]>([]);
  const [position, setPosition] = useState(0);
  const [revealed, setRevealed] = useState(new Set<number>());
  const [phase, setPhase] = useState<"idle" | "generating" | "ready" | "empty" | "error">("idle");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioNotice, setAudioNotice] = useState("");
  const history = useRef<string[]>([]);
  const generating = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioTurn = useRef(0);
  const scope = useRef<HTMLDivElement>(null);
  const card = phase === "ready" ? cards[position] : undefined;
  const done = phase === "ready" && position === cards.length;
  const answer = revealed.has(position);
  const lang = lesson.lang;

  const stopAudio = useCallback(() => {
    audioTurn.current += 1;
    audio.current?.pause();
    stopPronunciation();
  }, []);

  useEffect(() => {
    if (open) return stopAudio;
  }, [open, stopAudio]);

  const newSet = async () => {
    if (generating.current) return;
    generating.current = true;
    setPhase("generating");
    setError("");
    try {
      const next = await generate(history.current);
      history.current = [...next.map((item) => item.sentence), ...history.current].slice(0, 100);
      setCards(next);
      setPosition(0);
      setRevealed(new Set());
      setPhase(next.length ? "ready" : "empty");
    } catch (reason) {
      setError(errorText(reason));
      setPhase("error");
    } finally {
      generating.current = false;
    }
  };

  const step = useCallback((direction: number) => {
    if (saving || phase !== "ready") return;
    const next = position + direction;
    if (next < 0 || next > cards.length) return;
    stopAudio();
    setLoadingAudio(false);
    setAudioNotice("");
    setError("");
    setPosition(next);
  }, [cards.length, phase, position, saving, stopAudio]);

  const reveal = () => setRevealed((previous) => new Set(previous).add(position));

  const play = async () => {
    if (!card || loadingAudio) return;
    stopAudio();
    const turn = audioTurn.current;
    setAudioNotice("");
    const settings = useApp.getState().settings;
    const voice = trainingAzureVoice(lang, settings[`training_azure_voice_${lang}`]);
    if (settings.training_audio_provider === "azure" && voice) {
      setLoadingAudio(true);
      try {
        const path = await api().azureSpeechClip(lang, card.sentence, voice, false);
        if (turn !== audioTurn.current) return;
        if (path) {
          const player = audio.current ??= new Audio();
          player.src = api().mediaUrl(path);
          await player.play();
          if (turn === audioTurn.current) setLoadingAudio(false);
          return;
        }
      } catch {
        if (turn !== audioTurn.current) return;
      }
      setLoadingAudio(false);
      if (naturalVoiceReady(lang) || ttsAvailable()) {
        setAudioNotice(t("Azure est indisponible. Lecture avec la voix de l’appareil.", "Azure is unavailable. Playing with the device voice."));
      }
    }
    if (!naturalVoiceReady(lang) && !ttsAvailable()) {
      setAudioNotice(t("Aucune voix disponible. Configurez Azure Speech dans Entraînement.", "No voice is available. Set up Azure Speech in Training."));
      return;
    }
    await pronounce(card.sentence, lang);
  };

  const learn = async () => {
    if (!card || saving || isKnown(card.term)) return;
    setSaving(true);
    setError("");
    try {
      await markKnown(card.term);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    stopAudio();
    setLoadingAudio(false);
    setAudioNotice("");
    onClose();
  };

  useLayoutEffect(() => {
    // Keep keyboard input in the sheet when a focused action disappears.
    const sheet = scope.current?.closest<HTMLElement>(".sheet");
    if (open && document.activeElement === document.body) sheet?.focus();
  }, [open, phase, position, saving]);

  useEffect(() => {
    if (!open || phase !== "ready") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (!scope.current?.closest(".sheet")?.contains(target) ||
          event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (!event.repeat) step(event.key === "ArrowLeft" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, phase, step]);

  const previous = (card || done) && (
    <button className="btn ghost" type="button" aria-keyshortcuts="ArrowLeft"
      disabled={!position || saving} onClick={() => step(-1)}>
      <Icon name="left" size={16} /> {t("Précédente", "Previous")}
    </button>
  );
  const next = card && (
    <button className={`btn ${answer ? "primary" : "ghost"}`} type="button"
      aria-keyshortcuts="ArrowRight" disabled={saving} onClick={() => step(1)}>
      {position + 1 === cards.length ? t("Terminer", "Finish") : t("Suivante", "Next")} <Icon name="right" size={16} />
    </button>
  );
  const footer = card ? (
    <>
      {previous}
      {answer ? (
        <button className="btn soft" type="button" disabled={saving || isKnown(card.term)} onClick={() => void learn()}>
          {isKnown(card.term) ? t("Connu", "Known") : saving ? t("Enregistrement…", "Saving…") : t("Marquer comme connu", "Mark Known")}
        </button>
      ) : (
        <button className="btn primary" type="button" onClick={reveal}>{t("Afficher le sens", "Reveal meaning")}</button>
      )}
      {next}
    </>
  ) : (
    <>
      {previous}
      {done && <button className="btn ghost" type="button" onClick={close}>{t("Reprendre la lecture", "Back to reading")}</button>}
      <button className="btn primary" type="button" disabled={phase === "generating"} onClick={() => void newSet()}>
        {phase === "generating" ? t("Génération…", "Generating…") :
          phase === "idle" ? t("Générer les phrases", "Generate sentences") :
          done ? t("Un autre lot", "Generate another set") : t("Réessayer", "Try again")}
      </button>
    </>
  );

  return (
    <Sheet open={open} onClose={close} title={t("Pratique i+1", "i+1 practice")} width={610} footer={footer}>
      <div className="chapter-practice" ref={scope}>
        <div className="chapter-practice-meta">
          <span title={lesson.title}>{lesson.title}</span>
          {card && <span role="status">{position + 1} / {cards.length}</span>}
        </div>
        {card ? (
          <div className="chapter-practice-card">
            <p className="chapter-practice-sentence" lang={lang} dir="auto">
              {card.sentence.slice(0, card.start)}
              <mark>{card.sentence.slice(card.start, card.end)}</mark>
              {card.sentence.slice(card.end)}
            </p>
            <button type="button" className="btn soft sm" disabled={loadingAudio} onClick={() => void play()}>
              <Icon name="speaker" size={16} />
              {loadingAudio ? t("Chargement…", "Loading audio…") : t("Écouter la phrase", "Play sentence")}
            </button>
            {audioNotice && <small role="status">{audioNotice}</small>}
            <div className="chapter-practice-answer" aria-live="polite">
              {answer && <>
                {card.reading && <p className="chapter-practice-reading" lang="zh-Latn">{card.reading}</p>}
                <p>{card.translation}</p>
                <p className="chapter-practice-gloss"><strong lang={lang}>{card.sentence.slice(card.start, card.end)}</strong> · {card.meaning}</p>
              </>}
            </div>
          </div>
        ) : (
          <p className="chapter-practice-status" role="status">
            {done ? t(`${cards.length} phrases parcourues`, `${cards.length} sentences complete`) :
              phase === "generating" ? t("ChatGPT prépare les phrases. Milah vérifie chaque mot.", "ChatGPT is writing sentences. Milah is checking each word.") :
              phase === "empty" ? t("Aucune phrase vérifiée. Marquez d’autres mots comme connus en lisant, puis réessayez.", "No sentences passed the check. Mark more words Known while reading, then try again.") :
              t("Jusqu’à 10 phrases, chacune avec un mot nouveau ou en cours d’apprentissage de ce chapitre.", "Up to 10 sentences, each with one New or Learning word from this chapter.")}
          </p>
        )}
        {error && <p className="chapter-practice-error" role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}
