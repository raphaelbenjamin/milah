import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { Icon } from "../../components/Icon";
import { Segmented, Switch } from "../../components/ui";
import { t } from "../../lib/i18n";
import {
  langStudyFlag,
  langStudyKey,
  PAPERS,
  panelOptions,
  READER_SPACING_PRESETS,
  readerProfile,
  readerTextAlign,
  readFonts,
  resolveLanternStyle,
  SIZE_MAX,
  SIZE_MIN,
  type LangStudySetting,
  type LanternStyle,
  type ReaderLayout,
  type ReaderTextAlign,
} from "../../lib/reading";
import { MilahSegmented } from "../../components/milah";
import { useApp } from "../../lib/store";
import type { PinyinReview } from "./usePinyin";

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
export function SizeControl({ value, onChange, showLabel = false }: { value: number; onChange(v: number): void; showLabel?: boolean }) {
  // Preview slider values locally. Repaginate and persist once per drag.
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  const step = (d: number) => onChange(Math.min(SIZE_MAX, Math.max(SIZE_MIN, value + d)));
  const shown = draft ?? value;
  return (
    <div className="er-size-wrap">
      {showLabel && (
        <div className="er-pref-label-row">
          <span className="er-pref-label">{t(`Taille : ${shown}px`, `Font size: ${shown}px`)}</span>
        </div>
      )}
      <div className="look-size">
        <button type="button" className="icon-btn ls-a small" onClick={() => step(-1)} disabled={value <= SIZE_MIN} aria-label={t("Texte plus petit", "Smaller text")}>
          A
        </button>
        <input
          className="range"
          type="range"
          min={SIZE_MIN}
          max={SIZE_MAX}
          value={shown}
          onChange={(e) => setDraft(e.target.valueAsNumber)}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
          onPointerCancel={() => setDraft(null)}
          aria-label={t("Taille du texte", "Text size")}
        />
        <button type="button" className="icon-btn ls-a big" onClick={() => step(1)} disabled={value >= SIZE_MAX} aria-label={t("Texte plus grand", "Larger text")}>
          A
        </button>
        {!showLabel && <span className="ls-value num">{shown} px</span>}
      </div>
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

function usePopoverDismiss(open: boolean, ref: React.RefObject<HTMLDivElement | null>, triggerSelector: string, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || ref.current?.contains(target) || target.closest(triggerSelector)) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
      document.querySelector<HTMLButtonElement>(triggerSelector)?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, ref, triggerSelector, onClose]);
}

const HIGHLIGHT_CARDS: { id: LanternStyle; label: () => string; preview: "read-along" | "highlight" | "underline" }[] = [
  { id: "read-along", label: () => t("Lecture suivie", "Read-along"), preview: "read-along" },
  { id: "highlight", label: () => t("Surligné", "Highlight"), preview: "highlight" },
  { id: "underline", label: () => t("Souligné", "Underline"), preview: "underline" },
];

/**
 * Panneau « Customize » / « Aa » : thème, police, taille, alignement, interligne,
 * largeur, mise en page, style de lanterne (Read-along / Highlight / Underline) et marquage.
 */
