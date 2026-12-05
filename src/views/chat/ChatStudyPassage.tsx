import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { api, errorText, type TermUpdate } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { IPlusOneReply } from "../../lib/iPlusOne";
import { pronouncePracticeSentence } from "../../lib/pronounce";
import { readerLook } from "../../lib/reading";
import { useApp } from "../../lib/store";
import { publishStudyTerm, saveReaderTerm, statusShortcuts, watchStudyTerms, withStudyTerm } from "../../lib/studyTerms";
import { displayText } from "../../lib/tokenize";
import type { LangCode, StudyPassage, Term, Token } from "../../lib/types";
import { useInlineTranslations, useRetainedHoverTranslations } from "../reader/inlineTranslations";
import { readPreloadedWord, requestWordPreload, selectionContext } from "../reader/pagePreload";
import { StudyWord, studySelection } from "../reader/StudyWord";
import { hoverClickStatus, hoverWordEligible, useWordHover } from "../reader/wordHover";
import { EXPR_MAX_WORDS, WordPanel } from "../reader/WordPanel";

function passageTokens(sentences: string[], rows: Token[][]) {
  const tokens: Token[] = [];
  let offset = 0;
  const ranges = sentences.map((sentence, row) => {
    const start = tokens.length;
    for (const token of rows[row] ?? []) {
      tokens.push({ ...token, s: token.s + offset, e: token.e + offset });
    }
    const end = tokens.length;
    offset += sentence.length;
    tokens.push({ t: "\n", w: false, k: "", s: offset, e: ++offset });
    return { start, end };
  });
  return { tokens, ranges };
}

