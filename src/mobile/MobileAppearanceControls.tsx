import { READER_SIZE_PRESETS } from "../lib/reading";
import { MobilePaperPicker, MobileSegmented } from "./components/MobileGlass";
import type {
  LineSpacingPreset,
  MobileLanternStyle,
  MobileTextAlign,
  MobileWordStyle,
  ReaderFontId,
  ReaderLayoutMode,
  ReaderPrefs,
} from "./types";

export const MOBILE_FONT_STACKS: Record<ReaderFontId, string> = {
  inter: '"Inter Variable", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
  literata: '"Literata Variable", Georgia, serif',
  newsreader: '"Newsreader Variable", "Literata Variable", Georgia, serif',
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
};

interface Props {
  prefs: ReaderPrefs;
  onUpdatePrefs: (patch: Partial<ReaderPrefs>) => void;
  showChineseOption?: boolean;
  hideTypeface?: boolean;
  isRtl?: boolean;
}

export function MobileAppearanceControls({
  prefs,
  onUpdatePrefs,
  showChineseOption = false,
  hideTypeface = false,
  isRtl = false,
}: Props) {
  const matchedSizePreset =
    READER_SIZE_PRESETS.find((preset) => preset.size === prefs.fontSize)?.id ?? "";

  return (
    <>
      <div className="m-pref-section">
        <div className="m-pref-label">Theme</div>
        <MobilePaperPicker
          value={prefs.theme}
          fontFamily={hideTypeface ? "var(--m-font-chinese)" : MOBILE_FONT_STACKS[prefs.font]}
          onChange={(theme) => onUpdatePrefs({ theme })}
        />
      </div>

      {!hideTypeface && (
        <div className="m-pref-section">
          <div className="m-pref-label">Typeface</div>
          <div className="m-font-row">
            {(
              [
                ["inter", "Inter"],
                ["literata", "Literata"],
                ["newsreader", "Newsreader"],
                ["system", "System"],
              ] as [ReaderFontId, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="m-choice-btn"
                data-active={prefs.font === id}
                style={{ fontFamily: MOBILE_FONT_STACKS[id] }}
                onClick={() => onUpdatePrefs({ font: id })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="m-pref-section">
        <div className="m-pref-label">Text size</div>
        <div className="m-size-stack">
          <MobileSegmented<string>
            label="Text size presets"
            value={matchedSizePreset}
            onChange={(id) => {
              const preset = READER_SIZE_PRESETS.find((p) => p.id === id);
              if (preset) onUpdatePrefs({ fontSize: preset.size });
            }}
            options={READER_SIZE_PRESETS.map((p) => ({
              value: p.id,
              label: p.label(),
            }))}
          />
          <div className="m-stepper-row">
            <button
              type="button"
              className="m-stepper-btn"
              aria-label="Smaller text"
              disabled={prefs.fontSize <= 13}
              onClick={() => onUpdatePrefs({ fontSize: Math.max(13, prefs.fontSize - 1) })}
            >
              A−
            </button>
            <span className="m-stepper-val">{prefs.fontSize} px</span>
            <button
              type="button"
              className="m-stepper-btn"
              aria-label="Larger text"
              disabled={prefs.fontSize >= 28}
              onClick={() => onUpdatePrefs({ fontSize: Math.min(28, prefs.fontSize + 1) })}
            >
              A+
            </button>
          </div>
        </div>
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Line spacing</div>
        <MobileSegmented<LineSpacingPreset>
          label="Line spacing"
          value={prefs.lineSpacing}
          onChange={(lineSpacing) => onUpdatePrefs({ lineSpacing })}
          options={[
            { value: "compact", label: "Compact" },
            { value: "comfortable", label: "Comfortable" },
            { value: "airy", label: "Airy" },
          ]}
        />
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Layout</div>
        <MobileSegmented<ReaderLayoutMode>
          label="Reading layout"
          value={prefs.layout}
          onChange={(layout) => onUpdatePrefs({ layout })}
          options={[
            { value: "scroll", label: "Scroll" },
            { value: "pages", label: "Pages" },
          ]}
        />
      </div>

      {!isRtl && (
        <div className="m-pref-section">
          <div className="m-pref-label">Alignment</div>
          <MobileSegmented<MobileTextAlign>
            label="Text alignment"
            value={prefs.textAlign}
            onChange={(textAlign) => onUpdatePrefs({ textAlign })}
            options={[
              { value: "left", label: "Left" },
              { value: "justify", label: "Justify" },
            ]}
          />
        </div>
      )}

      <div className="m-pref-section">
        <div className="m-pref-label">Vocabulary marks</div>
        <MobileSegmented<MobileWordStyle>
          label="Vocabulary marks"
          value={prefs.wordStyle}
          onChange={(wordStyle) => onUpdatePrefs({ wordStyle })}
          options={[
            { value: "text", label: "Colored" },
            { value: "line", label: "Underlined" },
            { value: "tint", label: "Highlight" },
            { value: "off", label: "Off" },
          ]}
        />
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Lantern style</div>
        <MobileSegmented<MobileLanternStyle>
          label="Lantern playback style"
          value={prefs.lanternStyle}
          onChange={(lanternStyle) => onUpdatePrefs({ lanternStyle })}
          options={[
            { value: "read-along", label: "Read-along" },
            { value: "highlight", label: "Highlight" },
            { value: "underline", label: "Underline" },
          ]}
        />
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Reading & study</div>
        <div className="m-toggle-list">
          {prefs.lanternStyle === "read-along" && prefs.wordStyle === "text" && (
            <button
              type="button"
              className="m-toggle-row"
              onClick={() => onUpdatePrefs({ dimmedUnderlines: !prefs.dimmedUnderlines })}
            >
              <div>
                <div className="m-toggle-title">Underline dimmed words</div>
                <div className="m-toggle-desc">
                  Subtle underline on upcoming new and learning words
                </div>
              </div>
              <span className="m-switch" data-on={prefs.dimmedUnderlines} />
            </button>
          )}

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ highlightParagraph: !prefs.highlightParagraph })}
          >
            <div>
              <div className="m-toggle-title">Highlight current paragraph</div>
              <div className="m-toggle-desc">Soft band around the spoken paragraph</div>
            </div>
            <span className="m-switch" data-on={prefs.highlightParagraph} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ autoFollow: !prefs.autoFollow })}
          >
            <div>
              <div className="m-toggle-title">Follow playback</div>
              <div className="m-toggle-desc">Scroll smoothly with read-aloud narration</div>
            </div>
            <span className="m-switch" data-on={prefs.autoFollow} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() =>
              onUpdatePrefs({ showInlineTranslations: !prefs.showInlineTranslations })
            }
          >
            <div>
              <div className="m-toggle-title">Under-word translations</div>
              <div className="m-toggle-desc">Keep uniform line rhythm for pinned glosses</div>
            </div>
            <span className="m-switch" data-on={prefs.showInlineTranslations} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ showWordSheet: !prefs.showWordSheet })}
          >
            <div>
              <div className="m-toggle-title">Word card on tap</div>
              <div className="m-toggle-desc">Show floating translation and status card</div>
            </div>
            <span className="m-switch" data-on={prefs.showWordSheet} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ clickKnownCycle: !prefs.clickKnownCycle })}
          >
            <div>
              <div className="m-toggle-title">Tap to mark known</div>
              <div className="m-toggle-desc">Cycle new → learning → known on repeated taps</div>
            </div>
            <span className="m-switch" data-on={prefs.clickKnownCycle} />
          </button>

          {showChineseOption && (
            <button
              type="button"
              className="m-toggle-row"
              onClick={() => onUpdatePrefs({ showPinyin: !prefs.showPinyin })}
            >
              <div>
                <div className="m-toggle-title">Contextual pinyin</div>
                <div className="m-toggle-desc">Show cached readings above Mandarin words</div>
              </div>
              <span className="m-switch" data-on={prefs.showPinyin} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
