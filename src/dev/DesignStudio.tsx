import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, type View } from "../lib/store";
import type { LangCode } from "../lib/types";
import "./design-studio.css";

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Annotation {
  id: string;
  tag: string;
  label: string;
  selector: string;
  reactTree: string;
  computed: string;
  rect: RectBox;
  note: string;
}

interface HoverTarget {
  el: HTMLElement;
  rect: RectBox;
  label: string;
}

interface DialRange {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  scope: "root" | "reader";
  fallback: string;
}

interface DialColor {
  key: string;
  label: string;
  hasAlpha: boolean;
  mirrorReader: boolean;
}

const STORAGE_ANN_KEY = "milah-dev-annotations";

const RANGE_DIALS: DialRange[] = [
  { key: "--sidebar-w", label: "--sidebar-w", min: 180, max: 300, step: 2, unit: "px", scope: "root", fallback: "244px" },
  { key: "--panel-w", label: "--panel-w", min: 260, max: 460, step: 4, unit: "px", scope: "root", fallback: "360px" },
  { key: "--titlebar-h", label: "--titlebar-h", min: 36, max: 64, step: 2, unit: "px", scope: "root", fallback: "52px" },
  { key: "--radius-s", label: "--radius-s", min: 0, max: 14, step: 1, unit: "px", scope: "root", fallback: "8px" },
  { key: "--radius-m", label: "--radius-m", min: 0, max: 20, step: 1, unit: "px", scope: "root", fallback: "12px" },
  { key: "--radius-l", label: "--radius-l", min: 0, max: 28, step: 1, unit: "px", scope: "root", fallback: "18px" },
  { key: "--radius-xl", label: "--radius-xl", min: 0, max: 32, step: 1, unit: "px", scope: "root", fallback: "24px" },
  { key: "--read-size", label: "--read-size", min: 16, max: 32, step: 1, unit: "px", scope: "reader", fallback: "23px" },
  { key: "--read-lh", label: "--read-lh", min: 1.3, max: 2.2, step: 0.05, unit: "", scope: "reader", fallback: "1.75" },
  { key: "--col-w", label: "--col-w", min: 520, max: 880, step: 10, unit: "px", scope: "reader", fallback: "624px" },
];

const COLOR_DIALS: DialColor[] = [
  { key: "--bg", label: "--bg", hasAlpha: false, mirrorReader: true },
  { key: "--bg-elev", label: "--bg-elev", hasAlpha: false, mirrorReader: true },
  { key: "--side", label: "--side", hasAlpha: false, mirrorReader: false },
  { key: "--panel", label: "--panel", hasAlpha: false, mirrorReader: true },
  { key: "--accent", label: "--accent", hasAlpha: false, mirrorReader: false },
  { key: "--border", label: "--border", hasAlpha: true, mirrorReader: true },
  { key: "--border-strong", label: "--border-strong", hasAlpha: true, mirrorReader: true },
];

const COLOR_KEYS = new Set(COLOR_DIALS.map((c) => c.key));
const READER_RANGE_KEYS = new Set(RANGE_DIALS.filter((d) => d.scope === "reader").map((d) => d.key));
const READER_COLOR_KEYS = new Set(COLOR_DIALS.filter((c) => c.mirrorReader).map((c) => c.key));

const QUICK_VIEWS: View[] = ["library", "reader", "training", "vocab", "progress", "discover", "playlists", "settings"];
const QUICK_LANGS: LangCode[] = ["fr", "he", "zh"];

function loadSavedAnnotations(): Annotation[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_ANN_KEY);
    if (raw) return JSON.parse(raw) as Annotation[];
  } catch {
    /* ignore storage failures */
  }
  return [];
}

function saveAnnotations(list: Annotation[]) {
  try {
    sessionStorage.setItem(STORAGE_ANN_KEY, JSON.stringify(list));
  } catch {
    /* ignore storage failures */
  }
}

function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  }
  fallbackCopy(text);
  return Promise.resolve();
}

function fallbackCopy(text: string) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
}

