import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Segmented, Switch } from "../../components/ui";
import { t } from "../../lib/i18n";
import {
  CURATED_READ_FONTS,
  glyphSample,
  PAPERS,
  panelOptions,
  READER_SIZE_PRESETS,
  READER_SPACING_PRESETS,
  readerProfile,
  readFonts,
  SIZE_MAX,
  SIZE_MIN,
  type ReaderLayout,
} from "../../lib/reading";
import { MilahSegmented } from "../../components/milah";
import { useApp } from "../../lib/store";
import { ChineseStudyOptions } from "./ChineseStudy";

const RING = { type: "spring", stiffness: 520, damping: 40 } as const;

export function ChunkModeOptions({ compact = false }: { compact?: boolean }) {
  const enabled = useApp((s) => s.settings.chunk_mode === "1");
  const notes = useApp((s) => s.settings.chunk_english !== "0");
  const revealNotes = useApp((s) => s.settings.chunk_blur_english === "1");
  const set = useApp((s) => s.setSetting);
  const row = compact ? "look-row" : "set-row";
  const modeLabel = t("Mode expressions", "Chunk mode");
  const size = useApp((s) => s.settings.chunk_size || "medium");
  const boundaries = useApp((s) => s.settings.chunk_boundaries || "shaded");
  return (
    <>
      <div className={row}>
        <span>{modeLabel}</span>
        <Switch label={modeLabel} on={enabled} onChange={(v) => void set("chunk_mode", v ? "1" : "0")} />
      </div>
      {enabled && (
        <>
          <div className={`${row} chunk-setting`}>
            <span>{t("Taille des expressions", "Chunk size")}</span>
            <Segmented id={compact ? "pop-chunk-size" : "set-chunk-size"} value={size}
              label={t("Taille des expressions", "Chunk size")} onChange={(v) => void set("chunk_size", v)}
              options={[
                { value: "small", label: t("Petite", "Small") },
                { value: "medium", label: t("Moyenne", "Medium") },
                { value: "large", label: t("Grande", "Large") },
              ]} />
          </div>
          <div className={`${row} chunk-setting`}>
            <span>{t("Notes des expressions", "Chunk notes")}</span>
            <Segmented id={compact ? "pop-chunk-english" : "set-chunk-english"}
              label={t("Notes des expressions", "Chunk notes")}
              value={!notes ? "hide" : revealNotes ? "hover" : "show"}
              onChange={(v) => {
                void set("chunk_english", v === "hide" ? "0" : "1");
                if (v !== "hide") void set("chunk_blur_english", v === "hover" ? "1" : "0");
              }}
              options={[
                { value: "show", label: t("Afficher", "Show all") },
                { value: "hover", label: t("Au survol", "On hover") },
                { value: "hide", label: t("Masquer", "Hide all") },
              ]} />
          </div>
          <div className={`${row} chunk-setting`}>
            <span>{t("Bordures", "Chunk boundaries")}</span>
            <Segmented id={compact ? "pop-chunk-boundaries" : "set-chunk-boundaries"} value={boundaries}
              label={t("Bordures", "Chunk boundaries")} onChange={(v) => void set("chunk_boundaries", v)}
              options={[
                { value: "shaded", label: t("Ombrées", "Shaded") },
                { value: "plain", label: t("Simples", "Plain") },
              ]} />
          </div>
        </>
      )}
    </>
  );
}

