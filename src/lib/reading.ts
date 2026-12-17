import type { CSSProperties } from "react";
import { t } from "./i18n";
import { langInfo } from "./langs";
import { isWindows } from "./platform";

/**
 * Affichage des leçons : mise en page, police, taille, couleur de la page,
 * interligne, largeur. Réglé dans la leçon (bouton « Aa »).
 */

export type ReaderLayout = "pages" | "scroll";

export interface ReadFont {
  id: string;
  label: string;
  /** pile de polices : celles du Mac d'abord, des secours pour Windows et le navigateur */
  stack: string;
  kind: "serif" | "sans";
  /** police du Mac seulement : pas proposée sous Windows (elle y prendrait l'allure d'une autre) */
  mac?: boolean;
}

/** Polices de lecture principales (3 choix éditoriaux : Inter, Literata, Newsreader) + secours. */
export const READ_FONTS: ReadFont[] = [
  { id: "inter", label: "Inter", stack: '"Inter Variable", -apple-system, system-ui, sans-serif', kind: "sans" },
  { id: "literata", label: "Literata", stack: '"Literata Variable", Georgia, serif', kind: "serif" },
  { id: "newsreader", label: "Newsreader", stack: '"Newsreader Variable", "Literata Variable", Georgia, serif', kind: "serif" },
  { id: "pingfang", label: "PingFang SC", stack: "var(--font-chinese)", kind: "sans" },
  { id: "newyork", label: "New York", stack: 'ui-serif, "New York", Georgia, serif', kind: "serif", mac: true },
  { id: "palatino", label: "Palatino", stack: 'Palatino, "Palatino Linotype", "Book Antiqua", serif', kind: "serif" },
  {
    id: "system",
    get label() {
      return t("Système", "System");
    },
    stack: '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif',
    kind: "sans",
  },
];

/** Les 3 interlignes (Compact, Confort, Aéré). */
export const READER_SPACING_PRESETS = [
  { value: "1.55", label: () => t("Compact", "Compact") },
  { value: "1.8", label: () => t("Confort", "Comfortable") },
  { value: "2.1", label: () => t("Aéré", "Airy") },
] as const;

/** Polices proposées sur ce système (une police du Mac choisie avant reste lisible : `readFont`). */
export const readFonts = (): ReadFont[] => (isWindows ? READ_FONTS.filter((f) => !f.mac) : READ_FONTS);

export interface Paper {
  id: string;
  label: string;
  /** palette de base : claire ou sombre (couleurs des mots, lanterne) */
  base: "" | "light" | "dark";
  /** pastille du menu : fond et texte */
  swatch: [string, string];
}

/** Couleurs de page. « Auto » suit le thème de Milah (clair le jour, sombre le soir). */
export const PAPERS: Paper[] = [
  { id: "auto", label: "Auto", base: "", swatch: ["", ""] },
  {
    id: "paper",
    get label() {
      return t("Papier", "Paper");
    },
    base: "light",
    swatch: ["#fcfaf5", "#1f1b16"],
  },
  {
    id: "sepia",
    get label() {
      return t("Sépia", "Sepia");
    },
    base: "light",
    swatch: ["#f3e7cf", "#433423"],
  },
  {
    id: "dusk",
    get label() {
      return t("Crépuscule", "Dusk");
    },
    base: "dark",
    swatch: ["#2b2724", "#ebe3d7"],
  },
  {
    id: "night",
    get label() {
      return t("Nuit", "Night");
    },
    base: "dark",
    swatch: ["#17130f", "#eadfce"],
  },
  {
    id: "ink",
    get label() {
      return t("Encre", "Ink");
    },
    base: "dark",
    swatch: ["#050505", "#d6d0c6"],
  },
];

/** Largeur de la colonne de texte (sans les marges). */
export const WIDTHS: Record<string, number> = { narrow: 550, normal: 640, wide: 760 };

export type LanternStyle = "read-along" | "highlight" | "underline";
export type ReaderTextAlign = "left" | "justify";

export function resolveLanternStyle(value: string | undefined): LanternStyle {
  if (value === "read-along" || value === "underline" || value === "highlight") return value;
  return "read-along";
}

export function readerTextAlign(settings: Record<string, string>, rtl = false): ReaderTextAlign {
  if (rtl) return "left";
  return settings.reader_text_align === "justify" ? "justify" : "left";
}

/** Panneau du mot : à droite du texte, flottant au-dessus du mot touché, ou selon la place. */
export type PanelMode = "auto" | "side" | "float";

export const panelMode = (v: string | undefined): PanelMode => (v === "side" || v === "float" ? v : "auto");

export function panelOptions(): { value: PanelMode; label: string }[] {
  return [
    { value: "auto", label: "Auto" },
    { value: "side", label: t("À droite", "Docked") },
    { value: "float", label: t("Flottant", "Floating") },
  ];
}

/**
 * Largeur du lecteur sous laquelle le panneau « Auto » flotte : la colonne, les
 * flèches et de l'air de part et d'autre, plus le panneau (360 px). Sur un écran
 * de 13 pouces avec la barre latérale, le texte prend alors toute la place.
 */
export const roomForSidePanel = (colW: number) => colW + 620;

export const ANNOTATION_LINE_HEIGHT = 2.85;

export const LANG_SCOPED_STUDY_SETTINGS = [
  "reader_lantern_translate",
  "reader_hover_translation",
  "reader_keep_hover_translations",
  "reader_inline_translations",
  "reader_click_known_cycle",
] as const;

export type LangStudySetting = (typeof LANG_SCOPED_STUDY_SETTINGS)[number];

