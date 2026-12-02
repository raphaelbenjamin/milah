import { useEffect, useMemo, useState } from "react";
import { MilaIconButton } from "../../components/mila";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import type { Explanation, ExplanationLine, LangCode, Term, TutorRelative } from "../../lib/types";
import { ExplanationParts } from "./ReaderExplain";

const relationLabels = () => ({
  inflection: t("Formes fléchies", "Inflections"),
  family: t("Famille de mots", "Word family"),
  semantic: t("Sens proches", "Related meanings"),
});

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
        <MilaIconButton size="sm" aria-label={playLabel} title={playLabel} onClick={() => void pronounce(line.text, lang, voice)}>
          <Icon name="speaker" size={14} />
        </MilaIconButton>
        <MilaIconButton size="sm" aria-label={saveLabel} title={saveLabel} aria-disabled={added || saving} aria-busy={saving}
          data-saved={added || undefined} onClick={() => { if (!added && !saving) void save(); }}>
          <Icon name={added ? "check" : "plus"} size={14} />
        </MilaIconButton>
      </div>
    </li>
  );
}

export function WordTutorDetails({ answer, lang, terms, onSaved, onRelated }: {
  answer: Explanation;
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

  const labels = relationLabels();
  const statusOf = (text: string) => {
    const row = records[text];
    return row && (terms[row.term] ?? row);
  };
  return (
    <div className="word-tutor-details" data-tutor-snippet="">
      {!!vocabulary?.chunks.length && (
        <section className="word-tutor-section" aria-label={t("Expressions courantes", "Common chunks")}>
          <h3>{t("Expressions courantes", "Common chunks")}</h3>
          <ul className="word-tutor-list">
            {vocabulary.chunks.map((line, index) => (
              <ChunkRow key={index} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />
            ))}
          </ul>
        </section>
      )}
      {!!vocabulary?.forms.length && (
        <details className="word-tutor-section">
          <summary>{t("Formes du mot", "Word forms")}<Icon name="chevron" size={14} /></summary>
          <dl className="word-forms-list">
            {vocabulary.forms.map((form, index) => (
              <div key={index}>
                <dt>{form.label}</dt>
                <dd><TutorText line={form} lang={lang} /></dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {!!vocabulary?.relatives.length && (
        <details className="word-tutor-section">
          <summary>{t("Mots liés", "Related words")}<Icon name="chevron" size={14} /></summary>
          {(Object.keys(labels) as TutorRelative["relation"][]).map((relation) => {
            const rows = vocabulary.relatives.filter((row) => row.relation === relation);
            return rows.length > 0 && (
              <div className="word-relative-group" key={relation}>
                <h4>{labels[relation]}</h4>
                <ul className="word-tutor-list">
                  {rows.map((row, index) => {
                    const record = statusOf(row.text);
                    return (
                      <li key={index}>
                        <button type="button" className="word-relative-row" onClick={(event) => onRelated(row, record, event.currentTarget)}>
                          <TermStatus term={record} />
                          <bdi lang={lang}>{displayText(row.text, lang)}</bdi>
                          <bdi>{row.translation}</bdi>
                          <Icon name="right" size={13} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </details>
      )}
      {answer.insight && (
        <details className="word-tutor-section word-tutor-insight">
          <summary><Icon name="sparkle" size={14} />{t("Nuance de langue", "Language insight")}<Icon name="chevron" size={14} /></summary>
          <p>{answer.insight}</p>
        </details>
      )}
      {!!(answer.parts.length || answer.examples.length || answer.related?.length) && (
        <details className="word-tutor-section">
          <summary>{t("Exemples et détails", "Examples and details")}<Icon name="chevron" size={14} /></summary>
          {!!answer.parts.length && <ExplanationParts parts={answer.parts} lang={lang} />}
          {answer.examples.map((example, index) => <TutorText key={index} line={example} lang={lang} />)}
          {!!answer.related?.length && <p className="word-tutor-legacy" lang={lang} dir="auto">{answer.related.join(" · ")}</p>}
        </details>
      )}
    </div>
  );
}