function parseCssColor(value: string): { hex: string; alpha: number } | null {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return { hex: trimmed.toLowerCase(), alpha: 1 };
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.split("");
    return { hex: `#${r}${r}${g}${g}${b}${b}`.toLowerCase(), alpha: 1 };
  }
  const m = trimmed.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*(?:\.\d+)?%?))?\s*\)$/i);
  if (!m) return null;
  const hex = [m[1], m[2], m[3]]
    .map((n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, "0"))
    .join("");
  let alpha = 1;
  if (m[4] !== undefined) {
    alpha = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (!Number.isFinite(alpha)) alpha = 1;
    alpha = Math.max(0, Math.min(1, alpha));
  }
  return { hex: `#${hex}`, alpha };
}

function formatCssColor(hex: string, alpha: number): string {
  const cleanHex = hex.trim().toLowerCase();
  const clamped = Math.max(0, Math.min(1, alpha));
  if (clamped >= 0.995) return cleanHex;
  const m = cleanHex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/);
  if (!m) return cleanHex;
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(3))})`;
}

function getReactTree(el: HTMLElement): string {
  const rec = el as unknown as Record<string, unknown>;
  const fiberKey = Object.keys(rec).find((k) => k.startsWith("__reactFiber$"));
  if (!fiberKey) return "(none)";
  interface FiberLike {
    type?: unknown;
    return?: FiberLike | null;
  }
  let cur = rec[fiberKey] as FiberLike | null | undefined;
  const names: string[] = [];
  let steps = 0;
  while (cur && steps < 40 && names.length < 8) {
    steps++;
    const t = cur.type;
    let name = "";
    if (typeof t === "function") {
      const fn = t as { displayName?: string; name?: string };
      name = fn.displayName || fn.name || "";
    } else if (t && typeof t === "object") {
      const obj = t as { displayName?: string; render?: { displayName?: string; name?: string } };
      name = obj.displayName || obj.render?.displayName || obj.render?.name || "";
    }
    if (name && !name.startsWith("Motion") && name !== "Anonymous" && names[0] !== name) {
      names.unshift(name);
    }
    cur = cur.return;
  }
  return names.length ? names.map((n) => `<${n}>`).join(" ") : "(host only)";
}

function buildSelector(el: HTMLElement): string {
  const parts: string[] = [];
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body && parts.length < 4) {
    if (cur.id) {
      parts.unshift(`#${CSS.escape(cur.id)}`);
      break;
    }
    const tag = cur.tagName.toLowerCase();
    const classes = Array.from(cur.classList)
      .filter((c) => !c.startsWith("mds-"))
      .slice(0, 2)
      .map((c) => `.${CSS.escape(c)}`)
      .join("");
    let nth = "";
    if (cur.parentElement && !classes) {
      const siblings = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur!.tagName);
      if (siblings.length > 1) nth = `:nth-of-type(${siblings.indexOf(cur) + 1})`;
    }
    parts.unshift(`${tag}${classes}${nth}`);
    cur = cur.parentElement;
  }
  return parts.join(" > ");
}

function shortElementLabel(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const cls = Array.from(el.classList)
    .filter((c) => !c.startsWith("mds-"))
    .slice(0, 2)
    .map((c) => `.${c}`)
    .join("");
  const txt = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 32);
  return txt ? `${tag}${cls} [${txt}]` : `${tag}${cls}`;
}

function readBorderSnapshot(cs: CSSStyleDeclaration): string {
  const sides = [
    { w: cs.borderTopWidth, s: cs.borderTopStyle, c: cs.borderTopColor },
    { w: cs.borderBottomWidth, s: cs.borderBottomStyle, c: cs.borderBottomColor },
    { w: cs.borderLeftWidth, s: cs.borderLeftStyle, c: cs.borderLeftColor },
    { w: cs.borderRightWidth, s: cs.borderRightStyle, c: cs.borderRightColor },
  ];
  const active = sides.find((side) => parseFloat(side.w) > 0 && side.s !== "none");
  if (!active) return "";
  const parsed = parseCssColor(active.c);
  if (parsed && parsed.alpha === 0) return "";
  const colorLabel = parsed ? formatCssColor(parsed.hex, parsed.alpha) : active.c;
  return `bdr ${active.w} ${colorLabel}`;
}