export function DisplayMenu({ open, onClose, lang }: {
  open: boolean;
  onClose(): void;
  lang: string;
  media?: boolean;
  onPlaybackHost?(node: HTMLDivElement | null): void;
  review?: PinyinReview;
}) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const ref = useRef<HTMLDivElement>(null);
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

  usePopoverDismiss(open, ref, "[data-reader-display]", onClose);

  if (!open) return null;
  const wordStyle = settings.word_style === "text" ? "text" : settings.word_style === "tint" ? "tint" : "line";
  const lanternStyle = resolveLanternStyle(settings.reader_lantern_style);
  const highlightWordOn = settings.reader_highlight_word !== "0";
  const textAlign = readerTextAlign(settings, lang === "he" || lang === "ar");

  return (
    <div ref={ref} className="look-pop reader-preferences er-prefs-drawer no-drag" role="dialog"
      aria-label={t("Apparence", "Appearance")}>
      <div className="look-head er-prefs-head">
        <h3>{t("Préférences", "Preferences")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <section className="reader-preference-section">
        <div className="look-group">
          <div className="milah-look-block">
            <span className="er-pref-label">{t("Thème", "Theme")}</span>
            <PaperPicker value={profile.paper.id} onChange={set("read_paper")} font={profile.font.stack} />
          </div>

          <div className="milah-look-block">
            <label className="er-pref-label" htmlFor="reader-font">{t("Police", "Font")}</label>
            <select className="select er-pref-select" id="reader-font" value={profile.font.id}
              style={{ fontFamily: profile.font.stack }} onChange={(e) => set("read_font")(e.target.value)}>
              {readFonts().map((font) => <option key={font.id} value={font.id} style={{ fontFamily: font.stack }}>{font.label}</option>)}
            </select>
          </div>

          <SizeControl value={profile.size} onChange={(size) => set(profile.sizeKey)(String(size))} showLabel />

          {lang !== "he" && lang !== "ar" && (
            <div className="milah-look-block">
              <span className="er-pref-label">{t("Alignement", "Text alignment")}</span>
              <MilahSegmented<ReaderTextAlign>
                label={t("Alignement", "Text alignment")}
                value={textAlign}
                onChange={set("reader_text_align")}
                options={[
                  { value: "left", label: t("À gauche", "Left align") },
                  { value: "justify", label: t("Justifié", "Justify") },
                ]}
              />
            </div>
          )}

          <div className="milah-look-block">
            <span className="er-pref-label">{t("Interligne", "Line spacing")}</span>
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
            <span className="er-pref-label">{t("Largeur", "Width")}</span>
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
        </div>

        <div className="look-group">
          <span className="look-group-title">{t("Surbrillance", "Highlight")}</span>
          {toggle(
            "reader_highlight_word",
            t("Surligner le mot lu", "Highlight current word"),
            true,
            t("Met en évidence le mot prononcé pendant la lecture.", "While reading highlight the current word"),
          )}
          {toggle(
            "reader_highlight_paragraph",
            t("Surligner le paragraphe lu", "Highlight current paragraph"),
            false,
            t("Met en évidence le paragraphe en cours.", "While reading highlight the current paragraph"),
          )}

          {highlightWordOn && (
            <div className="milah-look-block">
              <span className="er-pref-label">{t("Style de lecture", "Highlight style")}</span>
              <div className="er-hl-grid" role="radiogroup" aria-label={t("Style de la lanterne", "Current word style")}>
                {HIGHLIGHT_CARDS.map((card) => {
                  const selected = lanternStyle === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`er-hl-card${selected ? " on" : ""}`}
                      onClick={() => set("reader_lantern_style")(card.id)}
                    >
                      <span className={`er-hl-sample preview-${card.preview}`} aria-hidden="true">
                        <span className="s-past">In a world where</span>
                        <span className="s-line">
                          <span className="s-cur">melodies</span>{" "}
                          <span className="s-future">dance and</span>
                        </span>
                        <span className="s-future">dreams take flight</span>
                      </span>
                      <span className="er-hl-name">{card.label()}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="look-group">
          <span className="look-group-title">{t("Vocabulaire et panneau", "Vocabulary & panel")}</span>
          <div className="milah-look-block">
            <span className="er-pref-label">{t("Mots du vocabulaire", "Vocabulary marks")}</span>
            <MilahSegmented<string>
              label={t("Mots du vocabulaire", "Vocabulary marks")}
              value={wordStyle}
              onChange={set("word_style")}
              options={[
                { value: "text", label: t("Texte coloré", "Colored text") },
                { value: "line", label: t("Soulignés", "Underlined") },
                { value: "tint", label: t("Surlignés", "Highlight") },
              ]}
            />
          </div>
          {toggle("blur_known_words", t("Flouter les mots connus", "Blur known words"), false, t("Raccourci : H", "Shortcut: H"))}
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
      </section>
    </div>
  );
}

/**
 * Menu Options (fonctionnement) : lecture audio, navigation, traductions et clics.
 * Séparé de l'apparence (« Aa »), des outils IA et des options de langue.
 */
export function ReaderOptionsMenu({ open, onClose, media, lang }: {
  open: boolean;
  onClose(): void;
  media: boolean;
  lang?: string;
}) {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const ref = useRef<HTMLDivElement>(null);
  const activeLang = lang ?? settings.lang;
  const reducedMotion = useReducedMotion();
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
  const langToggle = (base: LangStudySetting, label: string, hint?: string) => {
    const key = langStudyKey(base, activeLang);
    const on = langStudyFlag(settings, base, activeLang);
    return (
      <div className="look-row">
        <div className="look-row-label">
          <span>{label}</span>
          {hint && <small>{hint}</small>}
        </div>
        <Switch label={label} on={on} onChange={(value) => set(key)(value ? "1" : "0")} />
      </div>
    );
  };
  const hoverOn = langStudyFlag(settings, "reader_hover_translation", activeLang);

  usePopoverDismiss(open, ref, "[data-reader-options]", onClose);

  if (!open) return null;
  return (
    <div ref={ref} className="look-pop reader-preferences no-drag" role="dialog"
      aria-label={t("Options de lecture", "Reading options")}>
      <div className="look-head">
        <h3>{t("Options", "Options")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <section className="reader-preference-section">
        <div className="look-group">
          <span className="look-group-title">{t("Lecture et contrôles", "Playback & controls")}</span>
          {toggle("auto_turn", t("Suivre la lecture", "Follow playback"), true, t("Fait défiler ou tourner les pages avec l’audio.", "Scrolls or turns pages automatically."))}
          {toggle("reader_smooth_follow", t("Défilement fluide", "Smooth playback scrolling"), !reducedMotion,
            t("Anime le suivi du texte et la lanterne dans le lecteur.", "Glide to the current passage and animate the lantern in Reader."))}
          {media && toggle(
            "reader_resume_rewind",
            t("Reculer légèrement à la reprise", "Rewind slightly on resume"),
            false,
            t("Recule de 0,2 s en reprenant après une pause.", "Steps back 0.2 s when resuming from pause."),
          )}
          {media && toggle("arrow_seek", t("Avancer ou reculer de 3 s avec ← →", "Seek 3 s with ← →"))}
          {!media && toggle("reader_read_aloud", t("Lire les leçons sans audio", "Read text-only lessons aloud"))}
        </div>

        <div className="look-group">
          <span className="look-group-title">{t("Étude et traductions", "Study & translations")}</span>
          {langToggle(
            "reader_lantern_translate",
            t("Traduire avec la lanterne", "Translate with lantern"),
            t("Affiche les mots nouveaux/en cours dessous et à droite (Z bascule Connu).", "Shows New & Learning words below text & in sidebar (Z toggles status)."),
          )}
          {langToggle(
            "reader_hover_translation",
            t("Traduire au survol", "Translate on hover"),
            t("Aperçu rapide en pointant un mot nouveau ou en cours.", "Preview meaning while pointing at a word."),
          )}
          {hoverOn && (
            <div className="look-sub">
              {langToggle("reader_keep_hover_translations", t("Garder visibles après le survol", "Keep visible after hover"))}
            </div>
          )}
          {langToggle(
            "reader_inline_translations",
            t("Épingler sous les mots cliqués", "Pin translations below clicked words"),
          )}
          {langToggle(
            "reader_click_known_cycle",
            t("Cliquer pour passer en Connu", "Click to mark Known"),
            t("Cycle Nouveau → En cours → Connu au clic.", "Click cycles New → Learning → Known."),
          )}
        </div>
      </section>
    </div>
  );
}
