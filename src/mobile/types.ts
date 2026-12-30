import type { LangCode, Token } from "../lib/types";

export interface MobileGloss {
  /** Compact contextual translation gloss */
  g: string;
  /** Optional contextual reading (e.g. Mandarin pinyin) */
  r?: string;
  /** Cache provenance from Mac (AI preload/context/tutor always overrides offline dict) */
  src?: "preload" | "context" | "tutor" | "dict";
}

export interface MobileCoverRecord {
  key: string;
  data: string;
  rev: number;
}

export interface MobileLessonRecord {
  uid: string;
  lang: LangCode | string;
  title: string;
  collection: string;
  kind: string;
  cover_data: string | null;
  cover_key?: string | null;
  preloaded_count?: number;
  word_count: number;
  page: number;
  anchor: number;
  completed: boolean;
  opened_at: number;
  progress_updated_at: number;
  content_updated_at: number;
  rev: number;
  duration?: number;
  has_audio?: boolean;
  /** Full content fields present once lesson is cached offline */
  downloaded: boolean;
  text?: string;
  tokens_json?: string;
  glosses?: Record<number, MobileGloss>;
  timings?: string | null;
}

export interface MobileTermRecord {
  key: string; // `${lang}\0${term}`
  lang: string;
  term: string;
  status: number; // 0 = deleted/New, 1..3 = Learning, 4 = Known, 5 = Ignored
  translation: string;
  note: string;
  lemma: string;
  context: string;
  updated_at: number;
  deleted: boolean;
}

export interface MobileInlinePinRecord {
  key: string; // `${lesson_uid}\0${token_s}`
  lesson_uid: string;
  token_s: number;
  word: string;
  translation: string;
  updated_at: number;
  deleted: boolean;
}

export type OutboxItem =
  | {
      id: string; // `progress:${lesson_uid}`
      kind: "progress";
      updated_at: number;
      payload: {
        lesson_uid: string;
        page: number;
        anchor: number;
        completed: boolean;
        opened_at: number;
        progress_updated_at: number;
      };
    }
  | {
      id: string; // `term:${lang}\0${term}`
      kind: "term";
      updated_at: number;
      payload: {
        lang: string;
        term: string;
        status: number;
        translation: string;
        note: string;
        lemma: string;
        context: string;
        updated_at: number;
        deleted: number;
      };
    }
  | {
      id: string; // `pin:${lesson_uid}\0${token_s}`
      kind: "pin";
      updated_at: number;
      payload: {
        lesson_uid: string;
        token_s: number;
        word: string;
        translation: string;
        updated_at: number;
        deleted: number;
      };
    };

export type PaperTheme = "auto" | "light" | "paper" | "dark";
export type ResolvedPaperTheme = "light" | "paper" | "dark";
export type ReaderFontId = "inter" | "literata" | "newsreader" | "system";
export type LineSpacingPreset = "compact" | "comfortable" | "airy";
export type ReaderLayoutMode = "scroll" | "pages";
export type MobileWordStyle = "text" | "line" | "tint" | "off";
export type MobileLanternStyle = "read-along" | "highlight" | "underline";
export type MobileTextAlign = "left" | "justify";

export interface ReaderPrefs {
  theme: PaperTheme;
  layout: ReaderLayoutMode;
  font: ReaderFontId;
  fontSize: number;
  lineSpacing: LineSpacingPreset;
  textAlign: MobileTextAlign;
  wordStyle: MobileWordStyle;
  lanternStyle: MobileLanternStyle;
  dimmedUnderlines: boolean;
  highlightParagraph: boolean;
  playbackRate: number;
  autoFollow: boolean;
  showInlineTranslations: boolean;
  showWordSheet: boolean;
  clickKnownCycle: boolean;
  /** Legacy boolean kept synced with wordStyle !== "off" for backwards compatibility */
  highlightWords: boolean;
  showPinyin: boolean;
}

export interface SyncConfig {
  url: string;
  token: string;
}

export interface SyncStatusState {
  phase: "idle" | "syncing" | "offline" | "error" | "unconfigured";
  pendingCount: number;
  lastSyncedAt: number | null;
  error: string | null;
  persistedStorage: boolean | null;
}

export type DecodedTokens = Token[];
