import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { isBook } from "../../lib/playlists";
import { formatDuration } from "../../lib/store";
import type { PageRange } from "../../lib/tokenize";
import type { Lesson, LessonSummary, Playlist, Token } from "../../lib/types";

export interface ReaderBookmark {
  id: string;
  token: number;
  time: number;
  excerpt: string;
  createdAt: number;
}

export function bookmarkSettingKey(lessonId: number): string {
  return `reader_bookmarks_${lessonId}`;
}

export function readLessonBookmarks(raw: string | undefined): ReaderBookmark[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is ReaderBookmark =>
        !!x &&
        typeof x.id === "string" &&
        typeof x.token === "number" &&
        typeof x.time === "number" &&
        typeof x.excerpt === "string",
    );
  } catch {
    return [];
  }
}

export interface ContentSection {
  id: string;
  label: string;
  kind: "part" | "chapter" | "section";
  lessonId?: number;
  tokenIndex?: number;
  pageIndex?: number;
}

const PART_HEADING_RE = /^(?:part(?:e)?\s+[\divxlc]+|section\s+[\divxlc]+|book\s+[\divxlc]+|partie\s+[\divxlc]+|第[一二三四五六七八九十百\d]+[部卷篇])/i;
const CHAPTER_LINE_RE = /^(?:#{1,3}\s+.+|(?:chapter|cap[ií]tulo|chapitre|kapitel|parte|part)\s+[\divxlc]+.*|\d{1,2}\.\s+[A-ZÁÉÍÓÚÑÀ-ÖØ-Þ].{2,68}|第[一二三四五六七八九十百\d]+[章回节].*)$/i;

/** Extract real section headings from standalone lesson text, or fall back to page sections. */
export function extractLessonSections(text: string, tokens: Token[], pages: PageRange[]): ContentSection[] {
  const headings: ContentSection[] = [];
  const paragraphs = text.split(/\n{2,}/);
  let charPos = 0;
  let tokenCursor = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const raw = paragraphs[pIdx];
    const trimmed = raw.trim();
    const startOffset = text.indexOf(raw, charPos);
    charPos = startOffset >= 0 ? startOffset + raw.length : charPos + raw.length;
    if (!trimmed || trimmed.length > 84) continue;
    const isShortHeading =
      CHAPTER_LINE_RE.test(trimmed) ||
      (trimmed.length <= 54 && !/[.!?。！？;:,]$/.test(trimmed) && trimmed.split(/\s+/).length <= 8 && paragraphs.length > 4 && pIdx > 0);
    if (!isShortHeading) continue;

    while (tokenCursor < tokens.length && tokens[tokenCursor].s < startOffset) tokenCursor++;
    let tokIdx = tokenCursor;
    while (tokIdx < tokens.length && !tokens[tokIdx].w) tokIdx++;
    if (tokIdx >= tokens.length) continue;

    const cleanLabel = trimmed.replace(/^#{1,3}\s+/, "");
    headings.push({
      id: `sec-${tokIdx}`,
      label: cleanLabel,
      kind: PART_HEADING_RE.test(cleanLabel) ? "part" : "section",
      tokenIndex: tokIdx,
    });
  }

  if (headings.length >= 2) return headings;

  return pages.map((range, idx) => {
    const words: string[] = [];
    for (let i = range.start; i < range.end && words.length < 5; i++) {
      if (tokens[i]?.w) words.push(tokens[i].t);
    }
    const snippet = words.join(" ").trim();
    return {
      id: `page-${idx}`,
      label: snippet ? `${idx + 1}. ${snippet}` : t(`Page ${idx + 1}`, `Page ${idx + 1}`),
      kind: "section",
      tokenIndex: range.start,
      pageIndex: idx,
    };
  });
}

export function ReaderContentsSidebar({
  open,
  overlay,
  tab,
  onTabChange,
  lesson,
  pl,
  tokens,
  pages,
  currentPage,
  bookmarks,
  onSelectLesson,
  onJumpToken,
  onJumpBookmark,
  onRemoveBookmark,
  onClose,
}: {
  open: boolean;
  overlay: boolean;
  tab: "chapters" | "bookmarks";
  onTabChange(tab: "chapters" | "bookmarks"): void;
  lesson: Lesson;
  pl: Playlist | null;
  tokens: Token[];
  pages: PageRange[];
  currentPage: number;
  bookmarks: ReaderBookmark[];
  onSelectLesson(lessonId: number): void;
  onJumpToken(tokenIndex: number, pageIndex?: number): void;
  onJumpBookmark(bm: ReaderBookmark): void;
  onRemoveBookmark(id: string): void;
  onClose(): void;
}) {
  const [playlistLessons, setPlaylistLessons] = useState<LessonSummary[]>([]);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!pl) {
      setPlaylistLessons([]);
      return;
    }
    let alive = true;
    void api()
      .lessonsList(lesson.lang)
      .then((all) => {
        if (!alive) return;
        const byId = new Map(all.map((l) => [l.id, l]));
        const ordered = pl.lessons.map((id) => byId.get(id)).filter((x): x is LessonSummary => !!x);
        setPlaylistLessons(ordered);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pl, lesson.lang]);

  const sections = useMemo<ContentSection[]>(() => {
    if (pl && playlistLessons.length > 0) {
      return playlistLessons.map((item) => ({
        id: `lesson-${item.id}`,
        label: item.title,
        kind: PART_HEADING_RE.test(item.title) ? "part" : "chapter",
        lessonId: item.id,
      }));
    }
    return extractLessonSections(lesson.text, tokens, pages);
  }, [pl, playlistLessons, lesson.text, tokens, pages]);

  useEffect(() => {
    if (open && activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [open, lesson.id, tab]);

  if (!open) return null;

  const heading =
    tab === "bookmarks"
      ? t("Signets", "Bookmarks")
      : pl && !isBook(pl)
        ? pl.name
        : t("Chapitres", "Chapters");

  const activeSectionId = (() => {
    if (pl && playlistLessons.length > 0) return `lesson-${lesson.id}`;
    const currentTok = pages[currentPage]?.start ?? 0;
    let match = sections[0]?.id;
    for (const s of sections) {
      if (s.pageIndex !== undefined && s.pageIndex === currentPage) return s.id;
      if (s.tokenIndex !== undefined && s.tokenIndex <= currentTok) match = s.id;
    }
    return match;
  })();

  return (
    <>
      {overlay && <div className="er-contents-backdrop" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`er-contents${overlay ? " overlay" : ""}`}
        aria-label={heading}
      >
        <div className="er-contents-head">
          <span className="er-contents-title">{heading}</span>
          {bookmarks.length > 0 && (
            <button
              type="button"
              className="er-contents-switch"
              onClick={() => onTabChange(tab === "chapters" ? "bookmarks" : "chapters")}
              title={tab === "chapters" ? t("Voir les signets", "View bookmarks") : t("Voir les chapitres", "View chapters")}
            >
              {tab === "chapters" ? `${t("Signets", "Bookmarks")} (${bookmarks.length})` : t("Chapitres", "Chapters")}
            </button>
          )}
        </div>

        <nav className="er-contents-list" aria-label={heading}>
          {tab === "bookmarks" ? (
            bookmarks.length === 0 ? (
              <p className="er-contents-empty">
                {t("Aucun signet dans cette leçon.", "No bookmarks yet. Tap the bookmark icon in the player to save a moment.")}
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div key={bm.id} className="er-bookmark-row">
                  <button
                    type="button"
                    className="er-contents-item er-bookmark-btn"
                    onClick={() => {
                      onJumpBookmark(bm);
                      if (overlay) onClose();
                    }}
                  >
                    <span className="er-bookmark-excerpt">{bm.excerpt || t("Passage enregistré", "Saved passage")}</span>
                    {bm.time > 0 && <span className="er-bookmark-time num">{formatDuration(bm.time)}</span>}
                  </button>
                  <button
                    type="button"
                    className="er-bookmark-del"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label={t("Supprimer le signet", "Remove bookmark")}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              ))
            )
          ) : (
            sections.map((sec) => {
              const active = sec.id === activeSectionId;
              return (
                <button
                  key={sec.id}
                  ref={active ? activeRef : undefined}
                  type="button"
                  className={`er-contents-item${active ? " active" : ""}${sec.kind === "part" ? " part" : ""}`}
                  aria-current={active ? "true" : undefined}
                  title={sec.label}
                  onClick={() => {
                    if (sec.lessonId !== undefined) {
                      if (sec.lessonId !== lesson.id) onSelectLesson(sec.lessonId);
                    } else if (sec.tokenIndex !== undefined) {
                      onJumpToken(sec.tokenIndex, sec.pageIndex);
                    }
                    if (overlay) onClose();
                  }}
                >
                  {sec.label}
                </button>
              );
            })
          )}
        </nav>
      </aside>
    </>
  );
}
