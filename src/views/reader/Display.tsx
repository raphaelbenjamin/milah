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
  READER_SIZE_PRESETS,
  READER_SPACING_PRESETS,
  readerProfile,
  readerTextAlign,
  readFonts,
  resolveLanternStyle,
  SIZE_MAX,
  SIZE_MIN,
  type LangStudySetting,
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
    <div className="look-papers" role="radiogroup" aria-label={t("Thème de lecture", "Reading theme")}>
      {PAPERS.map((p) => (
        <button
          key={p.id}
          type="button"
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

/** Taille du texte : préréglages Petite / Moyenne / Grande (14 / 17 / 20 px) + réglage fin. */
export function SizeControl({ value, onChange }: { value: number; onChange(v: number): void }) {
  // Preview slider values locally. Repaginate and persist once per drag.
  const [draft, setDraft] = useState<number | null>(null);
  const current = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  const step = (d: number) => onChange(Math.min(SIZE_MAX, Math.max(SIZE_MIN, value + d)));
  const matchedPreset = READER_SIZE_PRESETS.find((p) => p.size === current)?.id ?? "";
  return (
    <div className="look-size-stack">
      <div className="milah-look-block">
        <span className="milah-look-label">{t("Taille du texte", "Text size")}</span>
        <MilahSegmented<string>
          label={t("Préréglages de taille", "Text size presets")}
          value={matchedPreset}
          onChange={(id) => {
            const preset = READER_SIZE_PRESETS.find((p) => p.id === id);
            if (preset) {
              setDraft(null);
              onChange(preset.size);
            }
          }}
          options={READER_SIZE_PRESETS.map((p) => ({ value: p.id, label: p.label() }))}
        />
      </div>
      <div className="look-size">
        <button className="icon-btn ls-a small" onClick={() => step(-1)} disabled={value <= SIZE_MIN} aria-label={t("Texte plus petit", "Smaller text")}>
          A
        </button>
        <input
          className="range"
          type="range"
          min={SIZE_MIN}
          max={SIZE_MAX}
          value={current}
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
        <span className="ls-value num">{current} px</span>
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

/**
 * Menu « Aa » : uniquement l'apparence visuelle de la page, des mots et du panneau.
 * Sans onglets imbriqués.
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
  const textAlign = readerTextAlign(settings, lang === "he" || lang === "ar");
  return (
    <div ref={ref} className="look-pop reader-preferences no-drag" role="dialog"
      aria-label={t("Apparence", "Appearance")}>
      <div className="look-head">
        <h3>{t("Apparence", "Appearance")}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")}><Icon name="close" size={16} /></button>
      </div>
      <section className="reader-preference-section">
        <div className="look-group">
          <div className="look-row">
            <label htmlFor="reader-font">{t("Police", "Typeface")}</label>
            <select className="select" id="reader-font" value={profile.font.id}
              style={{ fontFamily: profile.font.stack }} onChange={(e) => set("read_font")(e.target.value)}>
              {readFonts().map((font) => <option key={font.id} value={font.id} style={{ fontFamily: font.stack }}>{font.label}</option>)}
            </select>
          </div>
          <SizeControl value={profile.size} onChange={(size) => set(profile.sizeKey)(String(size))} />
          <div className="milah-look-block">
            <span className="milah-look-label">{t("Thème", "Theme")}</span>
            <PaperPicker value={profile.paper.id} onChange={set("read_paper")} font={profile.font.stack} />
          </div>
          <div className="milah-look-block">
            <span className="milah-look-label">{t("Interligne", "Line spacing")}</span>
            <MilahSegmented<string>
              label={t("Interligne", "Line spacing")}
              value={
                profile.lineHeight <= 1.65 ? "1.52" : profile.lineHeight <= 2.0 ? "1.85" : "2.2"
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
          {lang !== "he" && lang !== "ar" && (
            <div className="look-row">
              <span>{t("Alignement", "Alignment")}</span>
              <MilahSegmented<ReaderTextAlign>
                label={t("Alignement", "Alignment")}
                value={textAlign}
                onChange={set("reader_text_align")}
                options={[
                  { value: "left", label: t("À gauche", "Left") },
                  { value: "justify", label: t("Justifié", "Justify") },
                ]}
              />
            </div>
          )}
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
          <span className="look-group-title">{t("Marquage et surbrillance", "Highlights & marks")}</span>
          <div className="milah-look-block">
            <span className="milah-look-label">{t("Mots du vocabulaire", "Vocabulary marks")}</span>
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
          {toggle("reader_highlight_word", t("Surligner le mot lu", "Highlight current word"), true)}
          {settings.reader_highlight_word !== "0" && (
            <div className="look-sub">
              <div className="milah-look-block">
                <span className="milah-look-label">{t("Style de la lanterne", "Current word style")}</span>
                <MilahSegmented<string>
                  label={t("Style de la lanterne", "Current word style")}
                  value={lanternStyle}
                  onChange={set("reader_lantern_style")}
                  options={[
                    { value: "read-along", label: t("Lecture suivie", "Read-along") },
                    { value: "highlight", label: t("Surligné", "Highlight") },
                    { value: "underline", label: t("Souligné", "Underline") },
                  ]}
                />
              </div>
              {lanternStyle === "read-along" && wordStyle === "text" && toggle(
                "reader_dimmed_underlines",
                t("Souligner les mots atténués", "Underline dimmed words"),
                true,
                t("Soulignement discret sous les mots nouveaux et en cours à venir.", "Subtle underline under upcoming New and Learning words."),
              )}
            </div>
          )}
          {toggle("reader_highlight_paragraph", t("Surligner le paragraphe lu", "Highlight current paragraph"))}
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
export function ReaderOptionsMenu({ open, onClose, media, lang, onCopyPage }: {
  open: boolean;
  onClose(): void;
  media: boolean;
  lang?: string;
  onCopyPage?(): void;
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
        {onCopyPage && (
          <div className="look-group">
            <div className="look-row">
              <span>{t("Texte de la page", "Page text")}</span>
              <button
                type="button"
                className="btn sm soft"
                onClick={() => {
                  onCopyPage();
                  onClose();
                }}
              >
                <Icon name="copy" size={14} /> {t("Copier la page", "Copy page text")}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
