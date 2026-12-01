import { useMemo, useState, type CSSProperties } from "react";
import { Button, Glass, IconButton, Menu, MenuItem, Popover, Slider } from "open-glass-ui";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Headphones,
  Languages,
  Play,
  Plus,
  RotateCw,
  Square,
  Type,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { LANGS } from "../../lib/langs";
import type { LangCode, LessonSummary, Status } from "../../lib/types";
import { coverSpec, type ProtoData } from "./useProtoData";

export function CoverArtwork({
  lesson,
  width,
  className = "",
  forceSquare = false,
}: {
  lesson: Pick<LessonSummary, "kind" | "has_media" | "cover_path" | "hue" | "title">;
  width?: number | string;
  className?: string;
  forceSquare?: boolean;
}) {
  const spec = coverSpec(lesson);
  const ratio = forceSquare ? "1 / 1" : spec.ratio;
  const k = (lesson.kind || "").toLowerCase();
  const KindIcon =
    spec.shape === "book"
      ? BookOpen
      : spec.shape === "audio"
        ? Headphones
        : k === "video" || k === "youtube"
          ? Video
          : FileText;

  return (
    <div
      className={`proto-cover ${className}`}
      style={{
        aspectRatio: ratio,
        width: width ?? "100%",
        background: spec.src
          ? undefined
          : `color-mix(in srgb, hsl(${spec.hue} 38% 52%) 12%, var(--proto-surface-subtle))`,
      }}
    >
      {spec.src ? (
        <img src={spec.src} alt="" loading="lazy" />
      ) : (
        <div className="proto-cover-art">
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <KindIcon size={18} strokeWidth={1.5} style={{ opacity: 0.72 }} />
            <span style={{ fontSize: 15, letterSpacing: "0.04em", opacity: 0.85 }}>{spec.monogram}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function LangDropdown({
  data,
  compact = false,
  placement = "start",
}: {
  data: ProtoData;
  compact?: boolean;
  placement?: "start" | "center" | "end";
}) {
  const cur = data.currentLangInfo;
  const extraLangs = useMemo(
    () =>
      LANGS.filter(
        (l) => ["fr", "he", "zh", "es", "de", "ja", "it", "pt"].includes(l.code) && !data.studyLangs.some((s) => s.code === l.code),
      ),
    [data.studyLangs],
  );

  return (
    <Menu
      label="Select language"
      placement={placement}
      trigger={
        <Button
          variant="quiet"
          size="small"
          leadingIcon={<Languages size={14} strokeWidth={1.5} />}
          trailingIcon={<ChevronDown size={13} strokeWidth={1.5} />}
          style={{
            justifyContent: "space-between",
            fontWeight: 500,
            fontSize: 12.5,
            paddingInline: compact ? 8 : 10,
          }}
        >
          <span>{compact ? cur.badge : cur.name}</span>
        </Button>
      }
    >
      {data.studyLangs.map((l) => (
        <MenuItem key={l.code} onClick={() => void data.switchLang(l.code as LangCode)}>
          <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, width: "100%" }}>
            <span>
              {l.name} <span style={{ color: "var(--proto-fg-subtle)", fontSize: 11.5 }}>{l.native}</span>
            </span>
            {l.code === data.activeLang && <Check size={13} strokeWidth={1.75} />}
          </span>
        </MenuItem>
      ))}
      {extraLangs.map((l) => (
        <MenuItem key={l.code} onClick={() => void data.switchLang(l.code)}>
          <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, width: "100%", opacity: 0.78 }}>
            <span>
              {l.name} <span style={{ color: "var(--proto-fg-subtle)", fontSize: 11.5 }}>{l.native}</span>
            </span>
            <Plus size={12} strokeWidth={1.5} />
          </span>
        </MenuItem>
      ))}
    </Menu>
  );
}

