import { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Glass,
  GlassSystemProvider,
  IconButton,
  SearchField,
  SegmentedControl,
} from "open-glass-ui";
import {
  ArrowDownUp,
  ArrowLeft,
  BookOpen,
  LayoutGrid,
  List,
  Layers,
  ListMusic,
  Moon,
  Plus,
  Sparkles,
  Sun,
  TrendingUp,
} from "lucide-react";
import { normalize } from "../../lib/tokenize";
import {
  AudioPlayButton,
  CoverArtwork,
  DisplaySettingsPopover,
  LangDropdown,
  QuickImportSheet,
  ReaderPageControls,
  SecondaryScreens,
  WordLookupCard,
} from "./ProtoPrimitives";
import { kindLabel, type ProtoData, type ProtoScreen } from "./useProtoData";

const NAV_ITEMS: { id: ProtoScreen; label: string; icon: typeof BookOpen; shortcut: string }[] = [
  { id: "library", label: "Library", icon: BookOpen, shortcut: "⌘1" },
  { id: "playlists", label: "Playlists", icon: ListMusic, shortcut: "⌘2" },
  { id: "reader", label: "Reader", icon: LayoutGrid, shortcut: "⌘3" },
  { id: "vocab", label: "Vocabulary", icon: Sparkles, shortcut: "⌘4" },
  { id: "training", label: "Training", icon: Layers, shortcut: "⌘5" },
  { id: "progress", label: "Progress", icon: TrendingUp, shortcut: "⌘6" },
];

