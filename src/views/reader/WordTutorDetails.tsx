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

export function TutorText({ line, lang }: { line: ExplanationLine; lang: LangCode }) {
  return (
    <span className="word-tutor-line">
      <bdi lang={lang}>{displayText(line.text, lang)}</bdi>
      {line.reading && <bdi className="word-tutor-reading" lang={`${lang}-Latn`}>{line.reading}</bdi>}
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
    <li className="word-chunk-row">
      <TutorText line={line} lang={lang} />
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

export function WordTutorDetails({ answer, prior, lang, terms, onSaved, onRelated }: {
  answer: Explanation;
  prior?: Explanation | null;
  lang: LangCode;
  terms: Record<string, Term>;
  onSaved(term: Term): void;
  onRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void;
}) {
  const vocabulary = answer.vocabulary;
  const expressions = useMemo(() => [...new Set([
    ...(vocabulary?.chunks ?? []).map((line) => line.text),
    ...(vocabulary?.relatives ?? []).map((row) => row.text),
  ])], [vocabulary]);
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
  const seen = new Set([prior?.usage, prior?.insight, ...(prior?.vocabulary?.chunks ?? []).map((line) => line.text)]
    .filter((text): text is string => !!text).map(normalize));
  const distinct = (text: string) => {
    const key = normalize(text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const notes = [answer.usage, answer.insight].filter((note): note is string => !!note && distinct(note));
  const chunks = vocabulary?.chunks.filter((line) => distinct(line.text)).slice(0, 3) ?? [];
  const parts = answer.parts.filter((line) => distinct(line.text));
  const forms = vocabulary?.forms.filter((line) => distinct(line.text)).slice(0, 3) ?? [];
  const relatives = vocabulary?.relatives.filter((line) => distinct(line.text)).slice(0, 3) ?? [];
  const example = answer.examples.find((line) => distinct(line.text));
  const hasContent = notes.length || chunks.length || parts.length || forms.length || relatives.length || example || answer.correction;
  const statusOf = (text: string) => {
    const row = records[text];
    return row && (terms[row.term] ?? row);
  };
  return (
    <div className="word-tutor-details" data-tutor-snippet="">
      {answer.correction && (
        <p className="word-context-usage">{t("Mot probablement entendu", "Likely intended word")} · <bdi lang={lang}>{answer.correction}</bdi></p>
      )}
      {notes.map((note) => <p key={note} className="word-context-usage">{note}</p>)}
      {!!parts.length && (
        <section className="word-tutor-section">
          <h3>{t("Composition", "Word structure")}</h3>
          <ul className="word-tutor-list">
            {parts.map((line) => <li key={line.text}><TutorText line={line} lang={lang} /></li>)}
          </ul>
        </section>
      )}
      {example && <TutorText line={example} lang={lang} />}
      {!hasContent && <p className="wp-note">{answer.compact
        ? t("Aucune note pour ce mot.", "No Insight for this word.")
        : t("Aucun complément pour ce mot.", "No further notes for this word.")}</p>}
      {!!chunks.length && (
        <section className="word-tutor-section">
          {!answer.compact && <h3>{t("Expressions utiles", "Useful expressions")}</h3>}
          <ul className="word-tutor-list">
            {chunks.map((line) => <ChunkRow key={line.text} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />)}
          </ul>
        </section>
      )}
      {!!forms.length && (
        <section className="word-tutor-section">
          <h3>{t("Formes utiles", "Useful forms")}</h3>
          <dl className="word-forms-list">
            {forms.map((form) => (
              <div key={form.text}>
                <dt>{form.label}</dt>
                <dd><TutorText line={form} lang={lang} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {!!relatives.length && (
        <section className="word-tutor-section">
          <h3>{t("Mots liés", "Related words")}</h3>
          <ul className="word-tutor-list">
            {relatives.map((row, index) => (
              <li key={index}>
                <button type="button" className="word-relative-row" onClick={(event) => onRelated(row, statusOf(row.text), event.currentTarget)}>
                  <TermStatus term={statusOf(row.text)} />
                  <span>
                    <bdi lang={lang}>{displayText(row.text, lang)}</bdi>
                    {row.reading && <> <bdi className="word-tutor-reading" lang={`${lang}-Latn`}>{row.reading}</bdi></>}
                  </span>
                  <bdi>{row.translation}</bdi>
                  <Icon name="right" size={13} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
