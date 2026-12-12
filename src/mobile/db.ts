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
  font: "literata",
  fontSize: 19,
  lineSpacing: "comfortable",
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

export async function loadReaderPrefs(): Promise<ReaderPrefs> {
  const saved = await getMeta<Partial<ReaderPrefs>>("readerPrefs", {});
  return { ...DEFAULT_READER_PREFS, ...saved };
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