export function WorkbenchPrototype({ data }: { data: ProtoData }) {
  const [importOpen, setImportOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [selectedRowId, setSelectedRowId] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<"title" | "words" | "new_pct">("title");
  const [sortAsc, setSortAsc] = useState(true);
  const [splitWidth, setSplitWidth] = useState(328);
  const draggingRef = useRef(false);

  const sortedLessons = useMemo(() => {
    const arr = [...data.filteredLessons];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "title") cmp = a.title.localeCompare(b.title);
      else if (sortBy === "words") cmp = a.word_count - b.word_count;
      else cmp = a.new_pct - b.new_pct;
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [data.filteredLessons, sortBy, sortAsc]);

  const inspectedLesson = useMemo(() => {
    return sortedLessons.find((l) => l.id === selectedRowId) ?? sortedLessons[0] ?? null;
  }, [sortedLessons, selectedRowId]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const next = Math.max(256, Math.min(460, window.innerWidth - e.clientX));
      setSplitWidth(next);
    };
    const onUp = () => {
      draggingRef.current = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  // Keyboard table row navigation (Up/Down/Enter)
  const onTableKeyDown = (e: React.KeyboardEvent) => {
    if (!sortedLessons.length) return;
    const idx = sortedLessons.findIndex((l) => l.id === (inspectedLesson?.id ?? -1));
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = sortedLessons[Math.min(sortedLessons.length - 1, idx + 1)];
      if (next) setSelectedRowId(next.id);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = sortedLessons[Math.max(0, idx - 1)];
      if (prev) setSelectedRowId(prev.id);
    } else if (e.key === "Enter" && inspectedLesson) {
      e.preventDefault();
      void data.openLesson(inspectedLesson.id);
    }
  };

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortAsc((v) => !v);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  };

  return (
    <GlassSystemProvider
      renderer="css"
      motion={data.reduceTransparency ? "off" : "system"}
      toasts={false}
      theme={{
        appearance: data.appearance,
        theme: { preset: "neutral", contrast: "high", glass: "frosted" },
      }}
    >
      <div className="proto-root" data-appearance={data.appearance} style={{ display: "flex" }}>
        {/* Full-height Edge-to-Edge Finder/Linear Liquid Glass Sidebar */}
        <Glass
          as="aside"
          material="frosted"
          className="proto-glass-panel proto-workbench-sidebar"
          style={{
            width: 204,
            borderRadius: 0,
            display: "flex",
            flexDirection: "column",
            padding: "52px 8px 10px",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1 }}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = data.screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => data.setScreen(item.id)}
                  className="proto-press"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "6px 9px",
                    borderRadius: 7,
                    border: "none",
                    background: active ? "var(--proto-accent-soft)" : "transparent",
                    color: active ? "var(--proto-accent)" : "var(--proto-fg)",
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <Icon size={15} strokeWidth={1.5} />
                    <span>{item.label}</span>
                  </span>
                  <span className="proto-num" style={{ fontSize: 10.5, color: "var(--proto-fg-subtle)" }}>
                    {item.shortcut}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            style={{
              borderTop: "1px solid var(--proto-hairline)",
              paddingTop: 8,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <LangDropdown data={data} compact placement="start" />
            <IconButton
              variant="quiet"
              size="small"
              aria-label="Toggle theme"
              onClick={() => void data.toggleAppearance()}
            >
              {data.appearance === "dark" ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
            </IconButton>
          </div>
        </Glass>

        {/* Main Studio Workspace */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          {/* Compact 44px Liquid Glass Toolbar */}
          <Glass
            as="nav"
            material="regular"
            className="proto-glass-panel proto-workbench-nav"
            style={{
              height: 44,
              padding: "0 14px",
              borderRadius: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexShrink: 0,
            }}
          >
            {data.screen === "reader" ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Button
                    variant="quiet"
                    size="small"
                    leadingIcon={<ArrowLeft size={13} strokeWidth={1.5} />}
                    onClick={() => data.setScreen("library")}
                  >
                    Index
                  </Button>
                  <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {data.opened?.lesson.title}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {data.opened && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <AudioPlayButton data={data} />
                      <input
                        type="range"
                        min={0}
                        max={Math.max(60, data.opened.lesson.duration || 180)}
                        value={Math.round(data.audioPos)}
                        onChange={(e) => data.setAudioPos(Number(e.currentTarget.value))}
                        aria-label="Playback position"
                        style={{ width: 92, accentColor: "var(--proto-accent)", height: 3 }}
                      />
                      <span className="proto-num" style={{ fontSize: 11, color: "var(--proto-fg-muted)" }}>
                        {data.formatDuration(data.audioPos)}
                      </span>
                    </div>
                  )}
                  <ReaderPageControls data={data} />
                  <DisplaySettingsPopover data={data} placement="end" />
                </div>
              </>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                  <div style={{ width: 220 }}>
                    <SearchField
                      label="Filter"
                      placeholder="Filter by title or tag…"
                      value={data.searchQuery}
                      onValueChange={data.setSearchQuery}
                    />
                  </div>
                  {data.screen === "library" && (
                    <SegmentedControl
                      aria-label="Layout view"
                      value={viewMode}
                      onValueChange={(v) => setViewMode(v as "table" | "grid")}
                      items={[
                        { value: "table", label: "List", icon: <List size={13} strokeWidth={1.5} /> },
                        { value: "grid", label: "Grid", icon: <LayoutGrid size={13} strokeWidth={1.5} /> },
                      ]}
                    />
                  )}
                </div>
                <Button
                  variant="primary"
                  size="small"
                  leadingIcon={<Plus size={13} strokeWidth={1.75} />}
                  onClick={() => setImportOpen(true)}
                >
                  Import
                </Button>
              </>
            )}
          </Glass>

          {/* Resizable Split Content */}
          <div style={{ flex: 1, minHeight: 0, display: "flex", background: "var(--proto-canvas)" }}>
            {data.screen === "reader" ? (
              <>
                <div className="proto-scroll" style={{ flex: 1, padding: "24px 28px 72px", display: "flex", flexDirection: "column" }}>
                  <article
                    dir={data.isRtl ? "rtl" : "ltr"}
                    style={{ maxWidth: "66ch", width: "100%", margin: "0 auto", flex: 1 }}
                  >
                    <h1 style={{ margin: "0 0 18px", fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em" }}>
                      {data.opened?.lesson.title}
                    </h1>
                    <div
                      style={{
                        fontFamily: data.readerFont.stack,
                        fontSize: Math.min(24, data.fontSize),
                        lineHeight: data.lineHeight,
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {data.visibleTokens.map((tok, i) => {
                        if (!tok.w) return <span key={i}>{tok.t}</span>;
                        const key = tok.k || normalize(tok.t, data.activeLang);
                        const status = data.opened?.terms[key]?.status ?? 0;
                        const selected = data.selectedWord?.key === key && data.selectedWord?.token.s === tok.s;
                        return (
                          <span
                            key={`${tok.s}-${i}`}
                            className="proto-tok-word"
                            data-status={status}
                            data-selected={selected ? "true" : "false"}
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              void data.selectWord(tok, {
                                left: r.left,
                                top: r.top,
                                right: r.right,
                                bottom: r.bottom,
                                width: r.width,
                                height: r.height,
                              });
                            }}
                          >
                            {data.displayText(tok.t)}
                          </span>
                        );
                      })}
                    </div>
                  </article>

                  {/* Shortcut status bar */}
                  <div
                    style={{
                      marginTop: 28,
                      paddingTop: 10,
                      borderTop: "1px solid var(--proto-hairline)",
                      display: "flex",
                      justifyContent: "center",
                      gap: 16,
                      fontSize: 11.5,
                      color: "var(--proto-fg-subtle)",
                    }}
                  >
                    <span>←/→ Page</span>
                    <span>1–4 Vocabulary stage</span>
                    <span>Space Audio</span>
                  </div>
                </div>

                {/* Pointer-draggable Split Divider */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize inspector pane"
                  onPointerDown={() => {
                    draggingRef.current = true;
                    document.body.style.cursor = "col-resize";
                  }}
                  style={{
                    width: 5,
                    cursor: "col-resize",
                    background: "transparent",
                    borderInlineStart: "1px solid var(--proto-hairline)",
                    flexShrink: 0,
                  }}
                />

                {/* Docked Word Inspector */}
                <aside
                  className="proto-scroll"
                  style={{
                    width: splitWidth,
                    flexShrink: 0,
                    background: "var(--proto-bg)",
                    paddingBottom: 68,
                  }}
                >
                  <div
                    style={{
                      padding: "10px 14px",
                      borderBottom: "1px solid var(--proto-hairline)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: "var(--proto-fg-muted)",
                    }}
                  >
                    Inspector
                  </div>
                  {data.selectedWord ? (
                    <WordLookupCard data={data} floating={false} />
                  ) : (
                    <div style={{ padding: 16, fontSize: 12.5, color: "var(--proto-fg-muted)", lineHeight: 1.5 }}>
                      Select any highlighted or known word in the text to inspect dictionary glosses, pronunciation, and tracking stage.
                    </div>
                  )}
                </aside>
              </>
            ) : data.screen === "library" ? (
              <>
                <div
                  className="proto-scroll proto-enter"
                  tabIndex={0}
                  onKeyDown={onTableKeyDown}
                  style={{ flex: 1, outline: "none", paddingBottom: 68 }}
                >
                  {viewMode === "table" ? (
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                      <thead style={{ position: "sticky", top: 0, background: "var(--proto-canvas)", zIndex: 2 }}>
                        <tr style={{ borderBottom: "1px solid var(--proto-hairline)", color: "var(--proto-fg-muted)", textAlign: "left" }}>
                          <th style={{ padding: "8px 14px", fontWeight: 500, cursor: "pointer" }} onClick={() => toggleSort("title")}>
                            Title <ArrowDownUp size={11} style={{ verticalAlign: "middle", opacity: 0.6 }} />
                          </th>
                          <th style={{ padding: "8px 10px", fontWeight: 500 }}>Kind</th>
                          <th style={{ padding: "8px 10px", fontWeight: 500, cursor: "pointer", textAlign: "right" }} onClick={() => toggleSort("words")}>
                            Words
                          </th>
                          <th style={{ padding: "8px 10px", fontWeight: 500, cursor: "pointer", textAlign: "right" }} onClick={() => toggleSort("new_pct")}>
                            New
                          </th>
                          <th style={{ padding: "8px 14px", fontWeight: 500, textAlign: "right" }}>Progress</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedLessons.map((lesson) => {
                          const selected = inspectedLesson?.id === lesson.id;
                          return (
                            <tr
                              key={lesson.id}
                              onClick={() => setSelectedRowId(lesson.id)}
                              onDoubleClick={() => void data.openLesson(lesson.id)}
                              style={{
                                height: 34,
                                borderBottom: "1px solid var(--proto-hairline)",
                                background: selected ? "var(--proto-accent-soft)" : "transparent",
                                cursor: "pointer",
                              }}
                            >
                              <td
                                dir={data.isRtl ? "rtl" : "ltr"}
                                style={{ padding: "6px 14px", fontWeight: selected ? 600 : 500 }}
                              >
                                {lesson.title}
                              </td>
                              <td style={{ padding: "6px 10px", color: "var(--proto-fg-muted)" }}>
                                {kindLabel(lesson.kind, lesson.has_media)}
                              </td>
                              <td className="proto-num" style={{ padding: "6px 10px", textAlign: "right", color: "var(--proto-fg-muted)" }}>
                                {data.formatNumber(lesson.word_count)}
                              </td>
                              <td className="proto-num" style={{ padding: "6px 10px", textAlign: "right", color: "var(--proto-fg-muted)" }}>
                                {lesson.new_pct}%
                              </td>
                              <td className="proto-num" style={{ padding: "6px 14px", textAlign: "right", color: "var(--proto-fg-muted)" }}>
                                {Math.round(data.progressOf(lesson) * 100)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <div
                      style={{
                        padding: 18,
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
                        gap: 16,
                      }}
                    >
                      {sortedLessons.map((lesson) => (
                        <div
                          key={lesson.id}
                          onClick={() => setSelectedRowId(lesson.id)}
                          onDoubleClick={() => void data.openLesson(lesson.id)}
                          style={{ cursor: "pointer", display: "flex", flexDirection: "column", gap: 7 }}
                        >
                          <CoverArtwork lesson={lesson} />
                          <div dir={data.isRtl ? "rtl" : "ltr"} style={{ fontSize: 12.5, fontWeight: 500 }}>
                            {lesson.title}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Resizable Right Preview Inspector */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize lesson inspector"
                  onPointerDown={() => {
                    draggingRef.current = true;
                    document.body.style.cursor = "col-resize";
                  }}
                  style={{
                    width: 5,
                    cursor: "col-resize",
                    borderInlineStart: "1px solid var(--proto-hairline)",
                    flexShrink: 0,
                  }}
                />

                <aside
                  className="proto-scroll"
                  style={{ width: splitWidth, flexShrink: 0, background: "var(--proto-bg)", padding: "18px 16px 76px" }}
                >
                  {inspectedLesson && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      <CoverArtwork lesson={inspectedLesson} width={116} />
                      <div dir={data.isRtl ? "rtl" : "ltr"}>
                        <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.015em" }}>{inspectedLesson.title}</div>
                        <div className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)", marginTop: 4 }}>
                          {kindLabel(inspectedLesson.kind, inspectedLesson.has_media)} · {data.formatNumber(inspectedLesson.word_count)} words · {inspectedLesson.new_pct}% new
                        </div>
                      </div>
                      <p dir={data.isRtl ? "rtl" : "ltr"} style={{ margin: 0, fontSize: 12.5, color: "var(--proto-fg-muted)", lineHeight: 1.55 }}>
                        {data.displayText(inspectedLesson.excerpt)}
                      </p>
                      <Button variant="primary" size="small" onClick={() => void data.openLesson(inspectedLesson.id)}>
                        Open in Reader
                      </Button>
                    </div>
                  )}
                </aside>
              </>
            ) : (
              <div className="proto-scroll proto-enter" style={{ flex: 1, padding: "20px 24px 80px" }}>
                <div style={{ maxWidth: 1020, margin: "0 auto" }}>
                  <SecondaryScreens data={data} density="compact" />
                </div>
              </div>
            )}
          </div>
        </div>

        <QuickImportSheet open={importOpen} onClose={() => setImportOpen(false)} data={data} />
      </div>
    </GlassSystemProvider>
  );
}
