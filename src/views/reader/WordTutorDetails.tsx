import { useEffect, useMemo, useState } from "react";
import { MilahIconButton } from "../../components/milah";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import type { Explanation, ExplanationLine, LangCode, Term, TutorRelative } from "../../lib/types";
function TermStatus({ term }: { term?: Term }) {
  if (!term || term.status < 1 || term.status > 4) return null;
  const known = term.status === 4;
  const label = known ? t("Connu", "Known") : t("À l’étude", "Learning");
  return <i className="word-relative-status" data-status={known ? "known" : "learning"} role="img" aria-label={label} title={label} />;
}

function TutorText({ line, lang, term }: { line: ExplanationLine; lang: LangCode; term?: Term }) {
  const stacked = Array.from(line.text + line.reading).length > 18 || Array.from(line.translation).length > 28;
  return (
    <span className="word-tutor-line" data-stacked={stacked || undefined}>
      <span className="word-tutor-source">
        <TermStatus term={term} />
        <bdi lang={lang}>{displayText(line.text, lang)}</bdi>
        {line.reading && <> <bdi className="word-tutor-reading" lang={`${lang}-Latn`}>{line.reading}</bdi></>}
      </span>
      <bdi className="word-tutor-gloss">{line.translation}</bdi>
    </span>
  );
}

function ChunkRow({ line, lang, term, onSaved }: { line: ExplanationLine; lang: LangCode; term?: Term; onSaved(term: Term): void }) {
  const voice = useApp((state) => state.settings[`voice_${lang}`]);
  const toast = useApp((state) => state.toast);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const added = saved || !!term;
  const playLabel = t(`Prononcer « ${line.text} »`, `Pronounce “${line.text}”`);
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
    <li className="word-tutor-row word-chunk-row">
      <TutorText line={line} lang={lang} term={term} />
      <div className="word-chunk-actions">
        <MilahIconButton size="sm" aria-label={playLabel} title={playLabel} onClick={() => void pronounce(line.text, lang, voice)}>
          <Icon name="speaker" size={14} />
        </MilahIconButton>
        <MilahIconButton size="sm" aria-label={saveLabel} title={saveLabel} aria-disabled={added || saving} aria-busy={saving}
          data-saved={added || undefined} onClick={() => { if (!added && !saving) void save(); }}>
          <Icon name={added ? "check" : "plus"} size={14} />
        </MilahIconButton>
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
    ...(answer?.parts ?? []),
    ...(answer?.examples ?? []),
  ];
}

export function WordTutorDetails({ answer, prior, selected, gloss, lang, terms, onSaved, onRelated }: {
  answer: Explanation;
  prior?: Explanation | null;
  selected: string;
  gloss: string;
  lang: LangCode;
  terms: Record<string, Term>;
  onSaved(term: Term): void;
  onRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void;
}) {
  const vocabulary = answer.vocabulary;
  const expressions = useMemo(() => [...new Set(tutorLines(answer).map((line) => line.text))]
    .filter((text) => Array.from(text).length <= 160).slice(0, 16), [answer]);
  const [records, setRecords] = useState<Record<string, Term>>({});
  useEffect(() => {
    if (!expressions.length) return;
    let current = true;
    void api().tutorTerms(lang, expressions).then((result) => {
      if (current) setRecords(result);
    }).catch(() => {});
    return () => { current = false; };
  }, [lang, expressions]);

  const normalize = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const seen = new Set([prior?.usage, prior?.insight, ...tutorLines(prior).map((line) => line.text)]
    .filter((text): text is string => !!text).map(normalize));
  const distinct = (text: string) => {
    const key = normalize(text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const selectedKey = normalize(selected);
  const glossKey = normalize(gloss);
  const newLine = (line: ExplanationLine) =>
    (normalize(line.text) !== selectedKey || normalize(line.translation) !== glossKey) && distinct(line.text);
  const base = answer.base && normalize(answer.base.text) !== selectedKey && newLine(answer.base)
    ? { ...answer.base, relation: "inflection" as const }
    : undefined;
  const forms = vocabulary?.forms.filter(newLine) ?? [];
  const relatives = vocabulary?.relatives.filter(newLine) ?? [];
  const chunks = vocabulary?.chunks.filter(newLine) ?? [];
  const parts = answer.parts.filter(newLine);
  const examples = answer.examples.filter(newLine);
  const note = [answer.usage, answer.insight].find((text): text is string =>
    !!text && normalize(text) !== glossKey && distinct(text));
  const hasRows = base || forms.length || relatives.length || chunks.length || parts.length || examples.length;
  const statusOf = (text: string) => {
    const row = records[text];
    return row ? terms[row.term] ?? row : terms[text];
  };

  return (
    <div className="word-tutor-details" data-tutor-snippet="">
      {!!hasRows && (
        <ul className="word-tutor-list" aria-label={answer.compact ? t("Éclairage", "Insight") : t("Explorer", "Explore")}>
          {forms.map((form) => (
            <li className="word-tutor-row" key={form.text} title={form.label}>
              <TutorText line={form} lang={lang} term={statusOf(form.text)} />
            </li>
          ))}
          {(base ? [base, ...relatives] : relatives).map((row) => (
            <li key={row.text}>
              <button type="button" className="word-tutor-row word-relative-row"
                onClick={(event) => onRelated(row, statusOf(row.text), event.currentTarget)}>
                <TutorText line={row} lang={lang} term={statusOf(row.text)} />
                <Icon name="right" size={13} />
              </button>
            </li>
          ))}
          {parts.map((line) => (
            <li className="word-tutor-row" key={line.text}>
              <TutorText line={line} lang={lang} term={statusOf(line.text)} />
            </li>
          ))}
          {[...chunks, ...examples].map((line) => (
            <ChunkRow key={line.text} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />
          ))}
        </ul>
      )}
      {answer.correction && (
        <p className="word-context-usage">{t("Mot probablement entendu", "Likely intended word")} · <bdi lang={lang}>{answer.correction}</bdi></p>
      )}
      {note && <p className="word-context-usage">{note}</p>}
      {!hasRows && !note && !answer.correction && <p className="wp-note">{answer.compact
        ? t("Aucune note pour ce mot.", "No Insight for this word.")
        : t("Aucun complément pour ce mot.", "No further notes for this word.")}</p>}
    </div>
  );
}