export function langStudyKey(base: LangStudySetting, lang?: string): string {
  return lang ? `${base}_${lang}` : base;
}

/**
 * Study & translation modes are scoped per language so turning on a mode in
 * Mandarin never leaks into Italian, Spanish, French, or Hebrew.
 * Pre-scoping global keys only migrate into Mandarin ("zh").
 */
export function langStudyFlag(settings: Record<string, string>, base: LangStudySetting, lang?: string): boolean {
  if (lang) {
    const scoped = settings[langStudyKey(base, lang)];
    if (scoped !== undefined) return scoped === "1";
    return lang === "zh" && settings[base] === "1";
  }
  return settings[base] === "1";
}

export function readerAnnotationSpacing(settings: Record<string, string>, lang?: string) {
  return (
    langStudyFlag(settings, "reader_inline_translations", lang) ||
    langStudyFlag(settings, "reader_click_known_cycle", lang) ||
    langStudyFlag(settings, "reader_hover_translation", lang) ||
    langStudyFlag(settings, "reader_lantern_translate", lang)
  );
}

export const SIZE_MIN = 12;
export const SIZE_MAX = 40;

/** Réglages de l'affichage et leurs valeurs d'origine (« Rétablir », DEFAULTS du store). */
export const LOOK_DEFAULTS: Record<string, string> = {
  // "pages" : pages qui tiennent dans l'écran, sans défilement ; "scroll" : une longue page à faire défiler
  reader_layout: "scroll",
  reader_highlight_word: "1",
  reader_highlight_paragraph: "0",
  reader_lantern_style: "read-along",
  reader_text_align: "left",
  reader_contents_open: "1",
  reader_resume_rewind: "0",
  read_font: "inter",
  font_size: "14",
  line_height: "1.8",
  reader_inline_translations: "0",
  reader_hover_translation: "0",
  reader_keep_hover_translations: "0",
  reader_lantern_translate: "0",
  read_width: "narrow",
  // couleur de la page : "auto" suit le thème de Milah
  read_paper: "auto",
  word_style: "line",
  blur_known_words: "0",
  chinese_pinyin_only: "0",
  chinese_pinyin_syllables: "0",
  chinese_pinyin: "1",
  chinese_gloss: "1",
  chunk_mode: "0",
  chunk_size: "medium",
  chunk_boundaries: "shaded",
  chunk_english: "1",
  chunk_blur_english: "0",
  // panneau du mot : "float" en mode Immersive (contrôlé via ⌃⌘I pour fixer à droite)
  word_panel: "float",
};

/** Vitesses de lecture : audio et vidéo, ou voix (réglages `media_rate` et `tts_rate`). */
export function playbackRates(media: boolean): string[] {
  return media ? ["0.75", "1", "1.5", "2"] : ["0.75", "0.85", "0.95", "1.1"];
}

export function readFont(id: string | undefined): ReadFont {
  const fontId = id === "georgia" ? "inter" : id;
  return READ_FONTS.find((f) => f.id === fontId) ?? READ_FONTS[0];
}

export function paper(id: string | undefined): Paper {
  return PAPERS.find((p) => p.id === id) ?? PAPERS[0];
}

export interface Look {
  layout: ReaderLayout;
  font: ReadFont;
  size: number;
  lineHeight: number;
  width: number;
  paper: Paper;
  /** classes de la racine du lecteur (couleur de la page) */
  className: string;
  /** variables CSS partagées par la page, sa mesure et le menu */
  style: CSSProperties;
}

export const fontSizeKey = (lang: string) => `font_size_${lang}`;

export function readerFontSize(s: Record<string, string>, lang: string): number {
  const size = Number(s[fontSizeKey(lang)]) || Number(s.font_size) || Number(LOOK_DEFAULTS.font_size);
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, size));
}

export function readerProfile(settings: Record<string, string>, lang: string) {
  return {
    sizeKey: fontSizeKey(lang),
    size: readerFontSize(settings, lang),
    layout: (settings.reader_layout === "scroll" ? "scroll" : "pages") as ReaderLayout,
    font: readFont(settings.read_font),
    lineHeight: Number(settings.line_height) || 1.75,
    width: settings.read_width || "normal",
    paper: paper(settings.read_paper),
    panel: panelMode(settings.word_panel),
  };
}

export function readerLook(s: Record<string, string>, lang: string): Look {
  const { layout, font, size, lineHeight: preferredLineHeight, width: widthKey, paper: p } = readerProfile(s, lang);
  const lineHeight = Math.max(
    preferredLineHeight,
    lang === "he" ? 1.8 : 0,
    (readerAnnotationSpacing(s, lang) || (lang === "zh" && s.chinese_pinyin_only === "1")) ? ANNOTATION_LINE_HEIGHT : 0,
  );
  const width = WIDTHS[widthKey] ?? WIDTHS.normal;
  return {
    layout,
    font,
    size,
    lineHeight,
    width,
    paper: p,
    className: p.base ? `paper-${p.base} paper-${p.id}` : "",
    style: {
      ["--read-size" as string]: `${size}px`,
      ["--read-lh" as string]: lineHeight,
      ["--read-font" as string]: font.stack,
      ["--col-w" as string]: `${width}px`,
    },
  };
}

/** Deux lettres dans l'écriture de la langue, pour montrer une police (« Aa », « Пр », « こん »). */
export function glyphSample(lang: string): string {
  const hello = langInfo(lang).hello;
  if (/^\p{Script=Latin}/u.test(hello)) return "Aa";
  const seg = new Intl.Segmenter(lang, { granularity: "grapheme" });
  return Array.from(seg.segment(hello), (g) => g.segment)
    .slice(0, 2)
    .join("");
}
