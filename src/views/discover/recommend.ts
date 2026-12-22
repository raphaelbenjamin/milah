import type { Episode, Show } from "../../catalog/podcasts";
import type { Analysis } from "./shows";
import type { LessonLink } from "../../lib/types";

export function coverage(a?: Analysis) {
  return a?.total ? Math.round((100 * a.known) / a.total) : null;
}
const topics = (title: string) =>
  title.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
export function rank(
  shows: Show[],
  links: LessonLink[],
  follows: Record<string, string | false>,
  level: number,
  analysis: (id: string) => Analysis | undefined,
  imported: (e: Episode) => boolean,
) {
  const interests = new Set(
    links
      .filter((l) => l.opened_at)
      .sort((a, b) => b.opened_at! - a.opened_at!)
      .slice(0, 40)
      .flatMap((l) => topics(l.title)),
  );
  const collections = new Set(links.map((l) => l.collection));
  const seen = new Set<string>();
  const episodes = shows
    .flatMap((show) => show.episodes.map((e) => ({ show, e })))
    // yt-dlp mixes relative hours with whole days. Preserve playlist order within a day.
    .sort((a, b) => Math.round(b.e.at / 86400) - Math.round(a.e.at / 86400))
    .filter(({ e }) => !seen.has(e.id) && seen.add(e.id));
  const latest = episodes
    .filter(({ show, e }) => follows[show.id] && e.at)
    .slice(0, 4);
  const used = new Set(latest.map((x) => x.e.id));
  const scored = episodes
    .filter(({ e }) => !used.has(e.id) && !imported(e))
    .map(({ show, e }) => {
      const pct = coverage(analysis(e.id));
      const fit =
        pct === null
          ? show.learner === level < 4
            ? 3
            : 0
          : 8 - Math.abs(94 - pct) / 4;
      const score =
        fit +
        (follows[show.id] ? 2 : 0) +
        (collections.has(show.name) ? 2 : 0) +
        Math.min(3, topics(e.title).filter((w) => interests.has(w)).length);
      return { show, e, score };
    })
    .sort((a, b) => b.score - a.score);
  const sources = new Set<string>();
  return {
    latest,
    recommended: scored
      .filter(({ show }) => !sources.has(show.id) && sources.add(show.id))
      .slice(0, 4),
  };
}
