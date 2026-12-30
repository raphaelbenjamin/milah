import {
  clearFlushedOutbox,
  deleteLessons,
  getAllInlinePins,
  getAllLessons,
  getAllTerms,
  getLesson,
  getMeta,
  getOutbox,
  pinKey,
  putCovers,
  putInlinePins,
  putLessons,
  putTerms,
  setMeta,
  termKey,
} from "./db";
import type {
  MobileCoverRecord,
  MobileGloss,
  MobileInlinePinRecord,
  MobileLessonRecord,
  MobileTermRecord,
  OutboxItem,
  SyncConfig,
} from "./types";

interface ServerLessonSummary {
  uid: string;
  lang: string;
  title: string;
  collection: string;
  kind: string;
  cover_data: string | null;
  cover_key?: string | null;
  preloaded_count?: number;
  word_count: number;
  duration?: number;
  has_audio?: number | boolean;
  page: number;
  anchor: number;
  completed: number;
  opened_at: number;
  progress_updated_at: number;
  content_updated_at: number;
  deleted?: number;
  rev: number;
}

interface ServerLessonFull extends ServerLessonSummary {
  text: string;
  tokens_json: string;
  glosses_json: string;
  timings?: string | null;
}

interface ServerTerm {
  lang: string;
  term: string;
  status: number;
  translation: string;
  note: string;
  lemma: string;
  context: string;
  updated_at: number;
  deleted: number;
}

interface ServerPin {
  lesson_uid: string;
  token_s: number;
  word: string;
  translation: string;
  updated_at: number;
  deleted: number;
}

async function apiRequest<T>(config: SyncConfig, path: string, init?: RequestInit): Promise<T> {
  const base = config.url.replace(/\/+$/, "");
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${config.token}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // ignore non-json
  }
  if (!res.ok) {
    throw new Error(typeof json.error === "string" ? json.error : `Sync error (${res.status})`);
  }
  return json as T;
}

export async function testSyncConnection(config: SyncConfig): Promise<{ ok: boolean; rev: number; lessons: number; terms: number }> {
  const data = await apiRequest<{ ok: boolean; rev: number; counts: { lessons: number; terms: number } }>(
    config,
    "/api/health",
  );
  return {
    ok: Boolean(data.ok),
    rev: Number(data.rev || 0),
    lessons: Number(data.counts?.lessons || 0),
    terms: Number(data.counts?.terms || 0),
  };
}

function parseGlosses(raw?: string): Record<number, MobileGloss> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function downloadLessonContent(config: SyncConfig, uid: string): Promise<MobileLessonRecord> {
  const data = await apiRequest<{ lesson: ServerLessonFull }>(
    config,
    `/api/sync/lesson/${encodeURIComponent(uid)}`,
  );
  const srv = data.lesson;
  const existing = await getLesson(uid);
  const keepLocalProgress =
    existing && Number(existing.progress_updated_at || 0) > Number(srv.progress_updated_at || 0);

  const merged: MobileLessonRecord = {
    uid: srv.uid,
    lang: srv.lang,
    title: srv.title,
    collection: srv.collection || "",
    kind: srv.kind || "text",
    cover_data: srv.cover_data ?? existing?.cover_data ?? null,
    cover_key: srv.cover_key ?? existing?.cover_key ?? null,
    preloaded_count: Number(srv.preloaded_count ?? existing?.preloaded_count ?? 0),
    word_count: Number(srv.word_count || 0),
    page: keepLocalProgress ? existing.page : Number(srv.page || 0),
    anchor: keepLocalProgress ? existing.anchor : Number(srv.anchor || 0),
    completed: keepLocalProgress ? existing.completed : Boolean(srv.completed),
    opened_at: Math.max(Number(existing?.opened_at || 0), Number(srv.opened_at || 0)),
    progress_updated_at: Math.max(
      Number(existing?.progress_updated_at || 0),
      Number(srv.progress_updated_at || 0),
    ),
    content_updated_at: Number(srv.content_updated_at || 0),
    rev: Number(srv.rev || 0),
    duration: Number(srv.duration ?? existing?.duration ?? 0),
    has_audio: srv.has_audio !== undefined ? Boolean(srv.has_audio) : existing?.has_audio,
    downloaded: true,
    text: srv.text || "",
    tokens_json: srv.tokens_json || "[]",
    glosses: parseGlosses(srv.glosses_json),
    timings: typeof srv.timings === "string" && srv.timings.trim() ? srv.timings : (existing?.timings ?? null),
  };
  await putLessons([merged]);
  return merged;
}