function readComputedSnapshot(el: HTMLElement): string {
  const cs = getComputedStyle(el);
  const font = cs.fontFamily.split(",")[0]?.replace(/["']/g, "").trim() || "system";
  const weight = cs.fontWeight && cs.fontWeight !== "400" ? ` w${cs.fontWeight}` : "";
  const fgParsed = parseCssColor(cs.color);
  const fgLabel = fgParsed ? formatCssColor(fgParsed.hex, fgParsed.alpha) : cs.color;
  const bgParsed = parseCssColor(cs.backgroundColor);
  const bgLabel = bgParsed && bgParsed.alpha > 0 ? `bg ${formatCssColor(bgParsed.hex, bgParsed.alpha)}` : "";
  const borderLabel = readBorderSnapshot(cs);
  const gapLabel = cs.gap && cs.gap !== "normal" && cs.gap !== "0px" ? `gap ${cs.gap}` : "";

  const parts = [
    `${cs.fontSize}/${cs.lineHeight} ${font}${weight}`,
    fgLabel ? `fg ${fgLabel}` : "",
    bgLabel,
    borderLabel,
    cs.padding !== "0px" ? `pad ${cs.padding}` : "",
    gapLabel,
    cs.borderRadius !== "0px" ? `rad ${cs.borderRadius}` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

function clampPopoverPos(rect: RectBox): { left: number; top: number } {
  const w = 340;
  const h = 250;
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - w - 12));
  const below = rect.top + rect.height + 10;
  const top = below + h < window.innerHeight - 12 ? below : Math.max(12, rect.top - h - 10);
  return { left, top };
}

export function DesignStudio({ isTauri = false }: { isTauri?: boolean }) {
  const view = useApp((s) => s.view);
  const theme = useApp((s) => s.settings.theme);
  const lang = useApp((s) => s.lang());

  const [annotateOn, setAnnotateOn] = useState(false);
  const [dialsOn, setDialsOn] = useState(false);
  const [freezeOn, setFreezeOn] = useState(false);
  const [hover, setHover] = useState<HoverTarget | null>(null);

  const [annotations, setAnnotations] = useState<Annotation[]>(loadSavedAnnotations);
  const [activeAnnId, setActiveAnnId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const overridesRef = useRef<Record<string, string>>({});
  const readerNativeRef = useRef<Record<string, string>>({});
  const [baselineVals, setBaselineVals] = useState<Record<string, string>>({});
  const prevThemeRef = useRef(theme);
  const [, setTick] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    saveAnnotations(annotations);
  }, [annotations]);

  useEffect(() => {
    document.documentElement.classList.toggle("mds-freeze-motion", freezeOn);
    return () => {
      document.documentElement.classList.remove("mds-freeze-motion");
    };
  }, [freezeOn]);

  const writeTokenToDom = useCallback((key: string, val: string) => {
    document.documentElement.style.setProperty(key, val);
    if (READER_RANGE_KEYS.has(key) || READER_COLOR_KEYS.has(key)) {
      document.querySelector<HTMLElement>(".reader")?.style.setProperty(key, val);
    }
  }, []);

  const clearTokenFromDom = useCallback((key: string, readerEl: HTMLElement | null) => {
    document.documentElement.style.removeProperty(key);
    if (!readerEl) return;
    if (READER_RANGE_KEYS.has(key)) {
      const nativeVal = readerNativeRef.current[key];
      if (nativeVal) readerEl.style.setProperty(key, nativeVal);
      else readerEl.style.removeProperty(key);
    } else if (READER_COLOR_KEYS.has(key)) {
      readerEl.style.removeProperty(key);
    }
  }, []);

  const readBaseline = useCallback(() => {
    const active = { ...overridesRef.current };
    const readerEl = document.querySelector<HTMLElement>(".reader");

    // Temporarily clear our inline overrides so computed styles reflect true stylesheet values
    for (const k of Object.keys(active)) {
      clearTokenFromDom(k, readerEl);
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const readerStyle = readerEl ? getComputedStyle(readerEl) : null;
    const next: Record<string, string> = {};

    for (const d of RANGE_DIALS) {
      if (d.scope === "reader" && readerEl && readerStyle) {
        const rawReader = readerStyle.getPropertyValue(d.key).trim() || d.fallback;
        readerNativeRef.current[d.key] = rawReader;
        next[d.key] = rawReader;
      } else {
        const raw = rootStyle.getPropertyValue(d.key).trim();
        next[d.key] = raw || d.fallback;
      }
    }

    for (const c of COLOR_DIALS) {
      const raw = rootStyle.getPropertyValue(c.key).trim();
      const parsed = parseCssColor(raw);
      next[c.key] = parsed ? formatCssColor(parsed.hex, c.hasAlpha ? parsed.alpha : 1) : raw;
    }

    // Re-apply active overrides
    for (const [k, v] of Object.entries(active)) {
      writeTokenToDom(k, v);
    }

    setBaselineVals(next);
  }, [clearTokenFromDom, writeTokenToDom]);

  // Clear color overrides when switching between light & dark themes so colors don't leak across themes
  useEffect(() => {
    if (prevThemeRef.current === theme) return;
    prevThemeRef.current = theme;
    const readerEl = document.querySelector<HTMLElement>(".reader");
    const nextOverrides: Record<string, string> = {};
    let changed = false;
    for (const [k, v] of Object.entries(overridesRef.current)) {
      if (COLOR_KEYS.has(k)) {
        clearTokenFromDom(k, readerEl);
        changed = true;
      } else {
        nextOverrides[k] = v;
      }
    }
    if (changed) {
      overridesRef.current = nextOverrides;
      setOverrides(nextOverrides);
    }
  }, [theme, clearTokenFromDom]);

  useEffect(() => {
    if (dialsOn) readBaseline();
  }, [dialsOn, view, theme, readBaseline]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.code === "KeyA") {
        e.preventDefault();
        setAnnotateOn((v) => !v);
        setHover(null);
      } else if (e.altKey && e.shiftKey && e.code === "KeyD") {
        e.preventDefault();
        setDialsOn((v) => !v);
      } else if (e.key === "Escape") {
        if (activeAnnId) {
          const current = annotations.find((a) => a.id === activeAnnId);
          if (current && !current.note.trim() && !draftNote.trim()) {
            setAnnotations((prev) => prev.filter((a) => a.id !== activeAnnId));
          }
          setActiveAnnId(null);
        } else if (annotateOn) {
          setAnnotateOn(false);
          setHover(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activeAnnId, annotateOn, annotations, draftNote]);

  useEffect(() => {
    if (!annotateOn) {
      setHover(null);
      return;
    }
    const onMove = (e: MouseEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      if (!el || el.closest("[data-mds-ignore='true']") || el === document.documentElement || el === document.body) {
        setHover(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setHover({
        el,
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        label: `${shortElementLabel(el)} · ${Math.round(r.width)}×${Math.round(r.height)}`,
      });
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest("[data-mds-ignore='true']")) return;
      e.preventDefault();
      e.stopPropagation();
      const r = target.getBoundingClientRect();
      const ann: Annotation = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tag: target.tagName.toLowerCase(),
        label: shortElementLabel(target),
        selector: buildSelector(target),
        reactTree: getReactTree(target),
        computed: readComputedSnapshot(target),
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        note: "",
      };
      setAnnotations((prev) => [...prev, ann]);
      setActiveAnnId(ann.id);
      setDraftNote("");
      setAnnotateOn(false);
      setHover(null);
      setTimeout(() => textareaRef.current?.focus(), 20);
    };
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [annotateOn]);

  useEffect(() => {
    if (!annotations.length) return;
    const refresh = () => setTick((t) => t + 1);
    window.addEventListener("resize", refresh);
    window.addEventListener("scroll", refresh, true);
    return () => {
      window.removeEventListener("resize", refresh);
      window.removeEventListener("scroll", refresh, true);
    };
  }, [annotations.length]);

  const activeAnn = useMemo(() => annotations.find((a) => a.id === activeAnnId) ?? null, [annotations, activeAnnId]);

  const resolvedRect = (ann: Annotation): RectBox => {
    try {
      const el = document.querySelector<HTMLElement>(ann.selector);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    } catch {
      /* fallback to stored rect */
    }
    return ann.rect;
  };

  const saveActiveNote = () => {
    if (!activeAnn) return;
    const trimmed = draftNote.trim();
    if (!trimmed) {
      setAnnotations((prev) => prev.filter((a) => a.id !== activeAnn.id));
    } else {
      setAnnotations((prev) => prev.map((a) => (a.id === activeAnn.id ? { ...a, note: trimmed } : a)));
    }
    setActiveAnnId(null);
  };

  const deleteAnn = (id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
    if (activeAnnId === id) setActiveAnnId(null);
  };

  const flashCopy = (label: string) => {
    setCopiedMsg(label);
    window.setTimeout(() => setCopiedMsg((cur) => (cur === label ? null : cur)), 1800);
  };

  const copyMarkdown = async () => {
    const resolvedTheme = document.documentElement.dataset.theme || theme || "light";
    const lines = [
      "## Milah UI Feedback",
      `**View:** \`${view}\` · **Theme:** \`${resolvedTheme}\` · **Lang:** \`${lang}\` · **Viewport:** \`${window.innerWidth}×${window.innerHeight}\``,
      "",
    ];
    annotations.forEach((a, i) => {
      const r = resolvedRect(a);
      lines.push(`### ${i + 1}. ${a.label}`);
      lines.push(`- **React:** \`${a.reactTree}\``);
      lines.push(`- **Selector:** \`${a.selector}\``);
      lines.push(`- **Rect:** \`${Math.round(r.left)}, ${Math.round(r.top)} · ${Math.round(r.width)}×${Math.round(r.height)}px\``);
      lines.push(`- **Computed:** \`${a.computed}\``);
      lines.push(`- **Feedback:** ${a.note || "(no note yet)"}`);
      lines.push("");
    });
    await copyText(lines.join("\n"));
    flashCopy("Markdown copied");
  };

  const applyToken = (key: string, val: string) => {
    if (READER_RANGE_KEYS.has(key) && !(key in readerNativeRef.current)) {
      const readerEl = document.querySelector<HTMLElement>(".reader");
      if (readerEl) {
        const inlineVal = readerEl.style.getPropertyValue(key).trim();
        const computedVal = getComputedStyle(readerEl).getPropertyValue(key).trim();
        readerNativeRef.current[key] = inlineVal || computedVal;
      }
    }
    writeTokenToDom(key, val);
    const next = { ...overridesRef.current, [key]: val };
    overridesRef.current = next;
    setOverrides(next);
  };

  const resetTokens = () => {
    const readerEl = document.querySelector<HTMLElement>(".reader");
    for (const k of Object.keys(overridesRef.current)) {
      clearTokenFromDom(k, readerEl);
    }
    overridesRef.current = {};
    setOverrides({});
  };

  const diffEntries = useMemo(
    () => Object.entries(overrides).filter(([k, v]) => baselineVals[k] !== v),
    [overrides, baselineVals],
  );

  const copyCssDiff = async () => {
    const rootEntries = diffEntries.filter(([k]) => !READER_RANGE_KEYS.has(k));
    const readerEntries = diffEntries.filter(([k]) => READER_RANGE_KEYS.has(k));
    const blocks: string[] = [];

    if (rootEntries.length) {
      const rootSelector = document.documentElement.dataset.theme === "dark" ? ':root[data-theme="dark"]' : ":root";
      blocks.push(`${rootSelector} {\n${rootEntries.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`);
    }
    if (readerEntries.length) {
      blocks.push(`.reader {\n${readerEntries.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`);
    }

    const body = blocks.length ? blocks.join("\n\n") : "/* No token overrides yet */";
    await copyText(body);
    flashCopy("CSS copied");
  };

  const currentVal = (key: string): string => overrides[key] ?? baselineVals[key] ?? "";

  const reloadSampleDb = async () => {
    try {
      const res = await fetch("/__dev/sample-db.json");
      if (!res.ok) return;
      const text = await res.text();
      if (text) {
        localStorage.setItem("milah-mock-db", text);
        window.location.reload();
      }
    } catch {
      /* ignore reload error */
    }
  };

  const quickJumpView = async (target: View) => {
    const st = useApp.getState();
    if (target === "reader" && !st.lessonId) {
      const { api } = await import("../lib/api");
      const list = await api().lessonsList(st.lang());
      if (list[0]) {
        st.openLesson(list[0].id);
        return;
      }
    }
    st.go(target);
  };

  return (
    <div className="mds-root" data-mds-ignore="true">
      {hover && (
        <>
          <div
            className="mds-hover-box"
            style={{ left: hover.rect.left, top: hover.rect.top, width: hover.rect.width, height: hover.rect.height }}
          />
          <div
            className="mds-hover-label"
            style={{
              left: Math.max(8, Math.min(hover.rect.left, window.innerWidth - 260)),
              top: hover.rect.top > 28 ? hover.rect.top - 24 : hover.rect.top + hover.rect.height + 6,
            }}
          >
            {hover.label}
          </div>
        </>
      )}

      {annotations.map((ann, idx) => {
        const r = resolvedRect(ann);
        return (
          <button
            key={ann.id}
            type="button"
            className={`mds-pin ${ann.id === activeAnnId ? "selected" : ""}`}
            style={{ left: Math.max(14, r.left + 8), top: Math.max(14, r.top + 8) }}
            title={ann.note || ann.label}
            onClick={() => {
              setActiveAnnId(ann.id);
              setDraftNote(ann.note);
              setTimeout(() => textareaRef.current?.focus(), 20);
            }}
          >
            {idx + 1}
          </button>
        );
      })}

      {activeAnn && (() => {
        const pos = clampPopoverPos(resolvedRect(activeAnn));
        return (
          <div className="mds-popover" style={{ left: pos.left, top: pos.top }}>
            <div className="mds-popover-head">
              <strong style={{ fontSize: 12 }}>{activeAnn.label}</strong>
              <button type="button" className="mds-btn" onClick={() => setActiveAnnId(null)}>
                Close
              </button>
            </div>
            <div className="mds-mono">{activeAnn.reactTree}</div>
            <div className="mds-meta-line">{activeAnn.selector}</div>
            <div className="mds-meta-line">{activeAnn.computed}</div>
            <textarea
              ref={textareaRef}
              className="mds-textarea"
              placeholder="What should change here?"
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  saveActiveNote();
                }
              }}
            />
            <div className="mds-row-between">
              <button type="button" className="mds-btn danger" onClick={() => deleteAnn(activeAnn.id)}>
                Delete
              </button>
              <div className="mds-row">
                <button type="button" className="mds-btn primary" onClick={saveActiveNote}>
                  Save (⌘↵)
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {dialsOn && (
        <aside className="mds-drawer">
          <div className="mds-drawer-head">
            <strong>Milah Token Dials</strong>
            <button type="button" className="mds-btn" onClick={() => setDialsOn(false)}>
              Close
            </button>
          </div>

          <div className="mds-drawer-body">
            <div className="mds-section">
              <span className="mds-section-title">App Quick Switch</span>
              <div className="mds-row">
                <button
                  type="button"
                  className="mds-btn"
                  onClick={() => void useApp.getState().setSetting("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark")}
                >
                  Theme: {document.documentElement.dataset.theme === "dark" ? "Dark" : "Light"}
                </button>
                {QUICK_LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    className={`mds-btn ${lang === l ? "primary" : ""}`}
                    onClick={() => void useApp.getState().setSetting("lang", l)}
                  >
                    {l.toUpperCase()}
                  </button>
                ))}
              </div>
              <select
                className="mds-select"
                value={view}
                onChange={(e) => void quickJumpView(e.target.value as View)}
                aria-label="Jump to Milah view"
              >
                {QUICK_VIEWS.map((v) => (
                  <option key={v} value={v}>
                    View: {v}
                  </option>
                ))}
              </select>
              {!isTauri && (
                <button type="button" className="mds-btn" onClick={() => void reloadSampleDb()}>
                  Reload Sample DB
                </button>
              )}
            </div>

            <div className="mds-section">
              <span className="mds-section-title">Layout & Radii</span>
              {RANGE_DIALS.filter((d) => d.scope === "root").map((d) => {
                const raw = currentVal(d.key);
                const num = parseFloat(raw) || d.min;
                return (
                  <label key={d.key} className="mds-dial-row">
                    <span className="mds-dial-label">{d.label}</span>
                    <span className="mds-dial-val">
                      {d.step < 1 ? num.toFixed(2) : Math.round(num)}
                      {d.unit}
                    </span>
                    <input
                      type="range"
                      className="mds-range"
                      min={d.min}
                      max={d.max}
                      step={d.step}
                      value={num}
                      onChange={(e) => applyToken(d.key, `${e.target.value}${d.unit}`)}
                    />
                  </label>
                );
              })}
            </div>

            <div className="mds-section">
              <span className="mds-section-title">Reader Typography & Column</span>
              {RANGE_DIALS.filter((d) => d.scope === "reader").map((d) => {
                const raw = currentVal(d.key);
                const num = parseFloat(raw) || d.min;
                return (
                  <label key={d.key} className="mds-dial-row">
                    <span className="mds-dial-label">{d.label}</span>
                    <span className="mds-dial-val">
                      {d.step < 1 ? num.toFixed(2) : Math.round(num)}
                      {d.unit}
                    </span>
                    <input
                      type="range"
                      className="mds-range"
                      min={d.min}
                      max={d.max}
                      step={d.step}
                      value={num}
                      onChange={(e) => applyToken(d.key, `${e.target.value}${d.unit}`)}
                    />
                  </label>
                );
              })}
            </div>

            <div className="mds-section">
              <span className="mds-section-title">Surfaces, Borders & Accent</span>
              {COLOR_DIALS.map((c) => {
                const raw = currentVal(c.key);
                const parsed = parseCssColor(raw) ?? { hex: "#3159ad", alpha: c.hasAlpha ? 0.12 : 1 };
                const displayVal = c.hasAlpha ? formatCssColor(parsed.hex, parsed.alpha) : parsed.hex;
                return (
                  <div key={c.key} className={c.hasAlpha ? "mds-alpha-dial" : "mds-color-row"}>
                    <div className="mds-color-row">
                      <span className="mds-dial-label">{c.label}</span>
                      <div className="mds-row">
                        <span className="mds-dial-val">{c.hasAlpha ? `${parsed.hex} · ${Math.round(parsed.alpha * 100)}%` : displayVal}</span>
                        <input
                          type="color"
                          className="mds-color-input"
                          aria-label={`${c.label} color`}
                          value={parsed.hex}
                          onChange={(e) => applyToken(c.key, c.hasAlpha ? formatCssColor(e.target.value, parsed.alpha) : e.target.value)}
                        />
                      </div>
                    </div>
                    {c.hasAlpha && (
                      <input
                        type="range"
                        className="mds-range"
                        aria-label={`${c.label} opacity`}
                        min={0}
                        max={1}
                        step={0.01}
                        value={parsed.alpha}
                        onChange={(e) => applyToken(c.key, formatCssColor(parsed.hex, Number(e.target.value)))}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {annotations.length > 0 && (
              <div className="mds-section">
                <div className="mds-row-between">
                  <span className="mds-section-title">Annotations ({annotations.length})</span>
                  <button
                    type="button"
                    className="mds-btn danger"
                    onClick={() => {
                      setAnnotations([]);
                      setActiveAnnId(null);
                    }}
                  >
                    Clear
                  </button>
                </div>
                <div className="mds-ann-list">
                  {annotations.map((a, i) => (
                    <div
                      key={a.id}
                      className="mds-ann-item"
                      onClick={() => {
                        setActiveAnnId(a.id);
                        setDraftNote(a.note);
                      }}
                    >
                      <div className="mds-row-between">
                        <strong>
                          #{i + 1} {a.label}
                        </strong>
                      </div>
                      <span className="mds-meta-line">{a.note || "(empty note)"}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="mds-drawer-foot">
            <button type="button" className="mds-btn" onClick={resetTokens}>
              Reset
            </button>
            <button type="button" className="mds-btn primary" style={{ flex: 1 }} onClick={() => void copyCssDiff()}>
              {copiedMsg === "CSS copied" ? "Copied!" : `Copy CSS Diff (${diffEntries.length})`}
            </button>
          </div>
        </aside>
      )}

      <div className="mds-dock">
        <button
          type="button"
          className={`mds-dock-btn ${annotateOn ? "active" : ""}`}
          title="Click elements to annotate (Alt+Shift+A)"
          onClick={() => setAnnotateOn((v) => !v)}
        >
          Annotate {annotations.length > 0 && <span className="mds-badge">{annotations.length}</span>}
        </button>

        {annotations.length > 0 && (
          <button type="button" className="mds-dock-btn" onClick={() => void copyMarkdown()}>
            {copiedMsg === "Markdown copied" ? "Copied!" : "Copy MD"}
          </button>
        )}

        <span className="mds-sep" />

        <button
          type="button"
          className={`mds-dock-btn ${dialsOn ? "active" : ""}`}
          title="Live token dials (Alt+Shift+D)"
          onClick={() => setDialsOn((v) => !v)}
        >
          Dials
        </button>

        <button
          type="button"
          className={`mds-dock-btn warn ${freezeOn ? "active" : ""}`}
          title="Pause CSS transitions & animations"
          onClick={() => setFreezeOn((v) => !v)}
        >
          {freezeOn ? "Frozen" : "Freeze"}
        </button>
      </div>
    </div>
  );
}
