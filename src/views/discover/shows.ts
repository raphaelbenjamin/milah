import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState, useRef } from "react";
import { isTauri } from "../../lib/api";
import { youtubeId } from "../../lib/covers";
import { useKnown } from "../../lib/known";
import { useApp } from "../../lib/store";
import type { LangCode, LessonLink } from "../../lib/types";
import catalog from "./catalog.json";

export interface Episode {
  id: string;
  title: string;
  duration: number;
  at: number;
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
}
export interface Analysis {
  track: string;
  total: number;
  known: number;
  unfamiliar: number;
  updated: number;
}
type Origin = Pick<Show, "id" | "name">;
type Cache = Record<string, Show>;
type Follows = Record<string, string | false>;
const key = (lang: string) => "discover_follows_" + lang;
function read(raw?: string): Follows {
  try {
    return JSON.parse(raw || "{}") ?? {};
  } catch {
    return {};
  }
}
export function follow(
  lang: LangCode,
  source: Origin,
  on: boolean,
  automatic = false,
) {
  const app = useApp.getState(),
    map = read(app.settings[key(lang)]);
  if (!source.id || (automatic && source.id in map)) return;
  void app.setSetting(
    key(lang),
    JSON.stringify({ ...map, [source.id]: on ? source.name : false }),
  );
}
export const urlOf = (id: string) => "https://www.youtube.com/watch?v=" + id;
export const thumb = (id: string) =>
  "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
