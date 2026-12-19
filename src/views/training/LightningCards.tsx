import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { readReviewQueue, resetReviewWord, reviewQueueKey, updateReviewQueue, type ReviewCard } from "../../lib/reviewQueue";
import { useApp } from "../../lib/store";
import type { LangCode } from "../../lib/types";
import { ToolButton, WindowBar } from "../../presentation/WindowControls";
import { ReviewDrill } from "../reader/LessonReview";

export function LightningCards({ lang, onBack }: { lang: LangCode; onBack(): void }) {
  const saved = useApp((state) => state.settings[reviewQueueKey(lang)]);
  const go = useApp((state) => state.go);
  const queue = useMemo(() => readReviewQueue(saved), [saved]);
  const [drill, setDrill] = useState<ReviewCard[]>();
  const [sortProgress, setSortProgress] = useState<{ done: number; total: number }>();
  const [error, setError] = useState("");
  const sorting = useRef<AbortController | null>(null);

  useEffect(() => () => sorting.current?.abort(), []);

  const sortByFrequency = async () => {
    if (sorting.current || !queue.length) return;
    const controller = new AbortController();
    sorting.current = controller;
    setError("");
    const unique = [...new Map(queue.map((card) => [card.term, card.word])).entries()];
    const frequencies = new Map<string, number>();
    setSortProgress({ done: 0, total: unique.length });
    try {
      for (const batchSize of [300, 96]) {
        const missing = unique.filter(([term]) => !frequencies.has(term));
        for (let index = 0; index < missing.length; index += batchSize) {
          const batch = missing.slice(index, index + batchSize);
          const answers = await api().trainingGenerate(lang, "frequency", batch.map(([, word]) => ({ term: word, context: "" })));
          if (controller.signal.aborted) return;
          for (const answer of answers) {
            const target = batch[answer.index];
            const score = Number(answer.value.trim());
            if (target && answer.value.trim() && Number.isFinite(score) && score >= 0 && score <= 8) {
              frequencies.set(target[0], score);
            }
          }
          setSortProgress({ done: frequencies.size, total: unique.length });
        }
      }
      if (frequencies.size !== unique.length) throw new Error(t("Certains mots sont sans fréquence. Réessayez.", "Some words are missing a frequency. Try again."));
      await updateReviewQueue(lang, (cards) => cards
        .map((card) => ({ ...card, frequency: frequencies.get(card.term) ?? card.frequency }))
        .sort((a, b) => b.frequency - a.frequency));
    } catch (error) {
      if (!controller.signal.aborted) setError(errorText(error));
    } finally {
      sorting.current = null;
      if (!controller.signal.aborted) setSortProgress(undefined);
    }
  };

  if (drill) {
    return (
      <>
        <WindowBar hideTitle />
        <div className="lightning-drill">
          <ReviewDrill title={t("Cartes éclair", "Lightning cards")} lang={lang} cards={drill}
            onGrade={async (card, known) => {
              if (known) await resetReviewWord(lang, card.term);
              await updateReviewQueue(lang, (cards) => cards.filter(({ id }) => id !== card.id));
            }}
            onExit={() => setDrill(undefined)} exitLabel={t("Retour aux cartes éclair", "Back to Lightning cards")}
            onLibrary={() => go("library")} />
        </div>
      </>
    );
  }

  return (
    <>
      <WindowBar hideTitle>
        <ToolButton onClick={onBack}>{t("Retour à Entraînement", "Back to training")}</ToolButton>
      </WindowBar>
      <div className="view training-view">
        <div className="view-inner">
          <header className="page-head">
            <div>
              <h1>{t("Cartes éclair", "Lightning cards")}</h1>
            </div>
          </header>
          <div className="training-toolbar">
            <button type="button" className="btn primary num" disabled={!queue.length || !!sortProgress} onClick={() => setDrill(queue)}>
              {t("Réviser", "Start review")} · {queue.length}
            </button>
            <button type="button" className="btn soft" disabled={!queue.length || !!sortProgress} onClick={() => void sortByFrequency()}>
              {t("Trier par fréquence avec ChatGPT", "Sort by frequency with ChatGPT")}
            </button>
          </div>
          {!queue.length && (
            <div className="empty">
              <h3>{t("Aucune carte à réviser", "No cards to review")}</h3>
              <p>{t("Ajoutez des cartes depuis la révision d’une leçon.", "Add cards from a lesson review.")}</p>
            </div>
          )}
          {sortProgress && <p role="status" className="muted num">{t("Tri en cours", "Sorting")} · {sortProgress.done} / {sortProgress.total}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </>
  );
}
