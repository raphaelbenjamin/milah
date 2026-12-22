import entries from "./podcasts.json" with { type: "json" };
import type { LangCode } from "../lib/types";

export interface Episode {
  id: string;
  title: string;
  duration: number;
  at: number;
  views?: number | null;
  audio?: string;
  image?: string;
}

export interface Show {
  id: string;
  name: string;
  channel?: string;
  art?: string;
  description?: string;
  learner?: boolean;
  minimum?: number;
  episodes: Episode[];
  updated?: number;
  publisher?: string;
  category?: string;
  topic?: string;
  difficulty?: string;
  spoken?: string[];
  personal?: boolean;
  rss?: string;
  apple?: string;
  spotify?: string;
  official?: string;
  review?: string;
}

export type Follows = Record<string, string | false>;
export const catalog: (Show & { lang: LangCode })[] = entries.map((row) => ({
  ...row,
  lang: row.lang as LangCode,
  episodes: row.episodes ?? [],
}));

export function playlistId(input: string) {
  try {
    const url = new URL(input.trim());
    const id = url.searchParams.get("list");
    return url.protocol === "https:" &&
      /^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(url.hostname) &&
      id &&
      /^PL[\w-]{10,62}$/.test(id)
      ? id
      : null;
  } catch {
    return null;
  }
}

export function episodeOrder(episodes: Episode[], popular: boolean) {
  return popular
    ? [...episodes].sort((a, b) => (b.views ?? -1) - (a.views ?? -1))
    : episodes;
}

export function feedKey(show: Show, audio = false) {
  if (show.rss && (audio || !show.channel)) return "rss:" + show.id;
  return show.channel || show.id.startsWith("UC") || show.id.startsWith("PL")
    ? show.id
    : "";
}