export function DisplaySettingsPopover({
  data,
  placement = "end",
}: {
  data: ProtoData;
  placement?: "start" | "center" | "end";
}) {
  return (
    <Popover
      label="Reader appearance"
      placement={placement}
      trigger={
        <Button variant="quiet" size="small" leadingIcon={<Type size={14} strokeWidth={1.5} />}>
          Aa
        </Button>
      }
    >
      <div style={{ width: 268, padding: 14, display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--proto-fg-muted)", marginBottom: 8 }}>Typeface</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {data.fonts.slice(0, 4).map((f) => {
              const active = data.fontId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => data.setFontId(f.id)}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 8,
                    border: active ? "1px solid var(--proto-accent)" : "1px solid var(--proto-hairline)",
                    background: active ? "var(--proto-accent-soft)" : "transparent",
                    color: "var(--proto-fg)",
                    fontFamily: f.stack,
                    fontSize: 12.5,
                    textAlign: "start",
                    cursor: "pointer",
                  }}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        <Slider
          label="Text size"
          min={16}
          max={32}
          step={1}
          value={data.fontSize}
          valueText={`${data.fontSize} px`}
          onChange={(e) => data.setFontSize(Number(e.currentTarget.value))}
        />

        <Slider
          label="Line spacing"
          min={1.45}
          max={2.2}
          step={0.05}
          value={data.lineHeight}
          valueText={data.lineHeight.toFixed(2)}
          onChange={(e) => data.setLineHeight(Number(e.currentTarget.value))}
        />

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--proto-fg-muted)", marginBottom: 8 }}>Paper</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 6 }}>
            {data.papers.map((p) => {
              const active = data.paperId === p.id;
              const bg = p.swatch[0] || (data.appearance === "dark" ? "#1c1e23" : "#ffffff");
              return (
                <button
                  key={p.id}
                  type="button"
                  title={p.label}
                  aria-label={p.label}
                  onClick={() => data.setPaperId(p.id)}
                  style={{
                    height: 26,
                    borderRadius: 999,
                    border: active ? "2px solid var(--proto-accent)" : "1px solid var(--proto-hairline-strong)",
                    background: bg,
                    cursor: "pointer",
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>
    </Popover>
  );
}

const STATUS_OPTIONS: { status: Status; label: string; short: string }[] = [
  { status: 1, label: "New / 1", short: "1" },
  { status: 2, label: "Seen / 2", short: "2" },
  { status: 3, label: "Familiar / 3", short: "3" },
  { status: 4, label: "Known", short: "Known" },
  { status: 5, label: "Ignore", short: "Ignore" },
];

export function WordLookupCard({
  data,
  floating = true,
}: {
  data: ProtoData;
  floating?: boolean;
}) {
  const sel = data.selectedWord;
  const posStyle: CSSProperties = useMemo(() => {
    if (!floating || !sel) return {};
    const popW = 310;
    const popH = 230;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    const vh = typeof window !== "undefined" ? window.innerHeight : 900;
    const belowSpace = vh - sel.rect.bottom;
    const placeAbove = belowSpace < popH + 24 && sel.rect.top > popH + 24;
    const top = placeAbove ? sel.rect.top - 10 : sel.rect.bottom + 10;
    const rawLeft = sel.rect.left + sel.rect.width / 2 - popW / 2;
    const left = Math.max(16, Math.min(vw - popW - 16, rawLeft));
    return {
      position: "fixed",
      top,
      left,
      width: popW,
      zIndex: 80,
      transform: placeAbove ? "translateY(-100%)" : "translateY(0)",
      transformOrigin: placeAbove ? "bottom center" : "top center",
    };
  }, [floating, sel]);

  if (!sel) return null;

  const currentTerm = data.opened?.terms[sel.key];
  const currentStatus = currentTerm?.status ?? 0;
  const entry = data.dictResult?.entries?.[0];
  const metaLine =
    data.dictResult?.pinyin ||
    entry?.ipa ||
    (data.dictResult?.lemma ? `← ${data.dictResult.lemma}` : entry?.pos || null);

  const cardBody = (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <div dir={data.isRtl ? "rtl" : "ltr"}>
          <div style={{ fontSize: 18, fontWeight: 600, letterSpacing: "-0.015em", lineHeight: 1.2 }}>
            {data.displayText(sel.token.t)}
          </div>
          {metaLine && (
            <div style={{ fontSize: 12, color: "var(--proto-fg-muted)", marginTop: 2 }}>{metaLine}</div>
          )}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <IconButton
            variant="quiet"
            size="small"
            aria-label="Pronounce word"
            onClick={() => {
              if ("speechSynthesis" in window) {
                const u = new SpeechSynthesisUtterance(sel.token.t);
                u.lang = data.currentLangInfo.tts[0] ?? data.activeLang;
                window.speechSynthesis.cancel();
                window.speechSynthesis.speak(u);
              }
            }}
          >
            <Volume2 size={14} strokeWidth={1.5} />
          </IconButton>
          {floating && (
            <IconButton
              variant="quiet"
              size="small"
              aria-label="Close definition"
              onClick={() => data.setSelectedWord(null)}
            >
              <X size={14} strokeWidth={1.5} />
            </IconButton>
          )}
        </div>
      </div>

      <div style={{ height: 1, background: "var(--proto-hairline)" }} />

      <div style={{ minHeight: 54 }}>
        {data.dictLoading ? (
          <div style={{ fontSize: 12.5, color: "var(--proto-fg-subtle)" }}>Looking up definition…</div>
        ) : currentTerm?.translation || (entry && entry.glosses.length > 0) ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {currentTerm?.translation && (
              <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--proto-fg)" }}>{currentTerm.translation}</div>
            )}
            {data.dictResult?.entries.slice(0, 2).map((e, idx) => (
              <div key={idx} style={{ fontSize: 12.5, color: "var(--proto-fg-muted)", lineHeight: 1.45 }}>
                {e.pos && <span style={{ color: "var(--proto-fg-subtle)", marginInlineEnd: 6 }}>{e.pos}</span>}
                {e.glosses.slice(0, 3).join("; ")}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: "var(--proto-fg-muted)" }}>
            Saved to your {data.currentLangInfo.name} vocabulary when marked below.
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4 }}>
        {STATUS_OPTIONS.map((opt) => {
          const active = currentStatus === opt.status;
          return (
            <button
              key={opt.status}
              type="button"
              onClick={() => void data.updateWordStatus(sel.key, sel.token.t, opt.status, entry?.glosses[0])}
              style={{
                padding: "6px 4px",
                borderRadius: 7,
                border: active ? "1px solid var(--proto-accent)" : "1px solid var(--proto-hairline)",
                background: active ? "var(--proto-accent-soft)" : "var(--proto-surface-subtle)",
                color: active ? "var(--proto-accent)" : "var(--proto-fg)",
                fontSize: 11.5,
                fontWeight: active ? 600 : 500,
                cursor: "pointer",
              }}
            >
              {opt.short}
            </button>
          );
        })}
      </div>
    </div>
  );

  if (!floating) {
    return cardBody;
  }

  return (
    <Glass
      material="frosted"
      className="proto-glass-panel proto-enter"
      style={{
        ...posStyle,
        borderRadius: 16,
        boxShadow: "var(--proto-shadow-md)",
      }}
    >
      {cardBody}
    </Glass>
  );
}

export function QuickImportSheet({
  open,
  onClose,
  data,
}: {
  open: boolean;
  onClose: () => void;
  data: ProtoData;
}) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !text.trim() || saving) return;
    setSaving(true);
    try {
      await data.quickImportText(title, text);
      setTitle("");
      setText("");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import lesson"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(0, 0, 0, 0.28)",
        display: "grid",
        placeItems: "center",
        padding: 20,
      }}
      onClick={onClose}
    >
      <Glass
        material="frosted"
        className="proto-glass-panel proto-enter"
        style={{
          width: "min(480px, 92vw)",
          borderRadius: 18,
          padding: 20,
          boxShadow: "var(--proto-shadow-md)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.015em" }}>
            Import into {data.currentLangInfo.name}
          </div>
          <IconButton variant="quiet" size="small" aria-label="Close import dialog" onClick={onClose}>
            <X size={15} strokeWidth={1.5} />
          </IconButton>
        </div>
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="text"
            placeholder="Lesson title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{
              width: "100%",
              padding: "9px 12px",
              borderRadius: 10,
              border: "1px solid var(--proto-hairline-strong)",
              background: "var(--proto-canvas)",
              color: "var(--proto-fg)",
              fontSize: 13.5,
            }}
          />
          <textarea
            placeholder="Paste text in your target language…"
            rows={6}
            dir={data.isRtl ? "rtl" : "ltr"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            style={{
              width: "100%",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid var(--proto-hairline-strong)",
              background: "var(--proto-canvas)",
              color: "var(--proto-fg)",
              fontSize: 13.5,
              lineHeight: 1.55,
              resize: "vertical",
            }}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Button type="button" variant="quiet" size="small" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="small" disabled={!title.trim() || !text.trim() || saving}>
              {saving ? "Importing…" : "Create lesson"}
            </Button>
          </div>
        </form>
      </Glass>
    </div>
  );
}

