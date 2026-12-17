import { useEffect, useMemo, useState } from "react";
import { MilahIconButton } from "../../components/milah";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import type { Explanation, ExplanationLine, LangCode, Term, TutorRelative } from "../../lib/types";

function TermStatus({ term, showNew }: { term?: Term; showNew?: boolean }) {
  if (!term) {
    if (!showNew) return null;
    const label = t("Nouveau", "New");
    return <i className="word-relative-status" data-status="new" role="img" aria-label={label} title={label} />;
  }
  if (term.status < 1 || term.status > 4) return null;
  const known = term.status === 4;
  const label = known ? t("Connu", "Known") : t("À l’étude", "Learning");
  return <i className="word-relative-status" data-status={known ? "known" : "learning"} role="img" aria-label={label} title={label} />;
}

/** Approximate visual width in Latin-equivalent characters so CJK + pinyin stacks cleanly. */
function visualLength(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += /[\u3000-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch) ? 2 : 1;
  }
  return width;
}

function TutorText({ line, lang, term, tag, showNew }: { line: ExplanationLine; lang: LangCode; term?: Term; tag?: string; showNew?: boolean }) {
  const sourceWidth = visualLength(line.text) + (line.reading ? visualLength(line.reading) + 1 : 0) + (tag ? tag.length + 2 : 0);
  const stacked = sourceWidth > 16 || visualLength(line.translation) > 22;
  return (
    <span className="word-tutor-line" data-stacked={stacked || undefined}>
      <span className="word-tutor-source">
        <TermStatus term={term} showNew={showNew} />
        {line.reading && <bdi className="word-tutor-reading" lang={`${lang}-Latn`}>{line.reading}</bdi>}
        <bdi lang={lang}>{displayText(line.text, lang)}</bdi>
        {tag && <span className="word-form-tag">{tag}</span>}
      </span>
      <bdi className="word-tutor-gloss">{line.translation}</bdi>
    </span>
  );
}

function SpeakButton({ text, lang }: { text: string; lang: LangCode }) {
  const voice = useApp((state) => state.settings[`voice_${lang}`]);
  const playLabel = t(`Prononcer « ${text} »`, `Pronounce “${text}”`);
  return (
    <MilahIconButton size="sm" aria-label={playLabel} title={playLabel} onClick={() => void pronounce(text, lang, voice)}>
      <Icon name="speaker" size={14} />
    </MilahIconButton>
  );
}

