import { useMemo, useState } from "react";
import {
  Button,
  Glass,
  GlassSystemProvider,
  IconButton,
  SearchField,
  SegmentedControl,
} from "open-glass-ui";
import {
  ArrowLeft,
  BookOpen,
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

const SOURCE_GROUPS: { title: string; items: { id: ProtoScreen; label: string; icon: typeof BookOpen }[] }[] = [
  {
    title: "Read",
    items: [
      { id: "library", label: "Library", icon: BookOpen },
      { id: "playlists", label: "Playlists", icon: ListMusic },
    ],
  },
  {
    title: "Learn",
    items: [
      { id: "vocab", label: "Vocabulary", icon: Sparkles },
      { id: "training", label: "Training", icon: Layers },
      { id: "progress", label: "Progress", icon: TrendingUp },
    ],
  },
];

export function EditorialPrototype({ data }: { data: ProtoData }) {
  const [importOpen, setImportOpen] = useState(false);

  const heroLesson = useMemo(() => {
    const active = data.lessons.find((l) => l.id === data.activeLessonId);
    return active ?? data.lessons[0] ?? null;
  }, [data.lessons, data.activeLessonId]);

  const shelfLessons = useMemo(() => {
    if (!heroLesson || data.searchQuery.trim() || data.kindFilter !== "all") {
      return data.filteredLessons;
    }
    return data.filteredLessons.filter((l) => l.id !== heroLesson.id);
  }, [data.filteredLessons, data.kindFilter, data.searchQuery, heroLesson]);

  const effectivePaper = useMemo(() => {
    if (data.paperId === "auto") return data.appearance === "dark" ? "dusk" : "paper";
    return data.paperId;
  }, [data.paperId, data.appearance]);

  return (
    <GlassSystemProvider
      renderer="css"
      motion={data.reduceTransparency ? "off" : "system"}
      toasts={false}
      theme={{
        appearance: data.appearance,
        theme: { preset: "cobalt", contrast: "standard", glass: "liquid" },
      }}
    >
      <div
        className="proto-root"
        data-appearance={data.appearance}
        style={{
          display: "flex",
          background:
            data.appearance === "dark"
              ? "linear-gradient(180deg, #131418 0%, #101114 100%)"
              : "linear-gradient(180deg, #f3f2ef 0%, #efeeea 100%)",
        }}
      >
        {/* Floating inset Liquid Glass Source List Sidebar */}
        <Glass
          as="aside"
          material="regular"
          className="proto-glass-panel proto-enter"
          style={{
            width: 228,
            margin: "10px 0 10px 10px",
            borderRadius: 16,
            display: "flex",
            flexDirection: "column",
            padding: "46px 10px 10px",
            gap: 14,
            flexShrink: 0,
            zIndex: 10,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
            {SOURCE_GROUPS.map((group) => (
              <div key={group.title} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--proto-fg-subtle)",
                    padding: "0 10px 4px",
                    letterSpacing: "0.01em",
                  }}
                >
                  {group.title}
                </div>
                {group.items.map((item) => {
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
                        gap: 9,
                        padding: "7px 10px",
                        borderRadius: 10,
                        border: "none",
                        background: active ? "var(--proto-accent-soft)" : "transparent",
                        color: active ? "var(--proto-accent)" : "var(--proto-fg)",
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 500,
                        cursor: "pointer",
                        textAlign: "start",
                      }}
                    >
                      <Icon size={16} strokeWidth={1.5} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Clean native sidebar footer: language dropdown + appearance toggle */}
          <div
            style={{
              borderTop: "1px solid var(--proto-hairline)",
              paddingTop: 8,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <LangDropdown data={data} placement="start" />
            <IconButton
              variant="quiet"
              size="small"
              aria-label={data.appearance === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              onClick={() => void data.toggleAppearance()}
            >
              {data.appearance === "dark" ? <Sun size={15} strokeWidth={1.5} /> : <Moon size={15} strokeWidth={1.5} />}
            </IconButton>
          </div>
        </Glass>

        {/* Main Scroll Content Area */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", position: "relative" }}>
          {/* Scroll-edge translucent glass bar */}
          <Glass
            as="nav"
            material="clear"
            className="proto-glass-panel"
            style={{
              height: 52,
              margin: "10px 14px 0 12px",
              padding: "0 12px",
              borderRadius: 14,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexShrink: 0,
              zIndex: 20,
            }}
          >
            {data.screen === "reader" ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Button
                    variant="quiet"
                    size="small"
                    leadingIcon={<ArrowLeft size={14} strokeWidth={1.5} />}
                    onClick={() => data.setScreen("library")}
                  >
                    Library
                  </Button>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: "var(--proto-fg)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {data.opened?.lesson.title ?? ""}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <ReaderPageControls data={data} />
                  <DisplaySettingsPopover data={data} placement="end" />
                </div>
              </>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
                  <div style={{ width: 208, maxWidth: "42%" }}>
                    <SearchField
                      label="Filter items"
                      placeholder={data.screen === "vocab" ? "Search vocabulary…" : "Search library…"}
                      value={data.searchQuery}
                      onValueChange={data.setSearchQuery}
                    />
                  </div>
                  {data.screen === "library" && (
                    <SegmentedControl
                      aria-label="Filter media type"
                      value={data.kindFilter}
                      onValueChange={(v) => data.setKindFilter(v as typeof data.kindFilter)}
                      items={[
                        { value: "all", label: "All" },
                        { value: "reading", label: "Books" },
                        { value: "audio", label: "Audio" },
                        { value: "video", label: "Video" },
                      ]}
                    />
                  )}
                </div>
                <Button
                  variant="primary"
                  size="small"
                  leadingIcon={<Plus size={14} strokeWidth={1.75} />}
                  onClick={() => setImportOpen(true)}
                >
                  Import
                </Button>
              </>
            )}
          </Glass>

          {data.screen === "reader" ? (
            <div
              className="proto-scroll proto-paper"
              data-paper={effectivePaper}
              style={{
                flex: 1,
                margin: "10px 14px 10px 12px",
                borderRadius: 16,
                border: "1px solid var(--proto-hairline)",
                padding: "36px 28px 96px",
              }}
            >
              <article
                className="proto-enter"
                dir={data.isRtl ? "rtl" : "ltr"}
                style={{
                  maxWidth: "66ch",
                  margin: "0 auto",
                }}
              >
                <header style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 12, color: "var(--proto-fg-muted)", marginBottom: 6 }}>
                    {data.opened?.lesson.collection || kindLabel(data.opened?.lesson.kind ?? "", Boolean(data.opened?.lesson.media_path))}
                    {" · "}
                    <span className="proto-num">{data.formatNumber(data.opened?.lesson.word_count ?? 0)} words</span>
                  </div>
                  <h1
                    style={{
                      margin: 0,
                      fontFamily: data.readerFont.stack,
                      fontSize: 28,
                      fontWeight: 600,
                      lineHeight: 1.24,
                      letterSpacing: "-0.02em",
                    }}
                  >
                    {data.opened?.lesson.title}
                  </h1>
                </header>

                <div
                  style={{
                    fontFamily: data.readerFont.stack,
                    fontSize: data.fontSize,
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

              {/* Floating bottom-trailing Liquid Glass Audio Pill (clear of center ProtoPicker) */}
              {data.opened && (
                <Glass
                  material="frosted"
                  className="proto-glass-panel"
                  style={{
                    position: "fixed",
                    bottom: 20,
                    right: 22,
                    width: 244,
                    padding: "8px 10px",
                    borderRadius: 999,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    boxShadow: "var(--proto-shadow-md)",
                    zIndex: 35,
                  }}
                >
                  <AudioPlayButton data={data} />
                  <input
                    type="range"
                    min={0}
                    max={Math.max(60, data.opened.lesson.duration || 180)}
                    value={Math.round(data.audioPos)}
                    onChange={(e) => data.setAudioPos(Number(e.currentTarget.value))}
                    aria-label="Audio scrubber"
                    style={{ flex: 1, accentColor: "var(--proto-accent)", height: 3 }}
                  />
                  <span className="proto-num" style={{ fontSize: 11, color: "var(--proto-fg-muted)" }}>
                    {data.formatDuration(data.audioPos)}
                  </span>
                </Glass>
              )}

              <WordLookupCard data={data} floating />
            </div>
          ) : (
            <div className="proto-scroll proto-enter" style={{ flex: 1, padding: "22px 24px 86px" }}>
              <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 26 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                  <h1 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>
                    {data.screen === "library"
                      ? `Library · ${data.currentLangInfo.name}`
                      : data.screen.charAt(0).toUpperCase() + data.screen.slice(1)}
                  </h1>
                  <span className="proto-num" style={{ fontSize: 12.5, color: "var(--proto-fg-muted)" }}>
                    {data.formatNumber(data.stats?.known ?? 0)} known words
                  </span>
                </div>

                {data.screen === "library" ? (
                  <>
                    {/* Continue reading editorial spotlight */}
                    {heroLesson && data.kindFilter === "all" && !data.searchQuery.trim() && (
                      <section
                        onClick={() => void data.openLesson(heroLesson.id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 22,
                          padding: 18,
                          borderRadius: 16,
                          background: "var(--proto-canvas)",
                          border: "1px solid var(--proto-hairline)",
                          boxShadow: "var(--proto-shadow-sm)",
                          cursor: "pointer",
                        }}
                      >
                        <CoverArtwork lesson={heroLesson} width={92} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--proto-accent)", marginBottom: 4 }}>
                            Continue reading · {kindLabel(heroLesson.kind, heroLesson.has_media)}
                          </div>
                          <h2
                            dir={data.isRtl ? "rtl" : "ltr"}
                            style={{
                              margin: 0,
                              fontFamily: '"Newsreader Variable", Georgia, serif',
                              fontSize: 22,
                              fontWeight: 500,
                              letterSpacing: "-0.015em",
                            }}
                          >
                            {heroLesson.title}
                          </h2>
                          <p
                            dir={data.isRtl ? "rtl" : "ltr"}
                            style={{
                              margin: "6px 0 12px",
                              fontSize: 13.5,
                              color: "var(--proto-fg-muted)",
                              lineHeight: 1.5,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {data.displayText(heroLesson.excerpt)}
                          </p>
                          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                            <Button variant="primary" size="small">
                              Open lesson
                            </Button>
                            <span className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)" }}>
                              {Math.round(data.progressOf(heroLesson) * 100)}% · {heroLesson.new_pct}% new
                            </span>
                          </div>
                        </div>
                      </section>
                    )}

                    {/* Bookshelf with authentic cover ratios & titles strictly below artwork */}
                    <section>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fill, minmax(172px, 1fr))",
                          gap: "22px 18px",
                          alignItems: "end",
                        }}
                      >
                        {shelfLessons.map((lesson) => {
                          const pct = Math.round(data.progressOf(lesson) * 100);
                          return (
                            <article
                              key={lesson.id}
                              onClick={() => void data.openLesson(lesson.id)}
                              className="proto-press"
                              style={{ display: "flex", flexDirection: "column", gap: 9, cursor: "pointer" }}
                            >
                              <CoverArtwork lesson={lesson} />
                              <div dir={data.isRtl ? "rtl" : "ltr"}>
                                <div
                                  style={{
                                    fontSize: 13.5,
                                    fontWeight: 600,
                                    lineHeight: 1.35,
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                  }}
                                >
                                  {lesson.title}
                                </div>
                                <div
                                  className="proto-num"
                                  style={{ fontSize: 11.5, color: "var(--proto-fg-muted)", marginTop: 3 }}
                                >
                                  {kindLabel(lesson.kind, lesson.has_media)} · {lesson.new_pct}% new
                                </div>
                                <div
                                  style={{
                                    marginTop: 6,
                                    height: 2,
                                    borderRadius: 2,
                                    background: "var(--proto-hairline)",
                                    overflow: "hidden",
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.max(pct, 6)}%`,
                                      height: "100%",
                                      background: "var(--proto-accent)",
                                    }}
                                  />
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  </>
                ) : (
                  <SecondaryScreens data={data} density="editorial" />
                )}
              </div>
            </div>
          )}
        </main>

        <QuickImportSheet open={importOpen} onClose={() => setImportOpen(false)} data={data} />
      </div>
    </GlassSystemProvider>
  );
}