/** Mise en page : pages sans défilement (comme LingQ) ou une longue page à faire défiler. */
export function LayoutPicker({ value, onChange, id }: { value: ReaderLayout; onChange(v: ReaderLayout): void; id: string }) {
  const opts: { v: ReaderLayout; label: string; hint: string }[] = [
    { v: "pages", label: t("Pages", "Pages"), hint: t("Sans défilement, des flèches pour tourner", "No scrolling, arrows to turn") },
    { v: "scroll", label: t("Défilement", "Scrolling"), hint: t("Une longue page à faire défiler", "One long page to scroll") },
  ];
  return (
    <div className="look-layouts" role="radiogroup" aria-label={t("Mise en page", "Layout")}>
      {opts.map((o) => (
        <button key={o.v} role="radio" aria-checked={value === o.v} className={`look-layout ${value === o.v ? "on" : ""}`} onClick={() => onChange(o.v)}>
          {value === o.v && <motion.span layoutId={`${id}-layout`} className="look-ring" transition={RING} />}
          <LayoutArt kind={o.v} />
          <span className="ll-text">
            <strong>{o.label}</strong>
            <span>{o.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function LayoutArt({ kind }: { kind: ReaderLayout }) {
  return (
    <svg className="ll-art" viewBox="0 0 76 48" aria-hidden="true">
      {kind === "pages" ? (
        <>
          <rect className="ll-sheet" x="17" y="4" width="42" height="40" rx="4" />
          {[12, 18, 24, 30].map((y, i) => (
            <path key={y} className="ll-line" d={`M23 ${y}h${i === 3 ? 18 : 30}`} />
          ))}
          <path className="ll-arrow" d="M9 19l-4 5 4 5" />
          <path className="ll-arrow lit" d="M67 19l4 5-4 5" />
        </>
      ) : (
        <>
          <rect className="ll-sheet" x="17" y="4" width="42" height="40" rx="4" />
          {[11, 17, 23, 29, 35, 41].map((y) => (
            <path key={y} className="ll-line" d={`M23 ${y}h${y === 41 ? 22 : 28}`} />
          ))}
          <path className="ll-track" d="M64 8v32" />
          <path className="ll-thumb" d="M64 9v11" />
        </>
      )}
    </svg>
  );
}

/** Polices de lecture, montrées dans l'écriture de la langue étudiée. */
export function FontPicker({ value, onChange, lang, id }: { value: string; onChange(v: string): void; lang: string; id: string }) {
  const sample = glyphSample(lang);
  return (
    <div className="look-fonts" role="radiogroup" aria-label={t("Police", "Font")}>
      {readFonts().map((f) => (
        <button key={f.id} role="radio" aria-checked={value === f.id} className={`look-font ${value === f.id ? "on" : ""}`} onClick={() => onChange(f.id)} title={f.label}>
          {value === f.id && <motion.span layoutId={`${id}-font`} className="look-ring" transition={RING} />}
          <span className="lf-sample" style={{ fontFamily: f.stack }} lang={lang}>
            {sample}
          </span>
          <span className="lf-name">{f.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Couleur de la page : fond et texte vont ensemble, pour garder un bon contraste. */
export function PaperPicker({ value, onChange, id, font }: { value: string; onChange(v: string): void; id: string; font?: string }) {
  return (
    <div className="look-papers" role="radiogroup" aria-label={t("Couleur de la page", "Page color")}>
      {PAPERS.map((p) => (
        <button
          key={p.id}
          role="radio"
          aria-checked={value === p.id}
          className={`look-paper ${value === p.id ? "on" : ""}`}
          onClick={() => onChange(p.id)}
          title={p.id === "auto" ? t("Suit le thème de Milah", "Follows Milah's theme") : p.label}
        >
          <span className="lp-dot">
            {value === p.id && <motion.span layoutId={`${id}-paper`} className="lp-ring" transition={RING} />}
            <span className={`lp-swatch ${p.id === "auto" ? "auto" : ""}`} style={p.swatch[0] ? { background: p.swatch[0], color: p.swatch[1], fontFamily: font } : { fontFamily: font }}>
              {p.id === "auto" ? (
                <>
                  <i className="lp-half day">A</i>
                  <i className="lp-half night">a</i>
                </>
              ) : (
                "Aa"
              )}
            </span>
          </span>
          <span className="lp-name">{p.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Taille du texte : petit A, curseur, grand A. */
export function SizeControl({ value, onChange }: { value: number; onChange(v: number): void }) {
  const step = (d: number) => onChange(Math.min(SIZE_MAX, Math.max(SIZE_MIN, value + d)));
  return (
    <div className="look-size">
      <button className="icon-btn ls-a small" onClick={() => step(-1)} disabled={value <= SIZE_MIN} aria-label={t("Texte plus petit", "Smaller text")}>
        A
      </button>
      <input
        className="range"
        type="range"
        min={SIZE_MIN}
        max={SIZE_MAX}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={t("Taille du texte", "Text size")}
      />
      <button className="icon-btn ls-a big" onClick={() => step(1)} disabled={value >= SIZE_MAX} aria-label={t("Texte plus grand", "Larger text")}>
        A
      </button>
      <span className="ls-value num">{value}</span>
    </div>
  );
}

export function lineHeightOptions() {
  return READER_SPACING_PRESETS.map((p) => ({ value: p.value, label: p.label() }));
}

export function widthOptions() {
  return [
    { value: "narrow", label: t("Étroite", "Narrow") },
    { value: "normal", label: t("Normale", "Normal") },
    { value: "wide", label: t("Large", "Wide") },
  ];
}

/**
 * Menu « Aa » de la leçon : tout l'affichage, appliqué à la page en direct.
 * Les choix valent pour toutes les leçons (mêmes réglages que Réglages › Lecture).
 */
export function DisplayMenu({ open, onClose, lang, media, onPlaybackHost }: {
  open: boolean;
  onClose(): void;
  lang: string;
  media: boolean;
  onPlaybackHost(node: HTMLDivElement | null): void;
}) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState("appearance");
  const profile = readerProfile(settings, lang);
  const set = (key: string) => (value: string) => void setSetting(key, value);
  const toggle = (key: string, label: string, initial = false) => (
    <div className="look-row">
      <span>{label}</span>
      <Switch label={label} on={settings[key] === undefined ? initial : settings[key] === "1"}
        onChange={(value) => set(key)(value ? "1" : "0")} />
    </div>
  );

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || ref.current?.contains(target) || target.closest("[data-reader-display]")) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
      document.querySelector<HTMLButtonElement>("[data-reader-display]")?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, onClose]);

  return (
    <div ref={ref} hidden={!open} className="look-pop reader-preferences no-drag" role="dialog"
      aria-label={t("Préférences de lecture", "Reader preferences")}>
      <div className="look-head">
        <h3>{t("Préférences", "Preferences")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <div className="reader-preference-tabs" role="group" aria-label={t("Catégorie", "Category")}>
        {[
          { value: "appearance", label: t("Apparence", "Appearance") },
          { value: "playback", label: t("Lecture audio", "Playback") },
          { value: "study", label: t("Étude", "Study") },
        ].map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>
      <section hidden={tab !== "appearance"} className="reader-preference-section">
        <div className="milah-look-block">
          <span className="milah-look-label">{t("Police", "Font")}</span>
          <div className="milah-font-grid" role="radiogroup" aria-label={t("Police", "Font")}>
            {CURATED_READ_FONTS().map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={profile.font.id === f.id}
                className={`milah-font-card ${profile.font.id === f.id ? "on" : ""}`}
                onClick={() => set("read_font")(f.id)}
              >
                <span className="milah-font-card__sample" style={{ fontFamily: f.stack }} lang={lang}>
                  {glyphSample(lang)}
                </span>
                <span className="milah-font-card__name">{f.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="milah-look-block">
          <div className="milah-look-row-head">
            <span className="milah-look-label">{t("Taille", "Size")}</span>
            <span className="milah-look-value num">{profile.size} px</span>
          </div>
          <MilahSegmented<string>
            label={t("Taille du texte", "Text size")}
            value={
              profile.size <= 17 ? "small" : profile.size <= 21 ? "medium" : "large"
            }
            onChange={(id) => {
              const preset = READER_SIZE_PRESETS.find((p) => p.id === id);
              if (preset) set(profile.sizeKey)(String(preset.size));
            }}
            options={READER_SIZE_PRESETS.map((p) => ({ value: p.id, label: p.label() }))}
          />
        </div>

        <div className="milah-look-block">
          <span className="milah-look-label">{t("Espacement", "Spacing")}</span>
          <MilahSegmented<string>
            label={t("Interligne", "Line spacing")}
            value={
              profile.lineHeight <= 1.65 ? "1.55" : profile.lineHeight <= 1.95 ? "1.8" : "2.1"
            }
            onChange={set("line_height")}
            options={lineHeightOptions()}
          />
        </div>

        <div className="milah-look-block">
          <span className="milah-look-label">{t("Largeur", "Width")}</span>
          <MilahSegmented<string>
            label={t("Largeur", "Width")}
            value={profile.width}
            onChange={set("read_width")}
            options={widthOptions()}
          />
        </div>

        <div className="milah-look-block">
          <span className="milah-look-label">{t("Thème", "Theme")}</span>
          <PaperPicker value={profile.paper.id} onChange={set("read_paper")} id="pop-paper" font={profile.font.stack} />
        </div>

        <div className="look-row">
          <span>{t("Mise en page", "Layout")}</span>
          <MilahSegmented<ReaderLayout>
            label={t("Mise en page", "Layout")}
            value={profile.layout}
            onChange={set("reader_layout")}
            options={[
              { value: "scroll", label: t("Défilement", "Scroll") },
              { value: "pages", label: t("Pages", "Pages") },
            ]}
          />
        </div>
      </section>
      <section hidden={tab !== "playback"} className="reader-preference-section">
        {toggle("reader_read_aloud", t("Lire les leçons sans audio", "Read text-only lessons aloud"))}
        {toggle("auto_turn", t("Suivre la lecture", "Follow playback"), true)}
        <div className="look-row">
          <span>{t("Style de la lanterne", "Lantern style")}</span>
          <MilahSegmented<string>
            label={t("Style de la lanterne", "Lantern style")}
            value={settings.reader_lantern_style === "underline" ? "underline" : "highlight"}
            onChange={set("reader_lantern_style")}
            options={[
              { value: "highlight", label: t("Surligné", "Highlight") },
              { value: "underline", label: t("Souligné", "Underline") },
            ]}
          />
        </div>
        {toggle("reader_highlight_word", t("Surligner le mot lu", "Highlight current word"), true)}
        {toggle("reader_highlight_paragraph", t("Surligner le paragraphe lu", "Highlight current paragraph"))}
        <div ref={onPlaybackHost} className="reader-playback-settings" />
      </section>
      <section hidden={tab !== "study"} className="reader-preference-section">
        {lang === "zh" && <ChineseStudyOptions compact />}
        {toggle("reader_hover_translation", t("Traduire au survol", "Translate on hover"))}
        {settings.reader_hover_translation === "1" && (
          <div className="reader-hover-preference">
            {toggle("reader_keep_hover_translations", t("Garder les traductions affichées", "Keep hover translations visible"))}
          </div>
        )}
        {toggle("reader_inline_translations", t("Traductions sous les mots", "Translations below words"))}
        {toggle("reader_click_known_cycle", t("Cliquer pour passer en Connu", "Click to mark Known"))}
        {toggle("blur_known_words", t("Flouter les mots connus", "Blur known words"))}
        <div className="look-row panel-choice">
          <span>{t("Panneau du mot", "Word panel")}</span>
          <Segmented id="pop-wp" value={profile.panel} onChange={set("word_panel")} options={panelOptions()} />
        </div>
        <div className="look-row">
          <span>{t("Marquage des mots", "Vocabulary marks")}</span>
          <Segmented id="pop-ws" value={settings.word_style} onChange={set("word_style")} options={[
            { value: "tint", label: t("Teinte", "Tint") },
            { value: "line", label: t("Soulignés", "Underlined") },
          ]} />
        </div>
        {media && toggle("auto_save_word_audio", t("Enregistrer l’audio au clic", "Auto-save word audio"))}
        {media && settings.auto_save_word_audio === "1" &&
          toggle("auto_save_more_word_audio", t("Garder plusieurs exemples par mot", "Keep more examples per word"))}
      </section>
    </div>
  );
}