export function episodeJob(lang: LangCode, show: Show, e: Episode) {
  const url = urlOf(e.id);
  return {
    key: lang + ":" + url,
    lang,
    title: e.title,
    image: thumb(e.id),
    youtubeCaptions: true,
    show: { id: show.id, name: show.name },
    media: {
      url,
      page: show.id.startsWith("PL") ? url + "&list=" + show.id : url,
      title: e.title,
      collection: show.name,
      video: false,
      direct: false,
      duration: e.duration,
      image: thumb(e.id),
      date: "",
    },
  };
}
function playlist(url: string) {
  try {
    const id = new URL(url).searchParams.get("list");
    return id && /^PL[\w-]{10,62}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
function origin(
  link: Pick<LessonLink, "source" | "title" | "collection">,
  shows: Show[],
  id: string,
) {
  const list = playlist(link.source);
  if (list)
    return (
      shows.find((s) => s.id === list) ?? {
        id: list,
        name: link.collection || link.title,
      }
    );
  return (
    shows.find((s) => s.episodes.some((e) => e.id === id)) ??
    shows.find((s) => s.name === link.collection)
  );
}
const pending = new Map<string, Promise<Show>>();
function request(lang: LangCode, id: string) {
  const k = lang + id;
  if (!pending.has(k))
    pending.set(
      k,
      invoke<Show>("show_feed", { lang, id }).finally(() => pending.delete(k)),
    );
  return pending.get(k)!;
}
const resolving = new Map<string, Promise<Origin>>();
async function resolveSource(lang: LangCode, id: string) {
  const k = lang + id;
  if (!resolving.has(k))
    resolving.set(
      k,
      (async () => {
        const channel = await invoke<Origin>("show_origin", { lang, id });
        // A publisher may carry several shows. Only use a playlist with evidence of membership.
        for (const seed of catalog.filter(
          (s) =>
            s.lang === lang &&
            s.channel === channel.id &&
            s.id?.startsWith("PL"),
        )) {
          const show = await request(lang, seed.id!);
          if (show.episodes.some((e) => e.id === id))
            return { id: seed.id!, name: seed.name };
        }
        return channel;
      })().finally(() => resolving.delete(k)),
    );
  return resolving.get(k)!;
}

export async function followImport(
  lang: LangCode,
  media: { url: string; page: string; collection: string; title: string },
  show?: Origin,
) {
  const id = youtubeId(media.url);
  if (!id) return;
  const seeds = catalog.filter((s) => s.id && s.lang === lang) as Show[];
  const known =
    show ?? origin({ ...media, source: media.page || media.url }, seeds, id);
  if (known) follow(lang, known, true, true);
  else if (isTauri) follow(lang, await resolveSource(lang, id), true, true);
}

export function useShows(lang: LangCode) {
  const raw = useApp((s) => s.settings[key(lang)]);
  const auto = useApp((s) => s.settings.discover_auto !== "0");
  const links = useKnown((s) => s.links[lang]);
  const follows = useMemo(() => read(raw), [raw]);
  const [cache, setCache] = useState<Cache>({});
  const [analyses, setAnalyses] = useState<Record<string, Analysis>>({});
  const [ready, setReady] = useState(!isTauri);
  const attempted = useRef(new Set<string>());
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [selected, select] = useState("");
  const seeds = useMemo(() => catalog.filter((s) => s.lang === lang), [lang]);
  const shows = useMemo(() => {
    const all: Show[] = seeds
      .filter((s) => s.id)
      .map((s) => ({ ...s, id: s.id!, episodes: s.episodes! }));
    for (const [id, name] of Object.entries(follows))
      if ((name || id === selected) && !all.some((s) => s.id === id))
        all.push({ id, name: name || cache[id]?.name || id, episodes: [] });
    return all.map((s) => {
      const fresh = cache[s.id];
      if (!fresh) return s;
      const episodes = fresh.episodes.filter(
        (e) => e.duration >= (s.minimum ?? 180),
      );
      return {
        ...s,
        ...fresh,
        name: s.name,
        art: fresh.art || s.art,
        description: s.description || fresh.description,
        episodes: episodes.length ? episodes : s.episodes,
      };
    });
  }, [seeds, follows, cache, selected]);
  useEffect(() => {
    if (isTauri)
      void invoke<Record<string, Show | Analysis>>("show_cache", { lang })
        .then((data) => {
          const feeds: Cache = {},
            reports: Record<string, Analysis> = {};
          for (const [k, v] of Object.entries(data)) {
            if (k.startsWith("analysis-")) reports[k.slice(9)] = v as Analysis;
            else feeds[k] = v as Show;
          }
          setCache(feeds);
          setAnalyses((current) => ({ ...reports, ...current }));
        })
        .catch(() => {})
        .finally(() => setReady(true));
  }, [lang]);
  async function refresh(id: string) {
    if (!isTauri || !id) return;
    attempted.current.add(id);
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const result = await request(lang, id);
      setCache((c) => ({ ...c, [id]: result }));
      setFailed((f) => ({ ...f, [id]: false }));
    } catch {
      setFailed((f) => ({ ...f, [id]: true }));
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }
  useEffect(() => {
    if (!ready || !isTauri) return;
    const targets = new Set([
      selected,
      ...(auto ? Object.keys(follows).filter((id) => follows[id]) : []),
    ]);
    for (const id of targets)
      if (
        id &&
        !attempted.current.has(id) &&
        Date.now() / 1000 - (cache[id]?.updated || 0) > 21600
      )
        void refresh(id);
    // Rotate one stale recommendation source per visit, keeping the foreground queue free.
    if (auto && !selected && !attempted.current.has("rotation")) {
      const next = shows
        .filter((s) => !follows[s.id])
        .sort((a, b) => (a.updated || 0) - (b.updated || 0))[0];
      if (next && Date.now() / 1000 - (next.updated || 0) > 86400) {
        const timer = window.setTimeout(() => {
          attempted.current.add("rotation");
          void refresh(next.id);
        }, 3500);
        return () => window.clearTimeout(timer);
      }
    }
  }, [ready, selected, auto, follows]);
  useEffect(() => {
    if (!ready || !links) return;
    let stop = false;
    async function recover() {
      const playlistByVideo = new Map<string, Origin>();
      for (const [key, value] of Object.entries(cache)) {
        if (key.startsWith("PL"))
          for (const episode of value.episodes)
            playlistByVideo.set(episode.id, { id: key, name: value.name });
      }
      const missing = new Set<string>();
      for (const l of [...links!].reverse()) {
        const id = youtubeId(l.source);
        if (!id) continue;
        const source =
          origin(l, shows, id) ??
          playlistByVideo.get(id) ??
          cache["origin-" + id];
        if (source) follow(lang, source, true, true);
        else missing.add(id);
      }
      if (!auto || !isTauri) return;
      let failures = 0;
      for (const id of [...missing].slice(0, 8)) {
        if (stop || failures >= 2) return;
        try {
          const source = await resolveSource(lang, id);
          follow(lang, source, true, true);
        } catch {
          failures++;
        }
      }
    }
    void recover();
    return () => {
      stop = true;
    };
  }, [ready, links, auto]);
  async function analyze(id: string) {
    const value = await invoke<Analysis>("show_analysis", { lang, id });
    setAnalyses((c) => ({ ...c, [id]: value }));
  }
  return {
    shows,
    follows,
    links,
    analyses,
    analyze,
    failed,
    busy,
    refresh,
    selected,
    select,
    unavailable: seeds.filter((s) => !s.id),
  };
}