function SaveButton({ line, lang, term, onSaved }: { line: ExplanationLine; lang: LangCode; term?: Term; onSaved(term: Term): void }) {
  const toast = useApp((state) => state.toast);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const added = saved || !!term;
  const saveLabel = added ? t("Dans le vocabulaire", "In vocabulary") : t(`Apprendre « ${line.text} »`, `Save “${line.text}” for learning`);

  async function save() {
    setSaving(true);
    try {
      const row = await api().saveTutorExpression(lang, line.text, line.translation);
      onSaved(row);
      setSaved(true);
      toast(t("Expression dans le vocabulaire", "Expression in vocabulary"));
    } catch (error) {
      toast(errorText(error), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <MilahIconButton size="sm" aria-label={saveLabel} title={saveLabel} aria-disabled={added || saving} aria-busy={saving}
      data-saved={added || undefined} onClick={() => { if (!added && !saving) void save(); }}>
      <Icon name={added ? "check" : "plus"} size={14} />
    </MilahIconButton>
  );
}

function NavigableRow({ relative, lang, term, tag, showNew, onRelated }: {
  relative: TutorRelative;
  lang: LangCode;
  term?: Term;
  tag?: string;
  showNew?: boolean;
  onRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void;
}) {
  return (
    <li className="word-tutor-row word-navigable-row">
      <button type="button" className="word-relative-trigger"
        onClick={(event) => onRelated(relative, term, event.currentTarget)}>
        <TutorText line={relative} lang={lang} term={term} tag={tag} showNew={showNew} />
      </button>
      <div className="word-chunk-actions">
        <SpeakButton text={relative.lookup || relative.text} lang={lang} />
        <MilahIconButton size="sm" aria-label={t(`Explorer « ${relative.text} »`, `Inspect “${relative.text}”`)}
          title={t(`Explorer « ${relative.text} »`, `Inspect “${relative.text}”`)}
          onClick={(event) => onRelated(relative, term, event.currentTarget)}>
          <Icon name="right" size={13} />
        </MilahIconButton>
      </div>
    </li>
  );
}

function ChunkRow({ line, lang, term, onSaved }: { line: ExplanationLine; lang: LangCode; term?: Term; onSaved(term: Term): void }) {
  return (
    <li className="word-tutor-row word-chunk-row">
      <TutorText line={line} lang={lang} term={term} />
      <div className="word-chunk-actions">
        <SpeakButton text={line.text} lang={lang} />
        <SaveButton line={line} lang={lang} term={term} onSaved={onSaved} />
      </div>
    </li>
  );
}

function tutorLines(answer?: Explanation | null) {
  return [
    ...(answer?.base ? [answer.base] : []),
    ...(answer?.vocabulary?.relatives ?? []),
    ...(answer?.vocabulary?.chunks ?? []),
    ...(answer?.vocabulary?.forms ?? []),
    ...(answer?.context_parts ?? []),
    ...(answer?.parts ?? []),
    ...(answer?.examples ?? []),
  ];
}

export function WordTutorDetails({ answer, selected, gloss, lang, terms = {}, onSaved, onRelated }: {
  answer: Explanation;
  selected: string;
  gloss: string;
  lang: LangCode;
  terms?: Record<string, Term>;
  onSaved?(term: Term): void;
  onRelated?(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void;
}) {
  const vocabulary = answer.vocabulary;
  const expressions = useMemo(() => [...new Set(tutorLines(answer).map((line) => line.text))]
    .filter((text) => Array.from(text).length <= 160).slice(0, 16), [answer]);
  const [records, setRecords] = useState<Record<string, Term>>({});
  useEffect(() => {
    if (!expressions.length || !onSaved) return;
    let current = true;
    void api().tutorTerms(lang, expressions).then((result) => {
      if (current) setRecords(result);
    }).catch(() => {});
    return () => { current = false; };
  }, [lang, expressions, !!onSaved]);

  const normalize = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const selectedKey = normalize(selected);
  const uniqueBy = (initial: Iterable<string>) => {
    const seen = new Set(initial);
    return (line: ExplanationLine) => {
      const key = normalize(line.text);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    };
  };
  const distinctPhrase = uniqueBy([selectedKey]);
  const context = vocabulary?.chunks.filter(distinctPhrase).slice(0, 1) ?? [];
  const contextKey = context[0] ? normalize(context[0].text) : "";
  const nearby = context.length
    ? (answer.context_parts ?? []).filter(uniqueBy(contextKey ? [contextKey] : []))
    : [];
  const patterns = answer.examples.filter(distinctPhrase).slice(0, 3);
  const distinctStructure = uniqueBy(lang === "zh" ? [] : [selectedKey]);
  const base = answer.base && normalize(answer.base.text) !== selectedKey && distinctStructure(answer.base) ? [answer.base] : [];
  const parts = answer.parts.filter((line) => normalize(line.text) !== selectedKey && distinctStructure(line));
  const structure = [...base, ...parts];
  const glossKey = normalize(gloss);
  const contextNote = context.length && answer.insight
    && normalize(answer.insight) !== normalize(context[0].translation)
    && normalize(answer.insight) !== glossKey
    ? answer.insight
    : "";
  const note = answer.usage
    && normalize(answer.usage) !== glossKey
    && (!contextNote || normalize(answer.usage) !== normalize(contextNote))
    ? answer.usage
    : "";
  const statusOf = (text: string) => {
    const row = records[text];
    return row ? terms[row.term] ?? row : terms[text];
  };
  const showWordStatus = !!onRelated;
  const plain = (line: ExplanationLine, className = "word-tutor-row", term?: Term) => (
    <li key={line.text} className={className}><TutorText line={line} lang={lang} term={term} showNew={showWordStatus && !!term} /></li>
  );
  const expression = (line: ExplanationLine) => !onSaved ? plain(line) : (
    <ChunkRow key={line.text} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />
  );
  const component = (line: ExplanationLine) => {
    const term = statusOf(line.text);
    if (!onRelated || normalize(line.text) === selectedKey) {
      return (
        <li key={line.text} className={normalize(line.text) === selectedKey ? "word-tutor-row word-context-current" : "word-tutor-row"}>
          <TutorText line={line} lang={lang} term={term} showNew={showWordStatus} />
        </li>
      );
    }
    return (
      <NavigableRow key={line.text} relative={{ ...line, relation: "family" }} lang={lang}
        term={term} showNew={showWordStatus} onRelated={onRelated} />
    );
  };
  if (!context.length && !patterns.length && !structure.length && !note) return null;
  return (
    <div className="word-tutor-details unified-tutor" aria-label="AI Tutor" data-tutor-snippet="">
      {!!context.length && (
        <section>
          <h3>In this context</h3>
          <ul className="word-tutor-list">{context.map(expression)}</ul>
          {!!nearby.length && (
            <ul className="word-tutor-list word-context-breakdown" aria-label={t("Éléments de l’expression", "Expression breakdown")}>
              {nearby.map(component)}
            </ul>
          )}
          {contextNote && <p>{contextNote}</p>}
        </section>
      )}
      {!!patterns.length && (
        <section>
          <h3>Common patterns</h3>
          <ul className="word-tutor-list">{patterns.map(expression)}</ul>
        </section>
      )}
      {!!structure.length && (
        <section>
          <h3>Word structure</h3>
          <ul className="word-tutor-list">{structure.map(component)}</ul>
          {note && <p>{note}</p>}
        </section>
      )}
      {note && !structure.length && <p>{note}</p>}
    </div>
  );
}