export async function downloadLessonsOffline(
  config: SyncConfig,
  uids: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  let done = 0;
  for (const uid of uids) {
    await downloadLessonContent(config, uid);
    done++;
    onProgress?.(done, uids.length);
  }
  return done;
}

export interface SyncDeltaResult {
  rev: number;
  pushed: number;
  pulledChanges: number;
  remainingOutbox: number;
  lessonsChanged: boolean;
  coversChanged: boolean;
  mergedTerms: MobileTermRecord[];
  mergedPins: MobileInlinePinRecord[];
}

async function mergeServerDelta(
  config: SyncConfig,
  lessons: ServerLessonSummary[],
  covers: MobileCoverRecord[],
  terms: ServerTerm[],
  inlinePins: ServerPin[],
  pendingOutbox: OutboxItem[],
): Promise<{
  lessonsChanged: boolean;
  coversChanged: boolean;
  mergedTerms: MobileTermRecord[];
  mergedPins: MobileInlinePinRecord[];
}> {
  const pendingById = new Map(pendingOutbox.map((item) => [item.id, item]));
  let lessonsChanged = false;
  const coversChanged = covers.length > 0;
  const mergedTerms: MobileTermRecord[] = [];
  const mergedPins: MobileInlinePinRecord[] = [];

  if (covers.length) {
    await putCovers(covers);
  }

  if (lessons.length) {
    lessonsChanged = true;
    const deletedUids = lessons.filter((srv) => Boolean(srv.deleted)).map((srv) => srv.uid);
    if (deletedUids.length) {
      await deleteLessons(deletedUids);
      void (async () => {
        const cache = await openAudioCache();
        if (!cache) return;
        await Promise.all(deletedUids.map((uid) => cache.delete(audioCacheKey(uid)).catch(() => {})));
      })();
    }

    const activeServerLessons = lessons.filter((srv) => !srv.deleted);
    const existingList = await getAllLessons();
    const existingByUid = new Map(existingList.map((l) => [l.uid, l]));
    const toWrite: MobileLessonRecord[] = [];
    const needsRefresh: { uid: string; openedAt: number; wasDownloaded: boolean }[] = [];

    for (const srv of activeServerLessons) {
      const local = existingByUid.get(srv.uid);
      const pendingProgress = pendingById.get(`progress:${srv.uid}`);
      const keepLocalProgress =
        (pendingProgress && pendingProgress.updated_at >= Number(srv.progress_updated_at || 0)) ||
        (local && Number(local.progress_updated_at || 0) > Number(srv.progress_updated_at || 0));

      const serverHasAudio = srv.has_audio !== undefined ? Boolean(srv.has_audio) : local?.has_audio;
      const missingAudioTimings = Boolean(local?.downloaded && serverHasAudio && !local?.timings);
      const contentChanged =
        Boolean(local?.downloaded) &&
        (Number(srv.content_updated_at || 0) > Number(local?.content_updated_at || 0) ||
          missingAudioTimings);

      toWrite.push({
        uid: srv.uid,
        lang: srv.lang,
        title: srv.title,
        collection: srv.collection || "",
        kind: srv.kind || "text",
        cover_data: srv.cover_data ?? local?.cover_data ?? null,
        cover_key: srv.cover_key ?? local?.cover_key ?? null,
        preloaded_count: Number(srv.preloaded_count ?? local?.preloaded_count ?? 0),
        word_count: Number(srv.word_count || 0),
        duration: Number(srv.duration ?? local?.duration ?? 0),
        has_audio: serverHasAudio,
        page: keepLocalProgress && local ? local.page : Number(srv.page || 0),
        anchor: keepLocalProgress && local ? local.anchor : Number(srv.anchor || 0),
        completed: keepLocalProgress && local ? local.completed : Boolean(srv.completed),
        opened_at: Math.max(Number(local?.opened_at || 0), Number(srv.opened_at || 0)),
        progress_updated_at: Math.max(
          Number(local?.progress_updated_at || 0),
          Number(srv.progress_updated_at || 0),
        ),
        content_updated_at: local?.downloaded && !contentChanged
          ? local.content_updated_at
          : Number(srv.content_updated_at || 0),
        rev: Number(srv.rev || 0),
        downloaded: Boolean(local?.downloaded && !contentChanged),
        text: local?.text,
        tokens_json: local?.tokens_json,
        glosses: local?.glosses,
        timings: local?.timings ?? null,
      });

      if (contentChanged || !local?.downloaded) {
        needsRefresh.push({
          uid: srv.uid,
          openedAt: Number(srv.opened_at || 0),
          wasDownloaded: Boolean(local?.downloaded),
        });
      }
    }
    await putLessons(toWrite);

    // Refresh already-downloaded lessons whose Mac glosses or audio timings updated,
    // plus proactively cache the 5 most recently opened chapters for instant offline resume.
    const toFetch = needsRefresh
      .filter((item) => item.wasDownloaded)
      .slice(0, 24)
      .concat(
        needsRefresh
          .filter((item) => !item.wasDownloaded)
          .sort((a, b) => b.openedAt - a.openedAt)
          .slice(0, 5),
      );

    for (const item of toFetch) {
      await downloadLessonContent(config, item.uid);
    }
  }

  if (terms.length) {
    const existingTerms = new Map((await getAllTerms()).map((t) => [t.key, t]));
    for (const srv of terms) {
      const k = termKey(srv.lang, srv.term);
      const pending = pendingById.get(`term:${k}`);
      if (pending && pending.updated_at >= Number(srv.updated_at || 0)) continue;
      const local = existingTerms.get(k);
      if (local && local.updated_at >= Number(srv.updated_at || 0)) continue;
      mergedTerms.push({
        key: k,
        lang: srv.lang,
        term: srv.term,
        status: Number(srv.status || 0),
        translation: srv.translation || "",
        note: srv.note || "",
        lemma: srv.lemma || "",
        context: srv.context || "",
        updated_at: Number(srv.updated_at || 0),
        deleted: Boolean(srv.deleted),
      });
    }
    if (mergedTerms.length) {
      await putTerms(mergedTerms);
    }
  }

  if (inlinePins.length) {
    const existingPins = new Map((await getAllInlinePins()).map((p) => [p.key, p]));
    for (const srv of inlinePins) {
      const k = pinKey(srv.lesson_uid, srv.token_s);
      const pending = pendingById.get(`pin:${k}`);
      if (pending && pending.updated_at >= Number(srv.updated_at || 0)) continue;
      const local = existingPins.get(k);
      if (local && local.updated_at >= Number(srv.updated_at || 0)) continue;
      mergedPins.push({
        key: k,
        lesson_uid: srv.lesson_uid,
        token_s: Number(srv.token_s),
        word: srv.word || "",
        translation: srv.translation || "",
        updated_at: Number(srv.updated_at || 0),
        deleted: Boolean(srv.deleted),
      });
    }
    if (mergedPins.length) {
      await putInlinePins(mergedPins);
    }
  }

  return { lessonsChanged, coversChanged, mergedTerms, mergedPins };
}

