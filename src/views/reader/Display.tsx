import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Segmented, Switch } from "../../components/ui";
import { t } from "../../lib/i18n";
import {
  PAPERS,
  panelOptions,
  READER_SPACING_PRESETS,
  readerProfile,
  readFonts,
  SIZE_MAX,
  SIZE_MIN,
  type ReaderLayout,
} from "../../lib/reading";
import { MilahSegmented } from "../../components/milah";
import { useApp } from "../../lib/store";
import type { PinyinReview } from "./usePinyin";
import { MandarinReaderStudy } from "./ChineseStudy";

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

/** Couleur de la page : fond et texte vont ensemble, pour garder un bon contraste. */
export function PaperPicker({ value, onChange, font }: { value: string; onChange(v: string): void; font?: string }) {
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
            {value === p.id && <span className="lp-ring" />}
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
  // Preview slider values locally. Repaginate and persist once per drag.
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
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
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.valueAsNumber)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        onPointerCancel={() => setDraft(null)}
        aria-label={t("Taille du texte", "Text size")}
      />
      <button className="icon-btn ls-a big" onClick={() => step(1)} disabled={value >= SIZE_MAX} aria-label={t("Texte plus grand", "Larger text")}>
        A
      </button>
      <span className="ls-value num">{draft ?? value} px</span>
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
 * Les choix valent pour toutes les leçons.
 */
export function DisplayMenu({ open, onClose, lang, media, onPlaybackHost, review }: {
  review: PinyinReview;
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
  const toggle = (key: string, label: string, initial = false, hint?: string) => (
    <div className="look-row">
      <div className="look-row-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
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

  if (!open) return null;
  return (
    <div ref={ref} className="look-pop reader-preferences no-drag" role="dialog"
      aria-label={t("Préférences de lecture", "Reader preferences")}>
      <div className="look-head">
        <h3>{t("Lecture", "Reader")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <div className="reader-preference-tabs" role="group" aria-label={t("Catégorie", "Category")}>
        {[
          { value: "appearance", label: t("Page", "Page") },
          { value: "playback", label: t("Audio", "Playback") },
          { value: "study", label: t("Étude", "Study") },
        ].map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>
      {tab === "appearance" && <section className="reader-preference-section">
        <div className="look-row">
          <label htmlFor="reader-font">{t("Police", "Typeface")}</label>
          <select className="select" id="reader-font" value={profile.font.id}
            style={{ fontFamily: profile.font.stack }} onChange={(e) => set("read_font")(e.target.value)}>
            {readFonts().map((font) => <option key={font.id} value={font.id} style={{ fontFamily: font.stack }}>{font.label}</option>)}
          </select>
        </div>
        <SizeControl value={profile.size} onChange={(size) => set(profile.sizeKey)(String(size))} />
        <div className="milah-look-block">
          <span className="milah-look-label">{t("Papier", "Paper")}</span>
          <PaperPicker value={profile.paper.id} onChange={set("read_paper")} font={profile.font.stack} />
        </div>
        <div className="milah-look-block">
          <span className="milah-look-label">{t("Interligne", "Line spacing")}</span>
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
      </section>}
      {tab === "playback" && <section className="reader-preference-section">
        <div className="look-group">
          <span className="look-group-title">{t("Suivi et surbrillance", "Follow & highlights")}</span>
          {toggle("auto_turn", t("Suivre la lecture", "Follow playback"), true, t("Fait défiler ou tourner les pages avec l’audio.", "Scrolls or turns pages automatically."))}
          {toggle("reader_highlight_word", t("Surligner le mot lu", "Highlight current word"), true)}
          {settings.reader_highlight_word !== "0" && (
            <div className="look-sub">
              <div className="look-row">
                <span>{t("Style de la lanterne", "Marker style")}</span>
                <MilahSegmented<string>
                  label={t("Style de la lanterne", "Marker style")}
                  value={settings.reader_lantern_style === "underline" ? "underline" : "highlight"}
                  onChange={set("reader_lantern_style")}
                  options={[
                    { value: "highlight", label: t("Surligné", "Highlight") },
                    { value: "underline", label: t("Souligné", "Underline") },
                  ]}
                />
              </div>
            </div>
          )}
          {toggle("reader_highlight_paragraph", t("Surligner le paragraphe lu", "Highlight current paragraph"))}
        </div>

        <div className="look-group">
          <span className="look-group-title">{t("Audio et raccourcis", "Audio & controls")}</span>
          {media && toggle(
            "reader_resume_rewind",
            t("Reculer légèrement à la reprise", "Rewind slightly on resume"),
            true,
            t("Recule de 0,2 s en reprenant après une pause.", "Steps back 0.2 s when resuming from pause."),
          )}
          {media && toggle("arrow_seek", t("Avancer ou reculer de 3 s avec ← →", "Seek 3 s with ← →"))}
          {toggle("reader_read_aloud", t("Lire les leçons sans audio", "Read text-only lessons aloud"))}
        </div>

        <div ref={onPlaybackHost} className="reader-playback-settings" />
      </section>}
      {tab === "study" && <section className="reader-preference-section">
        <div className="look-group">
          <span className="look-group-title">{t("Traductions instantanées", "Instant translations")}</span>
          {toggle(
            "reader_lantern_translate",
            t("Traduire avec la lanterne", "Translate with lantern"),
            false,
            t("Traduit les mots nouveaux/en cours dans la barre droite et dessous (Z bascule Connu).", "Shows New & Learning words below text & in sidebar (Z toggles status)."),
          )}
          {toggle(
            "reader_hover_translation",
            t("Traduire au survol", "Translate on hover"),
            false,
            t("Aperçu rapide en pointant un mot nouveau ou en cours.", "Preview meaning while pointing at a word."),
          )}
          {settings.reader_hover_translation === "1" && (
            <div className="look-sub">
              {toggle("reader_keep_hover_translations", t("Garder visibles après le survol", "Keep hovered translations visible"))}
            </div>
          )}
          {toggle(
            "reader_inline_translations",
            t("Épingler sous les mots cliqués", "Pin translations below clicked words"),
          )}
        </div>

        <div className="look-group">
          <span className="look-group-title">{t("Vocabulaire et panneau", "Vocabulary & clicks")}</span>
          {toggle(
            "reader_click_known_cycle",
            t("Cliquer pour passer en Connu", "Click to mark Known"),
            false,
            t("Cycle Nouveau → En cours → Connu au clic.", "Click cycles New → Learning → Known."),
          )}
          {toggle("blur_known_words", t("Flouter les mots connus", "Blur known words"), false, t("Raccourci : H", "Shortcut: H"))}
          <div className="look-row">
            <span>{t("Marquage des mots", "Vocabulary marks")}</span>
            <MilahSegmented<string>
              label={t("Marquage des mots", "Vocabulary marks")}
              value={settings.word_style === "text" ? "text" : settings.word_style === "tint" ? "tint" : "line"}
              onChange={set("word_style")}
              options={[
                ...(settings.word_style === "tint" ? [{ value: "tint", label: "Tint" }] : []),
                { value: "text", label: "Colored text" },
                { value: "line", label: t("Soulignés", "Underlined") },
              ]}
            />
          </div>
          <div className="look-row panel-choice">
            <span>{t("Panneau du mot", "Word panel")}</span>
            <MilahSegmented<string>
              label={t("Panneau du mot", "Word panel")}
              value={profile.panel}
              onChange={set("word_panel")}
              options={panelOptions()}
            />
          </div>
        </div>

        {lang === "zh" && <MandarinReaderStudy review={review} />}
      </section>}
    </div>
  );
}
