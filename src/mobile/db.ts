import { playbackRates } from "../lib/reading";
import type {
  MobileCoverRecord,
  MobileInlinePinRecord,
  MobileLessonRecord,
  MobileTermRecord,
  OutboxItem,
  ReaderPrefs,
  SyncConfig,
} from "./types";

const DB_NAME = "milah-mobile-v1";
const DB_VERSION = 2;

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  theme: "auto",
  layout: "scroll",
  font: "inter",
  fontSize: 17,
  lineSpacing: "comfortable",
  textAlign: "left",
  wordStyle: "line",
  lanternStyle: "read-along",
  dimmedUnderlines: true,
  highlightParagraph: false,
  playbackRate: 1,
  autoFollow: true,
  showInlineTranslations: true,
  showWordSheet: true,
  clickKnownCycle: true,
  highlightWords: true,
  showPinyin: true,
};

export function termKey(lang: string, term: string): string {
  return `${lang}\0${term}`;
}

export function pinKey(lessonUid: string, tokenS: number): string {
  return `${lessonUid}\0${tokenS}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("lessons")) {
        db.createObjectStore("lessons", { keyPath: "uid" });
      }
      if (!db.objectStoreNames.contains("terms")) {
        db.createObjectStore("terms", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("inlinePins")) {
        db.createObjectStore("inlinePins", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("covers")) {
        db.createObjectStore("covers", { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
  return dbPromise;
}

function txPromise<T>(tx: IDBTransaction, value: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(value());
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request error"));
  });
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted) {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore unsupported environments
  }
  return false;
}

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const db = await openDb();
  const tx = db.transaction("meta", "readonly");
  const row = await reqPromise(tx.objectStore("meta").get(key));
  return row ? (row.value as T) : fallback;
}

export async function setMeta<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("meta", "readwrite");
  tx.objectStore("meta").put({ key, value });
  await txPromise(tx, () => undefined);
}

export async function loadSyncConfig(): Promise<SyncConfig | null> {
  return getMeta<SyncConfig | null>("syncConfig", null);
}

export async function saveSyncConfig(config: SyncConfig): Promise<void> {
  await setMeta("syncConfig", config);
}

export function normalizeReaderPrefs(raw?: Partial<ReaderPrefs> & Record<string, unknown>): ReaderPrefs {
  const saved = raw ?? {};
  const rawTheme = saved.theme as string | undefined;
  const theme: ReaderPrefs["theme"] =
    rawTheme === "sepia"
      ? "paper"
      : rawTheme === "auto" || rawTheme === "light" || rawTheme === "paper" || rawTheme === "dark"
        ? rawTheme
        : DEFAULT_READER_PREFS.theme;
  const rawSpacing = saved.lineSpacing as string | undefined;
  const lineSpacing: ReaderPrefs["lineSpacing"] =
    rawSpacing === "relaxed"
      ? "airy"
      : rawSpacing === "compact" || rawSpacing === "comfortable" || rawSpacing === "airy"
        ? rawSpacing
        : DEFAULT_READER_PREFS.lineSpacing;
  const rawWordStyle = saved.wordStyle as string | undefined;
  const legacyHighlight = typeof saved.highlightWords === "boolean" ? saved.highlightWords : true;
  const wordStyle: ReaderPrefs["wordStyle"] =
    rawWordStyle === "text" || rawWordStyle === "line" || rawWordStyle === "tint" || rawWordStyle === "off"
      ? rawWordStyle
      : legacyHighlight
        ? DEFAULT_READER_PREFS.wordStyle
        : "off";
  const rawLantern = saved.lanternStyle as string | undefined;
  const lanternStyle: ReaderPrefs["lanternStyle"] =
    rawLantern === "read-along" || rawLantern === "highlight" || rawLantern === "underline"
      ? rawLantern
      : DEFAULT_READER_PREFS.lanternStyle;
  const rawFont = saved.font as string | undefined;
  const font: ReaderPrefs["font"] =
    rawFont === "inter" || rawFont === "literata" || rawFont === "newsreader" || rawFont === "system"
      ? rawFont
      : DEFAULT_READER_PREFS.font;
  const fontSize = Math.min(28, Math.max(13, Number(saved.fontSize) || DEFAULT_READER_PREFS.fontSize));
  const validRates = playbackRates(true).map(Number);
  const rawRate = Number(saved.playbackRate);
  const playbackRate = Number.isFinite(rawRate) && rawRate > 0
    ? validRates.reduce((best, r) => (Math.abs(r - rawRate) < Math.abs(best - rawRate) ? r : best), DEFAULT_READER_PREFS.playbackRate)
    : DEFAULT_READER_PREFS.playbackRate;
  const textAlign: ReaderPrefs["textAlign"] = saved.textAlign === "justify" ? "justify" : "left";

  return {
    ...DEFAULT_READER_PREFS,
    ...saved,
    theme,
    lineSpacing,
    font,
    fontSize,
    textAlign,
    wordStyle,
    lanternStyle,
    playbackRate,
    highlightWords: wordStyle !== "off",
  };
}

export async function loadReaderPrefs(): Promise<ReaderPrefs> {
  const saved = await getMeta<Partial<ReaderPrefs> & Record<string, unknown>>("readerPrefs", {});
  return normalizeReaderPrefs(saved);
}

export async function saveReaderPrefs(prefs: ReaderPrefs): Promise<void> {
  await setMeta("readerPrefs", prefs);
}

export async function getAllLessons(): Promise<MobileLessonRecord[]> {
  const db = await openDb();
  const tx = db.transaction("lessons", "readonly");
  const rows = (await reqPromise(tx.objectStore("lessons").getAll())) as MobileLessonRecord[];
  return rows.sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0) || a.title.localeCompare(b.title));
}

export async function getLesson(uid: string): Promise<MobileLessonRecord | null> {
  const db = await openDb();
  const tx = db.transaction("lessons", "readonly");
  const row = await reqPromise(tx.objectStore("lessons").get(uid));
  return (row as MobileLessonRecord) ?? null;
}

export async function putLessons(lessons: MobileLessonRecord[]): Promise<void> {
  if (!lessons.length) return;
  const db = await openDb();
  const tx = db.transaction("lessons", "readwrite");
  const store = tx.objectStore("lessons");
  for (const lesson of lessons) store.put(lesson);
  await txPromise(tx, () => undefined);
}

export async function deleteLessons(uids: string[]): Promise<void> {
  if (!uids.length) return;
  const db = await openDb();
  const tx = db.transaction("lessons", "readwrite");
  const store = tx.objectStore("lessons");
  for (const uid of uids) store.delete(uid);
  await txPromise(tx, () => undefined);
}

export async function getAllCovers(): Promise<MobileCoverRecord[]> {
  const db = await openDb();
  const tx = db.transaction("covers", "readonly");
  return (await reqPromise(tx.objectStore("covers").getAll())) as MobileCoverRecord[];
}

export async function putCovers(covers: MobileCoverRecord[]): Promise<void> {
  if (!covers.length) return;
  const db = await openDb();
  const tx = db.transaction("covers", "readwrite");
  const store = tx.objectStore("covers");
  for (const cover of covers) store.put(cover);
  await txPromise(tx, () => undefined);
}

export async function getAllTerms(): Promise<MobileTermRecord[]> {
  const db = await openDb();
  const tx = db.transaction("terms", "readonly");
  return (await reqPromise(tx.objectStore("terms").getAll())) as MobileTermRecord[];
}

export async function putTerms(terms: MobileTermRecord[]): Promise<void> {
  if (!terms.length) return;
  const db = await openDb();
  const tx = db.transaction("terms", "readwrite");
  const store = tx.objectStore("terms");
  for (const term of terms) store.put(term);
  await txPromise(tx, () => undefined);
}

export async function getAllInlinePins(): Promise<MobileInlinePinRecord[]> {
  const db = await openDb();
  const tx = db.transaction("inlinePins", "readonly");
  return (await reqPromise(tx.objectStore("inlinePins").getAll())) as MobileInlinePinRecord[];
}

export async function putInlinePins(pins: MobileInlinePinRecord[]): Promise<void> {
  if (!pins.length) return;
  const db = await openDb();
  const tx = db.transaction("inlinePins", "readwrite");
  const store = tx.objectStore("inlinePins");
  for (const pin of pins) store.put(pin);
  await txPromise(tx, () => undefined);
}

export async function getOutbox(): Promise<OutboxItem[]> {
  const db = await openDb();
  const tx = db.transaction("outbox", "readonly");
  const items = (await reqPromise(tx.objectStore("outbox").getAll())) as OutboxItem[];
  return items.sort((a, b) => a.updated_at - b.updated_at);
}

export async function enqueueOutbox(item: OutboxItem): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").put(item);
  await txPromise(tx, () => undefined);
}

/** Write multiple outbox mutations in a single IndexedDB transaction (e.g. Finish Chapter). */
export async function enqueueOutboxBatch(items: OutboxItem[]): Promise<void> {
  if (!items.length) return;
  const db = await openDb();
  const tx = db.transaction("outbox", "readwrite");
  const store = tx.objectStore("outbox");
  for (const item of items) store.put(item);
  await txPromise(tx, () => undefined);
}

/**
 * Remove only outbox entries whose updated_at has not been superseded by a newer local tap.
 */
export async function clearFlushedOutbox(sent: OutboxItem[]): Promise<void> {
  if (!sent.length) return;
  const db = await openDb();
  const tx = db.transaction("outbox", "readwrite");
  const store = tx.objectStore("outbox");
  for (const item of sent) {
    const current = (await reqPromise(store.get(item.id))) as OutboxItem | undefined;
    if (current && current.updated_at <= item.updated_at) {
      store.delete(item.id);
    }
  }
  await txPromise(tx, () => undefined);
}

export async function clearAllMobileData(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["lessons", "terms", "inlinePins", "outbox", "meta"], "readwrite");
  tx.objectStore("lessons").clear();
  tx.objectStore("terms").clear();
  tx.objectStore("inlinePins").clear();
  tx.objectStore("outbox").clear();
  tx.objectStore("meta").delete("sinceRev");
  tx.objectStore("meta").delete("lastSyncedAt");
  await txPromise(tx, () => undefined);
}
