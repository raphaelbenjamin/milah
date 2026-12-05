import type { LangCode, Term } from "./types";

const azureVoices: Partial<Record<LangCode, string>> = {
  he: "he-IL-HilaNeural", de: "de-DE-KatjaNeural", en: "en-US-JennyNeural",
  es: "es-ES-ElviraNeural", it: "it-IT-ElsaNeural", fr: "fr-FR-DeniseNeural",
  zh: "zh-CN-XiaoxiaoNeural", ja: "ja-JP-NanamiNeural",
};

export function trainingAzureVoice(lang: LangCode, configured?: string) {
  return (configured ?? azureVoices[lang] ?? "").trim();
}

export type Difficulty = "beginner" | "intermediate" | "advanced" | "misc";
export type TrainingTask = "difficulty" | "definition" | "example";
export interface LessonClip {
  lessonId: number;
  start: number;
  end: number;
  token: number;
  text: string;
  highlight: string;
  translation?: string;
  recalled?: boolean;
}
export type TrainingCard = Partial<Record<TrainingTask, string>> & { recalled?: boolean; literal?: string; note?: string; highlight?: string; concise?: boolean; clip?: LessonClip; clips?: LessonClip[] };
export type TrainingDeck = Record<string, TrainingCard>;

export const lessonClipId = (clip: LessonClip) => `${clip.lessonId}:${clip.token}`;

/** Older cards stored a single recording and its checkmark on the word. */
export function lessonClips(card: TrainingCard | undefined): LessonClip[] {
  if (card?.clips) return card.clips;
  return card?.clip ? [{ ...card.clip, recalled: card.clip.recalled ?? card.recalled }] : [];
}

export function withLessonClip(card: TrainingCard, clip: LessonClip): TrainingCard {
  const clips = lessonClips(card);
  const index = clips.findIndex((other) => lessonClipId(other) === lessonClipId(clip));
  if (index < 0) return { ...card, clip: undefined, clips: [...clips, clip] };
  const old = clips[index];
  return {
    ...card,
    clip: undefined,
    clips: clips.map((other, at) => at !== index ? other : {
      ...clip, recalled: old.recalled, translation: old.text === clip.text ? old.translation : undefined,
    }),
  };
}

export function readTrainingDeck(raw: string | undefined): TrainingDeck {
  try {
    const data = JSON.parse(raw ?? "{}");
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return Object.assign(Object.create(null), data);
    }
  } catch {
    // A missing or unreadable deck starts empty.
  }
  return Object.create(null);
}

export function needsTraining(words: Term[], deck: TrainingDeck, task: TrainingTask) {
  return words.filter(({ term }) => !deck[term]?.[task] || (task === "example" && !deck[term]?.literal) ||
    (task === "definition" && !deck[term]?.concise));
}
