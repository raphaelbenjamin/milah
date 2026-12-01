import { useMemo, useState } from "react";
import {
  Button,
  Dock,
  Glass,
  GlassSystemProvider,
  IconButton,
  SearchField,
} from "open-glass-ui";
import {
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

const DOCK_ITEMS: { id: ProtoScreen; label: string; icon: typeof BookOpen }[] = [
  { id: "library", label: "Library", icon: BookOpen },
  { id: "playlists", label: "Playlists", icon: ListMusic },
  { id: "reader", label: "Reader", icon: BookOpen },
  { id: "vocab", label: "Vocabulary", icon: Sparkles },
  { id: "training", label: "Training", icon: Layers },
  { id: "progress", label: "Progress", icon: TrendingUp },
];

export function ImmersivePrototype({ data }: { data: ProtoData }) {
  const [importOpen, setImportOpen] = useState(false);

  const effectivePaper = useMemo(() => {
    if (data.paperId === "auto") return data.appearance === "dark" ? "night" : "paper";
    return data.paperId;
  }, [data.paperId, data.appearance]);

  const progressRatio = data.pages.length > 0 ? (data.pageIdx + 1) / data.pages.length : 0;

  return (
    <GlassSystemProvider
      renderer="css"
      motion={data.reduceTransparency ? "off" : "system"}
      toasts={false}
      theme={{
        appearance: data.appearance,
        theme: { preset: "cobalt", contrast: "standard", glass: "clear" },
      }}
    >
      <div
        className="proto-root"
        data-appearance={data.appearance}
        style={{
          background: data.appearance === "dark" ? "#0d0e11" : "#f7f7f9",
        }}
      >
        {/* Ultra-subtle top reading progress hairline */}
        {data.screen === "reader" && (
          <div
            aria-hidden="true"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              height: 2,
              background: "var(--proto-hairline)",
              zIndex: 40,
            }}
          >
            <div
              style={{
                width: `${Math.round(progressRatio * 100)}%`,
                height: "100%",
                background: "var(--proto-accent)",
                transition: "width 200ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </div>
        )}

        {/* Top-right floating context utility capsule (clear of traffic lights & top-center ProtoPicker) */}
        <Glass
          material="clear"
          className="proto-glass-panel"
          style={{
            position: "fixed",
            top: 12,
            right: 16,
            padding: "4px 8px",
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            gap: 6,
            zIndex: 40,
          }}
        >
          {data.screen === "reader" ? (
            <>
              <ReaderPageControls data={data} />
              <DisplaySettingsPopover data={data} placement="end" />
            </>
          ) : (
            <div style={{ width: 176 }}>
              <SearchField
                label="Search"
                placeholder="Search…"
                value={data.searchQuery}
                onValueChange={data.setSearchQuery}
              />
            </div>
          )}
        </Glass>

        {/* Full-bleed Canvas — NO Sidebar */}
        {data.screen === "reader" ? (
          <div
            className="proto-scroll proto-paper"
            data-paper={effectivePaper}
            style={{
              width: "100%",
              height: "100%",
              padding: "76px 28px 110px",
            }}
          >
            <article
              className="proto-enter"
              dir={data.isRtl ? "rtl" : "ltr"}
              style={{ maxWidth: "68ch", margin: "0 auto" }}
            >
              <header style={{ marginBottom: 28 }}>
                <div style={{ fontSize: 12.5, color: "var(--proto-fg-muted)", marginBottom: 6 }}>
                  {data.currentLangInfo.name} · {data.opened?.lesson.collection || kindLabel(data.opened?.lesson.kind ?? "", Boolean(data.opened?.lesson.media_path))}
                </div>
                <h1
                  style={{
                    margin: 0,
                    fontFamily: data.readerFont.stack,
                    fontSize: 30,
                    fontWeight: 500,
                    lineHeight: 1.22,
                    letterSpacing: "-0.02em",
                  }}
                >
                  {data.opened?.lesson.title}
                </h1>
              </header>

              <div
                style={{
                  fontFamily: data.readerFont.stack,
                  fontSize: data.fontSize + 1,
                  lineHeight: Math.max(1.8, data.lineHeight),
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

            <WordLookupCard data={data} floating />
          </div>
        ) : (
          <div className="proto-scroll proto-enter" style={{ width: "100%", height: "100%", padding: "76px 36px 116px" }}>
            <div style={{ maxWidth: 1080, margin: "0 auto", display: "flex", flexDirection: "column", gap: 28 }}>
              <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
                <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: "-0.025em" }}>
                  {data.screen === "library"
                    ? data.currentLangInfo.name
                    : data.screen.charAt(0).toUpperCase() + data.screen.slice(1)}
                </h1>
                <span className="proto-num" style={{ fontSize: 13, color: "var(--proto-fg-muted)" }}>
                  {data.formatNumber(data.lessons.length)} lessons · {data.formatNumber(data.stats?.known ?? 0)} known
                </span>
              </header>

              {data.screen === "library" ? (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))",
                    gap: "28px 24px",
                    alignItems: "end",
                  }}
                >
                  {data.filteredLessons.map((lesson) => (
                    <article
                      key={lesson.id}
                      onClick={() => void data.openLesson(lesson.id)}
                      className="proto-press"
                      style={{ display: "flex", flexDirection: "column", gap: 10, cursor: "pointer" }}
                    >
                      <CoverArtwork lesson={lesson} />
                      <div dir={data.isRtl ? "rtl" : "ltr"}>
                        <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>{lesson.title}</div>
                        <div className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)", marginTop: 3 }}>
                          {kindLabel(lesson.kind, lesson.has_media)} · {lesson.new_pct}% new
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <SecondaryScreens data={data} density="regular" />
              )}
            </div>
          </div>
        )}

        {/* Centered Bottom Floating Liquid Glass Navigation Pill Dock */}
        <div
          style={{
            position: "fixed",
            bottom: 18,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 50,
            maxWidth: "calc(100vw - 24px)",
          }}
        >
          <Dock label="Navigation" material="frosted" className="proto-glass-panel">
            {DOCK_ITEMS.filter((it) => it.id !== "playlists").map((item) => {
              const Icon = item.icon;
              const active = data.screen === item.id;
              return (
                <Button
                  key={item.id}
                  variant={active ? "primary" : "quiet"}
                  size="small"
                  leadingIcon={<Icon size={14} strokeWidth={1.5} />}
                  onClick={() => data.setScreen(item.id)}
                >
                  {item.label}
                </Button>
              );
            })}
            <div style={{ width: 1, height: 18, background: "var(--proto-hairline)", margin: "0 2px" }} />
            {data.screen === "reader" && data.opened && <AudioPlayButton data={data} />}
            <LangDropdown data={data} compact placement="end" />
            <IconButton
              variant="quiet"
              size="small"
              aria-label="Toggle appearance"
              onClick={() => void data.toggleAppearance()}
            >
              {data.appearance === "dark" ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
            </IconButton>
            <Button
              variant="secondary"
              size="small"
              leadingIcon={<Plus size={13} strokeWidth={1.75} />}
              onClick={() => setImportOpen(true)}
            >
              Import
            </Button>
          </Dock>
        </div>

        <QuickImportSheet open={importOpen} onClose={() => setImportOpen(false)} data={data} />
      </div>
    </GlassSystemProvider>
  );
}