export function ChatStudyPassage({ reply, id, lang, onAudio }: {
  reply: IPlusOneReply;
  id: number;
  lang: LangCode;
  onAudio?(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const settings = useApp((s) => s.settings);
  const [visible, setVisible] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [prepared, setPrepared] = useState<StudyPassage>();
  const [terms, setTerms] = useState<Record<string, Term>>({});
  const termsRef = useRef(terms);
  termsRef.current = terms;
  const [range, setRange] = useState<{ a: number; b: number }>();
  const [focusIndex, setFocusIndex] = useState<number>();
  const sentences = reply.sentences;
  const text = useMemo(() => sentences.join("\n") + "\n", [sentences]);
  const { tokens, ranges } = useMemo(() => passageTokens(sentences, prepared?.tokens ?? []), [sentences, prepared]);
  const selected = range ? studySelection(text, tokens, range.a, range.b) : null;
  const hoverEnabled = settings.reader_hover_translation === "1";
  const keepHover = hoverEnabled && settings.reader_keep_hover_translations === "1";
  const localOnly = settings.translation_preload_engine === "chatgpt";
  const inline = useInlineTranslations(true, null, id);
  const { retained, retain } = useRetainedHoverTranslations(null, id);
  const hover = useWordHover(`chat:${id}`, lang);
  const look = readerLook(settings, lang);

  useEffect(() => {
    if (!root.current || !sentences.length) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    }, { rootMargin: "250px 0px" });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [sentences.length]);

  useEffect(() => {
    if (!visible || !sentences.length) return;
    let active = true;
    let changes: TermUpdate[] | undefined = [];
    const stop = watchStudyTerms((update) => {
      if (update.lang !== lang) return;
      changes?.push(update);
      setTerms((previous) => withStudyTerm(previous, update));
    });
    void api().studyPassage(lang, sentences).then((study) => {
      if (!active) return;
      setTerms((changes ?? []).reduce(withStudyTerm, study.terms));
      changes = undefined;
      setPrepared(study);
    }).catch((error) => { if (active) setLoadError(errorText(error)); });
    return () => {
      active = false;
      stop();
    };
  }, [lang, sentences, visible]);

  const { suspend } = hover;
  useEffect(() => {
    const scroller = root.current?.closest(".chat-scroll");
    if (!visible || !scroller || !hoverEnabled) return;
    scroller.addEventListener("scroll", suspend, { passive: true });
    return () => scroller.removeEventListener("scroll", suspend);
  }, [hoverEnabled, suspend, visible]);

  const { removeOverlaps, pins } = inline;
  useLayoutEffect(() => {
    if (root.current && Object.keys(pins).length > 1) removeOverlaps(root.current);
  }, [pins, removeOverlaps, prepared]);

  const persist = (update: TermUpdate) => {
    const wasKnown = termsRef.current[update.term]?.status === 4;
    void saveReaderTerm(update).then(() => {
      if (wasKnown || update.status === 4) void useApp.getState().refreshKnown();
    }).catch((error) => useApp.getState().toast(errorText(error), "error"));
  };
  const setStatus = (term: string, status: number, definition?: string, context?: string) => {
    const translation = status > 0 && !termsRef.current[term]?.translation ? definition : undefined;
    persist({ lang, term, status, translation, context });
  };

  const preview = (index: number, force = false) => {
    const token = tokens[index];
    const record = termsRef.current[token.k];
    if (!hoverEnabled || (!force && !hoverWordEligible(record?.status ?? 0))) {
      hover.clear();
      return;
    }
    const { sentence, offset } = selectionContext(text, tokens, index, index);
    const word = token.t.replace(/\s+/g, " ");
    const batchOffset = localOnly ? offset : undefined;
    hover.move({
      index, word, saved: record?.translation,
      cached: () => readPreloadedWord(lang, word, sentence, batchOffset),
      dictionary: async () => {
        const dict = await api().dictLookup(lang, word, sentence.slice(offset + word.length).trim());
        return dict.breakdown ? undefined : dict.entries[0]?.glosses.find(Boolean);
      },
      translate: () => requestWordPreload(lang, word, sentence, { localOnly, batchOffset }),
      onReveal: keepHover ? (meaning) => {
        if (hoverWordEligible(termsRef.current[token.k]?.status ?? 0)) retain(token, meaning);
      } : undefined,
    });
  };

  const selectWord = (index: number, pointer: boolean) => {
    const selection = window.getSelection();
    if (pointer && selection && !selection.isCollapsed && root.current?.contains(selection.anchorNode)) return;
    const token = tokens[index];
    const saved = termsRef.current[token.k];
    const next = pointer && hoverEnabled ? hoverClickStatus(saved?.status ?? 0) : undefined;
    const context = selectionContext(text, tokens, index, index).sentence;
    setRange({ a: index, b: index });
    if (next !== undefined) {
      setStatus(token.k, next, hover.answerFor(index)?.translation, context);
      if (next === 1) preview(index, true);
      else hover.clear();
    } else {
      if (!saved) setStatus(token.k, 1, undefined, context);
      void inline.toggle(lang, text, tokens, index, undefined, localOnly);
    }
  };

  const selectPhrase = () => {
    const selection = window.getSelection();
    const area = root.current;
    if (!selection || selection.isCollapsed || !selection.rangeCount || !area ||
        !area.contains(selection.anchorNode) || !area.contains(selection.focusNode)) return;
    const selectionRange = selection.getRangeAt(0);
    const words = Array.from(area.querySelectorAll<HTMLElement>("[data-study-index]"))
      .filter((node) => selectionRange.intersectsNode(node));
    const a = Number(words[0]?.dataset.studyIndex);
    const b = Number(words.at(-1)?.dataset.studyIndex);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return;
    hover.clear();
    setRange({ a, b });
  };

  const currentHover = hover.preview?.target.index;
  const firstWord = tokens.findIndex((token) => token.w);
  const style = settings.blur_known_words === "1" || settings.word_style === "line" ? "mark-line" : "mark-tint";
  return (
    <div className={`chat-study md ${style}`} data-study-passage ref={root}
      style={{ fontFamily: look.font.stack }}
      onMouseUp={selectPhrase}
      onMouseLeave={hover.clear}
      onKeyDown={(event) => {
        if (event.key === "Escape" && range) {
          event.preventDefault();
          event.stopPropagation();
          setRange(undefined);
        }
      }}>
      {sentences.map((sentence, row) => {
        const { start, end } = ranges[row];
        const shown = selected && selected.tokenIndex >= start && selected.tokenIndex < end;
        return (
          <Fragment key={row}>
            <div className="chat-study-line">
              <p lang={lang} dir="auto">
                {prepared ? tokens.slice(start, end).map((token, offset) => {
                  const index = start + offset;
                  const inSelection = range && index >= range.a && index <= range.b;
                  if (!token.w) return inSelection
                    ? <span key={index} className="sel-gap">{token.t}</span>
                    : <Fragment key={index}>{token.t}</Fragment>;
                  const status = terms[token.k]?.status ?? 0;
                  const hoverKnown = hoverEnabled && status >= 4;
                  const pin = !hoverKnown && pins[token.s]?.word === token.t ? pins[token.s].translation : undefined;
                  const kept = keepHover && !hoverKnown && retained[token.s]?.word === token.t ? retained[token.s].translation : undefined;
                  const translation = pin || (!hoverKnown && index === currentHover ? hover.preview?.meaning : undefined) || kept;
                  return (
                    <StudyWord key={index} data-study-index={index} role="button"
                      tabIndex={index === (focusIndex ?? firstWord) ? 0 : -1}
                      className={`w s${status}${inSelection ? (range.a === range.b ? " sel" : " sel-range") : ""}`}
                      translation={translation} pinAt={pin ? token.s : undefined}
                      onClick={() => selectWord(index, true)}
                      onFocus={() => setFocusIndex(index)}
                      onPointerEnter={(event) => { if (event.pointerType === "mouse" && !event.buttons) preview(index); }}
                      onPointerLeave={hover.clear}
                      onKeyDown={(event) => {
                        if (event.altKey || event.metaKey || event.ctrlKey) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectWord(index, false);
                        } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                          event.preventDefault();
                          const step = event.key === "ArrowLeft" ? -1 : 1;
                          let next = index + step;
                          while (tokens[next] && !tokens[next].w) next += step;
                          root.current?.querySelector<HTMLElement>(`[data-study-index="${next}"]`)?.focus();
                        } else {
                          const status = statusShortcuts.get(event.key.toLowerCase());
                          if (status !== undefined && selected && selected.words <= EXPR_MAX_WORDS) {
                            event.preventDefault();
                            setStatus(selected.key, status, undefined, selected.sentence);
                          }
                        }
                      }}>
                      {displayText(token.t, lang)}
                    </StudyWord>
                  );
                }) : sentence}
              </p>
              <button type="button" className="icon-btn chat-study-audio"
                aria-label={t("Écouter la phrase", "Play sentence")} title={t("Écouter la phrase", "Play sentence")}
                onClick={() => { onAudio?.(); void pronouncePracticeSentence(sentence, lang); }}>
                <Icon name="speaker" size={14} />
              </button>
            </div>
            {shown && <div className="chat-study-lookup">
              <WordPanel lang={lang} compact sel={selected} terms={terms} term={terms[selected.key]}
                onClose={() => setRange(undefined)}
                shareWordRequest={selected.words === 1} localWordLookup={localOnly}
                batchLookup={localOnly && selected.words === 1 && (terms[selected.key]?.status ?? 0) < 4}
                preparedTranslation={selected.words === 1 ? hover.answerFor(selected.tokenIndex) : undefined}
                onSelectPhrase={(a, b) => setRange({ a, b })}
                onSavedExpression={(term) => {
                  publishStudyTerm({ lang, term: term.term, status: term.status, translation: term.translation, context: term.context, lemma: term.lemma });
                }}
                onStatus={setStatus}
                onTranslation={(term, translation, note, context, automatic) => {
                  const saved = termsRef.current[term];
                  if (!automatic || (saved && !saved.translation)) {
                    persist({ lang, term, status: automatic ? undefined : saved?.status ?? 1, translation, note, context });
                  }
                }}
              />
            </div>}
          </Fragment>
        );
      })}
      {(loadError || sentences.length < reply.requested) && (
        <p className="chat-study-note">
          {loadError || (sentences.length
            ? t(`${sentences.length} phrases vérifiées sur ${reply.requested}.`, `${sentences.length} of ${reply.requested} sentences verified.`)
            : t("Aucune phrase ne répond aux critères i+1 pour cette page.", "No sentences met the i+1 check for this page."))}
        </p>
      )}
    </div>
  );
}
