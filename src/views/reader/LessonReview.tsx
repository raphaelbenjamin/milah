import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { useApp } from "../../lib/store";
import type { LangCode, Term, Token } from "../../lib/types";
import { saveReviewCards, type ReviewCard } from "../../lib/reviewQueue";
import { selectionContext } from "./pagePreload";

type ReviewWord = { term: string; word: string; context: string };

export function lessonReviewWords(text: string, tokens: Token[], terms: Record<string, Term>): ReviewWord[] {
  const words = new Map<string, ReviewWord>();
  tokens.forEach((token, index) => {
    const status = terms[token.k]?.status ?? 0;
    if (!token.w || status < 1 || status > 3) return;
    if (words.has(token.k)) return;
    const { sentence, offset } = selectionContext(text, tokens, index, index);
    const word = token.t;
    const before = Array.from(sentence.slice(0, offset)).slice(-120).join("");
    const after = Array.from(sentence.slice(offset + word.length)).slice(0, 120).join("");
    words.set(token.k, { term: token.k, word, context: `${before}[${word}]${after}` });
  });
  return [...words.values()];
}

export function cleanReviewGloss(raw: string): string {
  let gloss = raw.replace(/[\p{Cf}\p{Cc}]/gu, " ").replace(/\p{Default_Ignorable_Code_Point}/gu, "");
  while (/\([^()]*\)/u.test(gloss)) gloss = gloss.replace(/\([^()]*\)/gu, "");
  gloss = gloss.replace(/\([^)]*$/u, "").replace(/\bn\s*\/\s*a\b/gi, "").replace(/\s*[/;]\s*/g, ", ");
  const parts = gloss.split(",")
    .map((part) => part.trim().replace(/^[\s"'“”‘’*`:.–—-]+|[\s"'“”‘’*`:.–—-]+$/gu, ""))
    .filter((part) => /\p{Script=Latin}/u.test(part) &&
      !/^(?:n\/?a|none|unknown|unavailable|no (?:gloss|translation)|same as above)$/i.test(part));
  return parts.join(", ");
}

export function LessonReview({ lessonId, lang, words, onGrade, onBack, onLibrary }: {
  lessonId: number;
  lang: LangCode;
  words: ReviewWord[];
  onGrade(card: ReviewCard, known: boolean): Promise<void>;
  onBack(): void;
  onLibrary(): void;
}) {
  const local = useApp(s => s.settings.online_explain_engine !== "chatgpt");
  const generated = useRef(new Map<string, ReviewCard>());
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0);
  const [cards, setCards] = useState<ReviewCard[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        for (let pass = 0; active && pass < 2; pass++) {
          const missing = words.filter(({ term }) => !generated.current.has(term));
          const batchSize = local ? 4 : pass === 0 && attempt === 0 ? 200 : 48;
          for (let index = 0; active && index < missing.length; index += batchSize) {
            const batch = missing.slice(index, index + batchSize);
            const answers = await api().trainingGenerate(lang, "review", batch.map(({ word, context }) => ({ term: word, context })));
            if (!active) return;
            for (const answer of answers) {
              const target = batch[answer.index];
              const meaning = cleanReviewGloss(answer.literal);
              const frequency = answer.frequency;
              if (!target || !meaning || !answer.highlight || !answer.value.includes(answer.highlight) ||
                  typeof frequency !== "number" || !Number.isFinite(frequency) || frequency < 0 || frequency > 8) continue;
              generated.current.set(target.term, {
                id: JSON.stringify([lessonId, target.term]), term: target.term, word: target.word,
                example: answer.value, meaning, highlight: answer.highlight, frequency,
              });
            }
            setProgress(generated.current.size);
          }
        }
        if (!active) return;
        if (generated.current.size !== words.length) {
          throw new Error(t("Il reste des cartes à préparer. Réessayez.", "Some cards are missing an English gloss or frequency. Try again."));
        }
        setCards(words.map(({ term }) => generated.current.get(term)!).sort((a, b) => b.frequency - a.frequency));
      } catch (error) {
        if (active) setError(errorText(error));
      }
    };
    queueMicrotask(() => { if (active) void run(); });
    return () => { active = false; };
  }, [lessonId, lang, words, attempt, local]);

  if (cards) {
    return <ReviewDrill lang={lang} cards={cards} title={t("Révision de la leçon", "Lesson review")}
      onGrade={onGrade}
      onSave={async (remaining) => {
        await saveReviewCards(lang, remaining);
        useApp.getState().toast(t("Cartes enregistrées dans Entraînement → Cartes éclair", "Cards saved to Training → Lightning Cards"));
        onBack();
      }}
      onExit={onLibrary}
      onLibrary={onLibrary} />;
  }

  return (
    <section className="complete-card lesson-review" role="dialog" aria-label={t("Révision de la leçon", "Lesson review")}>
      <h2>{t("Révision de la leçon", "Lesson review")}</h2>
      {error ? <>
        <p role="alert" className="muted">{error}</p>
        <button type="button" className="btn primary" onClick={() => { setError(""); setAttempt((n) => n + 1); }}>
          {t("Réessayer", "Try again")}
        </button>
      </> : <p role="status" className="muted">{t("Préparation des cartes", "Preparing cards")} · {progress} / {words.length}</p>}
      <div className="lesson-review-actions">
        <button type="button" className="btn ghost sm" onClick={onLibrary}>{t("Bibliothèque", "Library")}</button>
      </div>
    </section>
  );
}