export async function runBidirectionalSync(config: SyncConfig): Promise<SyncDeltaResult> {
  const queued = await getOutbox();
  let pushed = 0;

  if (queued.length) {
    const progress = queued.filter((q) => q.kind === "progress").map((q) => q.payload);
    const terms = queued.filter((q) => q.kind === "term").map((q) => q.payload);
    const inline_pins = queued.filter((q) => q.kind === "pin").map((q) => q.payload);

    await apiRequest(config, "/api/sync/push", {
      method: "POST",
      body: JSON.stringify({ progress, terms, inline_pins }),
    });
    await clearFlushedOutbox(queued);
    pushed = queued.length;
  }

  const sinceRev = await getMeta<number>("sinceRev", 0);
  const remaining = await getOutbox();
  const route = sinceRev === 0 ? "/api/sync/bootstrap" : `/api/sync/pull?since_rev=${sinceRev}`;
  const pulled = await apiRequest<{
    rev: number;
    lessons: ServerLessonSummary[];
    covers?: MobileCoverRecord[];
    terms: ServerTerm[];
    inline_pins: ServerPin[];
  }>(config, route);

  const pulledChanges =
    (pulled.lessons?.length || 0) +
    (pulled.covers?.length || 0) +
    (pulled.terms?.length || 0) +
    (pulled.inline_pins?.length || 0);

  let delta = {
    lessonsChanged: false,
    coversChanged: false,
    mergedTerms: [] as MobileTermRecord[],
    mergedPins: [] as MobileInlinePinRecord[],
  };
  if (pulledChanges > 0) {
    delta = await mergeServerDelta(
      config,
      pulled.lessons || [],
      pulled.covers || [],
      pulled.terms || [],
      pulled.inline_pins || [],
      remaining,
    );
  }

  const nextRev = Math.max(sinceRev, Number(pulled.rev || 0));
  await setMeta("sinceRev", nextRev);
  await setMeta("lastSyncedAt", Date.now());

  return {
    rev: nextRev,
    pushed,
    pulledChanges,
    remainingOutbox: remaining.length,
    ...delta,
  };
}

