import { api } from "./api";
import { useApp } from "./store";
import { readTrainingDeck } from "./training";
import type { LangCode } from "./types";

export interface ReviewCard {
  id: string;
  term: string;
  word: string;
  example: string;
  meaning: string;
  highlight: string;
  frequency: number;
}

export const reviewQueueKey = (lang: LangCode) => `training_lightning_${lang}`;

export function readReviewQueue(raw?: string): ReviewCard[] {
  try {
    const cards: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(cards) ? cards : [];
  } catch {
    return [];
  }
}

const writes = new Map<string, Promise<void>>();

function updateSetting(key: string, update: (previous?: string) => string | undefined): Promise<void> {
  const write = async () => {
    const app = useApp.getState();
    const previous = app.settings[key];
    const updated = update(previous);
    if (updated === undefined || updated === previous) return;
    try {
      await app.setSetting(key, updated);
    } catch (error) {
      useApp.setState((state) => state.settings[key] === updated
        ? { settings: { ...state.settings, [key]: previous } } : state);
      throw error;
    }
  };
  const pending = (writes.get(key) ?? Promise.resolve()).then(write, write);
  writes.set(key, pending);
  void pending.finally(() => {
    if (writes.get(key) === pending) writes.delete(key);
  }).catch(() => {});
  return pending;
}

export function updateReviewQueue(lang: LangCode, update: (cards: ReviewCard[]) => ReviewCard[]) {
  return updateSetting(reviewQueueKey(lang), (previous) => JSON.stringify(update(readReviewQueue(previous))));
}

export function saveReviewCards(lang: LangCode, remaining: ReviewCard[]) {
  return updateReviewQueue(lang, (previous) => {
    const cards = new Map(previous.map((card) => [card.id, card]));
    for (const card of remaining) if (!cards.has(card.id)) cards.set(card.id, card);
    return [...cards.values()];
  });
}

export async function resetReviewWord(lang: LangCode, term: string, write = () => api().termSet({ lang, term, status: 0 })) {
  await write();
  await updateSetting(`training_deck_${lang}`, (previous) => {
    const deck = readTrainingDeck(previous);
    if (!Object.hasOwn(deck, term)) return undefined;
    delete deck[term];
    return JSON.stringify(deck);
  });
  const app = useApp.getState();
  app.bumpLibrary();
  void app.refreshKnown().catch(() => {});
}