export function ReviewDrill({ lang, cards, title, onGrade, onSave, onExit, exitLabel, onLibrary }: {
  lang: LangCode;
  cards: ReviewCard[];
  title: string;
  onGrade(card: ReviewCard, known: boolean): Promise<void>;
  onSave?(remaining: ReviewCard[]): Promise<void>;
  onExit(): void;
  exitLabel?: string;
  onLibrary?(): void;
}) {
  const busy = useRef(false);
  const [position, setPosition] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const card = cards[position];

  const commit = async (write: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      await write();
    } catch (error) {
      setError(errorText(error));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const grade = (known: boolean) => {
    if (!card || !revealed) return;
    void commit(async () => {
      await onGrade(card, known);
      setRevealed(false);
      setPosition((previous) => previous + 1);
    });
  };

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onExit();
        return;
      }
      if (!card || (event.target instanceof HTMLElement && event.target.closest("button[data-review-action]"))) return;
      const space = event.code === "Space" || event.key === " ";
      if (!space && event.key !== ",") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || busy.current) return;
      if (revealed) grade(space);
      else if (space) setRevealed(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const highlightAt = card?.example.indexOf(card.highlight) ?? -1;
  return (
    <section className={`complete-card lesson-review${card ? " lesson-review-active" : ""}`} role="dialog" aria-label={title}>
      <h2>{card ? title : t("Révision terminée", "Review finished")}</h2>
      {card && <>
        <span className="muted num" aria-live="polite">{position + 1} / {cards.length}</span>
        <div className="lesson-review-card">
          <strong className="lesson-review-word" lang={lang} dir="auto">{card.word}</strong>
          <p className="lesson-review-example" lang={lang} dir="auto">
            {highlightAt < 0 ? card.example : <>{card.example.slice(0, highlightAt)}<strong>{card.highlight}</strong>{card.example.slice(highlightAt + card.highlight.length)}</>}
          </p>
          <div className="lesson-review-meaning" aria-live="polite" dir="auto">
            {revealed && <p key={card.id}>{card.meaning}</p>}
          </div>
        </div>
        <div className="lesson-review-actions lesson-review-grade">
          {revealed ? <>
            <button type="button" className="btn outline" disabled={saving} onClick={() => grade(false)}>
              {t("Garder à apprendre · ,", "Keep Learning · ,")}
            </button>
            <button type="button" className="btn primary" disabled={saving} onClick={() => grade(true)}>
              {t("Remettre à nouveau · Espace", "Reset to New · Space")}
            </button>
          </> : <button type="button" className="btn primary" onClick={() => setRevealed(true)}>
            {t("Révéler · Espace", "Reveal · Space")}
          </button>}
        </div>
      </>}
      {error && <p role="alert" className="muted">{error}</p>}
      <div className="lesson-review-actions">
        {card && onSave && <button type="button" className="btn soft sm" disabled={saving} data-review-action
          onClick={() => void commit(() => onSave(cards.slice(position)))}
          aria-label={t(`Envoyer ${cards.length - position} cartes à Entraînement`, `Send ${cards.length - position} remaining cards to Training`)}
          title={t("Envoyer les cartes restantes", "Send remaining cards")}>
          <Icon name="forward" size={14} /> {t("Entraînement", "Training")} · {cards.length - position}
        </button>}
        {exitLabel && <button type="button" className="btn ghost sm" data-review-action onClick={onExit}>{exitLabel}</button>}
        {onLibrary && <button type="button" className="btn ghost sm" data-review-action onClick={onLibrary}>{t("Bibliothèque", "Library")}</button>}
      </div>
    </section>
  );
}
