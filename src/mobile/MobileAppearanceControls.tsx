import type { LineSpacingPreset, PaperTheme, ReaderFontId, ReaderLayoutMode, ReaderPrefs } from "./types";

export const MOBILE_FONT_STACKS: Record<ReaderFontId, string> = {
  literata: '"Literata Variable", Georgia, serif',
  newsreader: '"Newsreader Variable", "Literata Variable", Georgia, serif',
  inter: '"Inter Variable", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
};

interface Props {
  prefs: ReaderPrefs;
  onUpdatePrefs: (patch: Partial<ReaderPrefs>) => void;
  showChineseOption?: boolean;
  hideTypeface?: boolean;
}

export function MobileAppearanceControls({
  prefs,
  onUpdatePrefs,
  showChineseOption = false,
  hideTypeface = false,
}: Props) {
  return (
    <>
      <div className="m-pref-section">
        <div className="m-pref-label">Theme</div>
        <div className="m-theme-row m-theme-row-4">
          {(
            [
              ["auto", "Auto"],
              ["light", "Light"],
              ["sepia", "Sepia"],
              ["dark", "Dark"],
            ] as [PaperTheme, string][]
          ).map(([paper, label]) => (
            <button
              key={paper}
              type="button"
              className="m-theme-btn"
              data-paper={paper}
              data-active={prefs.theme === paper}
              onClick={() => onUpdatePrefs({ theme: paper })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Layout</div>
        <div className="m-font-row">
          {(
            [
              ["scroll", "Continuous Scroll"],
              ["pages", "Pages"],
            ] as [ReaderLayoutMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className="m-choice-btn"
              data-active={prefs.layout === mode}
              onClick={() => onUpdatePrefs({ layout: mode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!hideTypeface && (
        <div className="m-pref-section">
          <div className="m-pref-label">Typeface</div>
          <div className="m-font-row">
            {(
              [
                ["literata", "Literata"],
                ["newsreader", "Newsreader"],
                ["inter", "Inter"],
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
        <div className="m-pref-label">Text Size</div>
        <div className="m-stepper-row">
          <button
            type="button"
            className="m-stepper-btn"
            aria-label="Smaller text"
            onClick={() => onUpdatePrefs({ fontSize: Math.max(15, prefs.fontSize - 1) })}
          >
            A−
          </button>
          <span className="m-stepper-val">{prefs.fontSize} pt</span>
          <button
            type="button"
            className="m-stepper-btn"
            aria-label="Larger text"
            onClick={() => onUpdatePrefs({ fontSize: Math.min(28, prefs.fontSize + 1) })}
          >
            A+
          </button>
        </div>
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Line Spacing</div>
        <div className="m-theme-row">
          {(["compact", "comfortable", "relaxed"] as LineSpacingPreset[]).map((preset) => (
            <button
              key={preset}
              type="button"
              className="m-choice-btn"
              data-active={prefs.lineSpacing === preset}
              onClick={() => onUpdatePrefs({ lineSpacing: preset })}
            >
              {preset[0].toUpperCase() + preset.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="m-pref-section">
        <div className="m-pref-label">Reading</div>
        <div className="m-toggle-list">
          <button
            type="button"
            className="m-toggle-row"
            onClick={() =>
              onUpdatePrefs({ showInlineTranslations: !prefs.showInlineTranslations })
            }
          >
            <div>
              <div className="m-toggle-title">Under-word translations</div>
              <div className="m-toggle-desc">Reserve room under each line for pinned glosses</div>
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
              <div className="m-toggle-desc">Show bottom New / Learning / Known bar when tapping words</div>
            </div>
            <span className="m-switch" data-on={prefs.showWordSheet} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ clickKnownCycle: !prefs.clickKnownCycle })}
          >
            <div>
              <div className="m-toggle-title">Click to mark Known</div>
              <div className="m-toggle-desc">Tap New → Learning → Known on repeated taps</div>
            </div>
            <span className="m-switch" data-on={prefs.clickKnownCycle} />
          </button>

          <button
            type="button"
            className="m-toggle-row"
            onClick={() => onUpdatePrefs({ highlightWords: !prefs.highlightWords })}
          >
            <div>
              <div className="m-toggle-title">Highlight vocabulary</div>
              <div className="m-toggle-desc">Subtle underlines on New and Learning words</div>
            </div>
            <span className="m-switch" data-on={prefs.highlightWords} />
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
