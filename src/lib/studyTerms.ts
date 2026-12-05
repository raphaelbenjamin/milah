import { api, type TermUpdate } from "./api";
import type { LangCode, Term } from "./types";

export const statusShortcuts = new Map([["0", 0], ["1", 1], ["2", 2], ["3", 3], ["4", 4], ["k", 4], ["x", 5]]);

const pending = new Map<string, Promise<void>>();
const listeners = new Set<(update: TermUpdate) => void>();

export function watchStudyTerms(listener: (update: TermUpdate) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function settleStudyTerms(lang: LangCode) {
  return Promise.allSettled([...pending].filter(([key]) => key.startsWith(`${lang}|`)).map(([, write]) => write));
}

export function publishStudyTerm(update: TermUpdate) {
  for (const listener of listeners) listener(update);
}

export function saveReaderTerm(update: TermUpdate) {
  const key = `${update.lang}|${update.term}`;
  const previous = pending.get(key);
  const write = () => api().termSet(update);
  const saved = previous ? previous.then(write, write) : write();
  pending.set(key, saved);
  void saved.then(() => {
    publishStudyTerm(update);
    if (pending.get(key) === saved) pending.delete(key);
  }, () => {
    if (pending.get(key) === saved) pending.delete(key);
  });
  return saved;
}

export function withStudyTerm(terms: Record<string, Term>, update: TermUpdate): Record<string, Term> {
  const key = update.term;
  const previous = terms[key];
  if (update.status === 0) {
    if (!previous) return terms;
    const next = { ...terms };
    delete next[key];
    return next;
  }
  if (update.status === undefined && (!previous || previous.translation || !update.translation)) return terms;
  const next = {
    term: key,
    status: (update.status ?? previous.status) as Term["status"],
    translation: update.translation ?? previous?.translation ?? "",
    note: update.note ?? previous?.note ?? "",
    lemma: update.lemma ?? previous?.lemma ?? "",
    context: previous?.context || update.context || "",
  };
  if (previous && previous.status === next.status && previous.translation === next.translation &&
      previous.note === next.note && previous.lemma === next.lemma && previous.context === next.context) return terms;
  return {
    ...terms,
    [key]: {
      ...next,
      updated_at: Date.now() / 1000,
    },
  };
}