export function SecondaryScreens({
  data,
  density = "regular",
}: {
  data: ProtoData;
  density?: "editorial" | "compact" | "regular";
}) {
  const [cardIdx, setCardIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const learningTerms = useMemo(
    () => data.terms.filter((t) => t.status >= 1 && t.status <= 3),
    [data.terms],
  );
  const card = learningTerms[cardIdx % Math.max(1, learningTerms.length)];

  if (data.screen === "playlists") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ fontSize: 13, color: "var(--proto-fg-muted)" }}>
          {data.playlists.length} collections and books in {data.currentLangInfo.name}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 14 }}>
          {data.playlists.map((p) => {
            const book = data.books.find((b) => b.p.id === p.id);
            const firstId = book?.at.id ?? p.lessons[0];
            const firstLesson = data.lessons.find((l) => l.id === firstId);
            return (
              <div
                key={p.id}
                onClick={() => firstId && void data.openLesson(firstId)}
                style={{
                  display: "flex",
                  gap: 12,
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid var(--proto-hairline)",
                  background: "var(--proto-canvas)",
                  cursor: firstId ? "pointer" : "default",
                }}
              >
                {firstLesson && <CoverArtwork lesson={firstLesson} width={56} forceSquare={density === "compact"} />}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {p.name}
                  </div>
                  <div className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)", marginTop: 3 }}>
                    {p.lessons.length} {p.kind === "book" ? "chapters" : "lessons"}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (data.screen === "vocab") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 6 }}>
            {(["all", "learning", "known", "ignored"] as const).map((f) => (
              <Button
                key={f}
                variant={data.vocabFilter === f ? "primary" : "quiet"}
                size="small"
                onClick={() => data.setVocabFilter(f)}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </Button>
            ))}
          </div>
          <div className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)" }}>
            {data.formatNumber(data.filteredTerms.length)} of {data.formatNumber(data.termsTotal)} terms
          </div>
        </div>

        <div style={{ border: "1px solid var(--proto-hairline)", borderRadius: 12, background: "var(--proto-canvas)", overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: density === "compact" ? 12.5 : 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--proto-hairline)", color: "var(--proto-fg-muted)", textAlign: "left" }}>
                <th style={{ padding: "9px 14px", fontWeight: 500 }}>Term</th>
                <th style={{ padding: "9px 14px", fontWeight: 500 }}>Translation</th>
                <th style={{ padding: "9px 14px", fontWeight: 500 }}>Stage</th>
              </tr>
            </thead>
            <tbody>
              {data.filteredTerms.slice(0, 40).map((term) => (
                <tr key={term.term} style={{ borderBottom: "1px solid var(--proto-hairline)" }}>
                  <td dir={data.isRtl ? "rtl" : "ltr"} style={{ padding: density === "compact" ? "7px 14px" : "10px 14px", fontWeight: 500 }}>
                    {data.displayText(term.term)}
                  </td>
                  <td style={{ padding: density === "compact" ? "7px 14px" : "10px 14px", color: "var(--proto-fg-muted)" }}>
                    {term.translation || "—"}
                  </td>
                  <td className="proto-num" style={{ padding: density === "compact" ? "7px 14px" : "10px 14px", color: "var(--proto-fg-muted)" }}>
                    {term.status === 4 ? "Known" : term.status === 5 ? "Ignored" : `Level ${term.status}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (data.screen === "training") {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: 380 }}>
        {card ? (
          <div
            style={{
              width: "min(440px, 100%)",
              padding: 28,
              borderRadius: 16,
              border: "1px solid var(--proto-hairline)",
              background: "var(--proto-canvas)",
              boxShadow: "var(--proto-shadow-sm)",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--proto-fg-muted)" }} className="proto-num">
              Card {(cardIdx % learningTerms.length) + 1} of {learningTerms.length}
            </div>
            <div dir={data.isRtl ? "rtl" : "ltr"} style={{ fontSize: 32, fontWeight: 600, letterSpacing: "-0.02em" }}>
              {data.displayText(card.term)}
            </div>
            {revealed ? (
              <div style={{ fontSize: 16, color: "var(--proto-fg-muted)", minHeight: 28 }}>
                {card.translation || card.context || "Mark your recall below"}
              </div>
            ) : (
              <Button variant="secondary" size="medium" onClick={() => setRevealed(true)}>
                Reveal meaning
              </Button>
            )}
            <div style={{ display: "flex", justifyContent: "center", gap: 8 }}>
              <Button
                variant="quiet"
                size="small"
                leadingIcon={<RotateCw size={13} strokeWidth={1.5} />}
                onClick={() => {
                  setRevealed(false);
                  setCardIdx((i) => i + 1);
                }}
              >
                Again
              </Button>
              <Button
                variant="primary"
                size="small"
                leadingIcon={<Check size={13} strokeWidth={1.5} />}
                onClick={() => {
                  void data.updateWordStatus(card.term, card.term, Math.min(4, card.status + 1) as Status);
                  setRevealed(false);
                  setCardIdx((i) => i + 1);
                }}
              >
                Promote word
              </Button>
            </div>
          </div>
        ) : (
          <div style={{ color: "var(--proto-fg-muted)", fontSize: 14 }}>
            Mark words in the reader to populate review cards.
          </div>
        )}
      </div>
    );
  }

  // Progress view
  const st = data.stats;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          borderRadius: 12,
          border: "1px solid var(--proto-hairline)",
          background: "var(--proto-canvas)",
          overflow: "hidden",
        }}
      >
        {[
          { label: "Known words", value: data.formatNumber(st?.known ?? 0) },
          { label: "Learning", value: data.formatNumber(st?.learning ?? 0) },
          { label: "Current streak", value: `${st?.streak.current ?? 0} d` },
          { label: "Lessons", value: data.formatNumber(st?.lessons ?? data.lessons.length) },
        ].map((item, idx) => (
          <div
            key={item.label}
            style={{
              padding: "16px 18px",
              borderInlineStart: idx > 0 ? "1px solid var(--proto-hairline)" : undefined,
            }}
          >
            <div style={{ fontSize: 12, color: "var(--proto-fg-muted)" }}>{item.label}</div>
            <div className="proto-num" style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em", marginTop: 4 }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReaderPageControls({ data }: { data: ProtoData }) {
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <IconButton
        variant="quiet"
        size="small"
        aria-label="Previous page"
        disabled={data.pageIdx <= 0}
        onClick={() => data.setPageIdx((p) => Math.max(0, p - 1))}
      >
        <ChevronLeft size={14} strokeWidth={1.5} />
      </IconButton>
      <span className="proto-num" style={{ fontSize: 12, color: "var(--proto-fg-muted)", minWidth: 44, textAlign: "center" }}>
        {data.pageIdx + 1} / {Math.max(1, data.pages.length)}
      </span>
      <IconButton
        variant="quiet"
        size="small"
        aria-label="Next page"
        disabled={data.pageIdx >= data.pages.length - 1}
        onClick={() => data.setPageIdx((p) => Math.min(data.pages.length - 1, p + 1))}
      >
        <ChevronRight size={14} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}

export function AudioPlayButton({ data }: { data: ProtoData }) {
  return (
    <IconButton
      variant="primary"
      size="small"
      aria-label={data.playing ? "Pause audio" : "Play audio"}
      onClick={() => data.setPlaying((p) => !p)}
    >
      {data.playing ? <Square size={12} strokeWidth={1.75} /> : <Play size={12} strokeWidth={1.75} />}
    </IconButton>
  );
}