const AUDIO_CACHE_NAME = "milah-mobile-audio-v1";
const AUDIO_CACHE_MAX_ENTRIES = 8;

function audioCacheKey(uid: string): string {
  return `${window.location.origin}/__milah_audio_cache__/${encodeURIComponent(uid)}`;
}

async function openAudioCache(): Promise<Cache | null> {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(AUDIO_CACHE_NAME);
  } catch {
    return null;
  }
}

export async function getCachedLessonAudio(uid: string): Promise<Blob | null> {
  const cache = await openAudioCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(audioCacheKey(uid));
    if (!hit) return null;
    const contentType = hit.headers.get("content-type") || "";
    if (!contentType.startsWith("audio/")) return null;
    return await hit.blob();
  } catch {
    return null;
  }
}

export async function fetchAndCacheLessonAudio(
  config: SyncConfig,
  uid: string,
  signal?: AbortSignal,
): Promise<{ status: "ok"; blob: Blob } | { status: "not_found" }> {
  const url = `${config.url.replace(/\/+$/, "")}/api/sync/audio/${encodeURIComponent(uid)}`;
  const response = await fetch(url, {
    signal,
    headers: { authorization: `Bearer ${config.token}` },
  });
  if (response.status === 404) {
    return { status: "not_found" };
  }
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.startsWith("audio/")) {
    throw new Error(`Recording unavailable (${response.status})`);
  }
  const blob = await response.blob();
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  // Best-effort local Cache Storage with simple LRU cap for instant repeat & offline playback
  void (async () => {
    const cache = await openAudioCache();
    if (!cache) return;
    try {
      const key = audioCacheKey(uid);
      // Re-insert so this uid is newest in Cache Storage insertion order
      await cache.delete(key);
      await cache.put(
        key,
        new Response(blob, {
          headers: {
            "content-type": contentType,
            "content-length": String(blob.size),
          },
        }),
      );
      const keys = await cache.keys();
      if (keys.length > AUDIO_CACHE_MAX_ENTRIES) {
        const excess = keys.slice(0, keys.length - AUDIO_CACHE_MAX_ENTRIES);
        await Promise.all(excess.map((req) => cache.delete(req)));
      }
    } catch {
      // Ignore quota errors; playback still works from the in-memory blob URL.
    }
  })();
  return { status: "ok", blob };
}
