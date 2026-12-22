import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState, useRef } from "react";
import { isTauri } from "../../lib/api";
import { useKnown } from "../../lib/known";
import { useApp } from "../../lib/store";
import type { LangCode } from "../../lib/types";
import {
  catalog,
  playlistId,
  feedKey,
  type Follows,
  type Episode,
  type Show,
} from "../../catalog/podcasts";

export interface Analysis {
  track: string;
  total: number;
  known: number;
  unfamiliar: number;
  updated: number;
}
type Origin = Pick<Show, "id" | "name">;
type Cache = Record<string, Show>;

const key = (lang: string) => "discover_favorites_" + lang;
function read(raw?: string): Follows {
  try {
    return JSON.parse(raw || "{}") ?? {};
  } catch {
    return {};
  }
}
export function follow(lang: LangCode, source: Origin, on: boolean) {
  const app = useApp.getState(),
    map = read(app.settings[key(lang)]);
  if (!source.id) return;
  void app.setSetting(
    key(lang),
    JSON.stringify({ ...map, [source.id]: on ? source.name : false }),
  );
}
export const urlOf = (id: string) => "https://www.youtube.com/watch?v=" + id;
export const thumb = (id: string) =>
  "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
export function episodeJob(lang: LangCode, show: Show, e: Episode) {
  const url = e.audio || urlOf(e.id);
  const image = e.audio ? e.image || show.art || "" : thumb(e.id);
  return {
    key: lang + ":" + url,
    lang,
    title: e.title,
    image,
    youtubeCaptions: !e.audio,

    media: {
      url,
      page:
        !e.audio && show.id.startsWith("PL") ? url + "&list=" + show.id : url,
      title: e.title,
      collection: show.name,
      video: false,
      direct: !!e.audio,
      duration: e.duration,
      image,
      date: "",
    },
  };
}
const pending = new Map<string, Promise<Show>>();
function request(lang: LangCode, id: string, history = false) {
  const k = lang + id + history;
  if (!pending.has(k))
    pending.set(
      k,
      invoke<Show>("show_feed", { lang, id, history }).finally(() =>
        pending.delete(k),
      ),
    );
  return pending.get(k)!;
}
export function useShows(lang: LangCode) {
  const raw = useApp((s) => s.settings[key(lang)]);
  const auto = useApp((s) => s.settings.discover_auto !== "0");
  const links = useKnown((s) => s.links[lang]);
  const follows = useMemo(() => read(raw), [raw]);
  const playlistKey = "discover_playlists_" + lang;
  const saved = useApp((s) => s.settings[playlistKey]);
  const legacy = useApp((s) => s.settings["discover_follows_" + lang]);
  const playlists = useMemo(
    () => ({ ...read(legacy), ...read(saved) }),
    [legacy, saved],
  );
  const [cache, setCache] = useState<Cache>({});
  const [analyses, setAnalyses] = useState<Record<string, Analysis>>({});
  const [ready, setReady] = useState(!isTauri);
  const attempted = useRef(new Set<string>());
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState("");
  const [audio, setAudio] = useState(false);
  function select(id: string) {
    setSelected(id);
    setAudio(false);
  }
  const seeds = useMemo(() => catalog.filter((s) => s.lang === lang), [lang]);
  const shows = useMemo(() => {
    const all: Show[] = [...seeds];
    for (const [id, name] of Object.entries({ ...follows, ...playlists }))
      if ((name || id === selected) && !all.some((s) => s.id === id))
        all.push({
          id,
          name: name || cache[id]?.name || id,
          episodes: [],
          category: "custom",
        });
    return all.map((s) => {
      const fresh = cache[feedKey(s)];
      if (!fresh) return s;
      const episodes = fresh.episodes.filter(
        (e) => e.audio || e.duration >= (s.minimum ?? 180),
      );
      return {
        ...s,
        ...fresh,
        name: s.name,
        art: s.art || fresh.art,
        description: s.description || fresh.description,
        episodes: episodes.length ? episodes : s.episodes,
      };
    });
  }, [seeds, follows, playlists, cache, selected]);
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
  async function refresh(id: string, history = false) {
    if (!isTauri || !id) return;
    attempted.current.add(id);
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      const result = await request(lang, id, history);
      setCache((c) => ({ ...c, [id]: result }));
      setFailed((f) => ({ ...f, [id]: false }));
    } catch {
      setFailed((f) => ({ ...f, [id]: true }));
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  }
  const current = shows.find((s) => s.id === selected);
  const active = current ? feedKey(current, audio) : "";
  const detail =
    current && audio
      ? { ...current, episodes: cache[active]?.episodes ?? [] }
      : current;
  useEffect(() => {
    if (!ready || !isTauri) return;
    // Refresh only the visible show
    // or a small number of previously opened shows, never the entire catalog.
    const targets = active
      ? [active]
      : auto && !selected
        ? shows
            .filter((s) => follows[s.id] && s.updated)
            .sort((a, b) => a.updated! - b.updated!)
            .slice(0, 2)
            .map((s) => feedKey(s))
        : [];
    for (const id of targets)
      if (
        id &&
        !attempted.current.has(id) &&
        Date.now() / 1000 - (cache[id]?.updated || 0) > 21600
      )
        void refresh(id);
  }, [active, ready, auto, selected, follows]);
  async function addPlaylist(input: string) {
    const id = playlistId(input);
    if (!id || !isTauri) return false;
    const result = await request(lang, id);
    if (!result.name) return false;
    setCache((c) => ({ ...c, [id]: result }));
    if (!seeds.some((s) => s.id === id))
      await useApp
        .getState()
        .setSetting(
          playlistKey,
          JSON.stringify({ ...read(saved), [id]: result.name }),
        );
    select(id);
    return true;
  }
  function removePlaylist(id: string) {
    if (follows[id]) follow(lang, { id, name: "" }, false);
    void useApp
      .getState()
      .setSetting(playlistKey, JSON.stringify({ ...read(saved), [id]: false }));
    select("");
  }
  async function analyze(id: string) {
    const value = await invoke<Analysis>("show_analysis", { lang, id });
    setAnalyses((c) => ({ ...c, [id]: value }));
  }
  return {
    shows,
    addPlaylist,
    removePlaylist,
    follows,
    links,
    analyses,
    analyze,
    failed,
    busy,
    refresh,
    selected,
    select,
    active,
    detail,
    audio,
    setAudio,
  };
}
