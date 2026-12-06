import { useEffect, useMemo, useState } from "react";
import { MilahIconButton } from "../../components/milah";
import { Icon } from "../../components/Icon";
import { api, errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import { pronounce } from "../../lib/pronounce";
import { useApp } from "../../lib/store";
import { displayText } from "../../lib/tokenize";
import type { Explanation, ExplanationLine, LangCode, Term, TutorForm, TutorRelative } from "../../lib/types";

function TermStatus({ term }: { term?: Term }) {
  if (!term || term.status < 1 || term.status > 4) return null;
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

function TutorText({ line, lang, term, tag }: { line: ExplanationLine; lang: LangCode; term?: Term; tag?: string }) {
  const sourceWidth = visualLength(line.text) + (line.reading ? visualLength(line.reading) + 1 : 0) + (tag ? tag.length + 2 : 0);
  const stacked = sourceWidth > 16 || visualLength(line.translation) > 22;
  return (
    <span className="word-tutor-line" data-stacked={stacked || undefined}>
      <span className="word-tutor-source">
        <TermStatus term={term} />
        <bdi lang={lang}>{displayText(line.text, lang)}</bdi>
        {line.reading && <bdi className="word-tutor-reading" lang={`${lang}-Latn`}>{line.reading}</bdi>}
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

function FormRow({ form, lang, term }: { form: TutorForm; lang: LangCode; term?: Term }) {
  return (
    <li className="word-tutor-row">
      <TutorText line={form} lang={lang} term={term} tag={form.label} />
      <div className="word-chunk-actions">
        <SpeakButton text={form.text} lang={lang} />
      </div>
    </li>
  );
}

function NavigableRow({ relative, lang, term, tag, onRelated }: {
  relative: TutorRelative;
  lang: LangCode;
  term?: Term;
  tag?: string;
  onRelated(relative: TutorRelative, record: Term | undefined, button: HTMLButtonElement): void;
}) {
  return (
    <li className="word-tutor-row word-navigable-row">
      <button type="button" className="word-relative-trigger"
        onClick={(event) => onRelated(relative, term, event.currentTarget)}>
        <TutorText line={relative} lang={lang} term={term} tag={tag} />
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
    ...(answer?.parts ?? []),
    ...(answer?.examples ?? []),
  ];
}

export function WordTutorDetails({ mode, answer, prior, selected, gloss, lang, terms, onSaved, onRelated }: {
  mode: "insight" | "explore";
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
  const expressionsList = [...chunks, ...examples];
  const note = [answer.usage, answer.insight].find((text): text is string =>
    !!text && normalize(text) !== glossKey && distinct(text));
  const statusOf = (text: string) => {
    const row = records[text];
    return row ? terms[row.term] ?? row : terms[text];
  };

  if (mode === "insight") {
    const hasInsight = !!(note || base || expressionsList.length || relatives.length || parts.length || answer.correction);
    if (!hasInsight) {
      return (
        <div className="word-tutor-details word-insight-card" data-tutor-snippet="">
          <p className="wp-note">{t("Aucune note particulière pour ce mot.", "No extra insight needed for this word.")}</p>
        </div>
      );
    }
    return (
      <div className="word-tutor-details word-insight-card" data-tutor-snippet="">
        {answer.correction && (
          <p className="word-context-usage">{t("Mot probablement entendu", "Likely intended word")} · <bdi lang={lang}>{answer.correction}</bdi></p>
        )}
        {note && <p className="word-context-usage word-insight-note">{note}</p>}
        {(base || relatives.length > 0 || parts.length > 0 || expressionsList.length > 0) && (
          <ul className="word-tutor-list" aria-label={t("Éclairage", "Insight")}>
            {base && (
              <NavigableRow key={base.text} relative={base} lang={lang} term={statusOf(base.text)}
                tag={t("Base", "Base")} onRelated={onRelated} />
            )}
            {relatives.map((row) => (
              <NavigableRow key={row.text} relative={row} lang={lang} term={statusOf(row.text)} onRelated={onRelated} />
            ))}
            {parts.map((line) => (
              <NavigableRow key={line.text} relative={{ ...line, relation: "family" }} lang={lang} term={statusOf(line.text)} onRelated={onRelated} />
            ))}
            {expressionsList.map((line) => (
              <ChunkRow key={line.text} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />
            ))}
          </ul>
        )}
      </div>
    );
  }

  const hasExplore = !!(base || forms.length || relatives.length || parts.length || expressionsList.length || note || answer.correction);
  if (!hasExplore) {
    return (
      <div className="word-tutor-details word-explore-panel" data-tutor-snippet="">
        <p className="wp-note">{t("Aucun complément pour ce mot.", "No further details for this word.")}</p>
      </div>
    );
  }

  return (
    <div className="word-tutor-details word-explore-panel" data-tutor-snippet="" aria-label={t("Explorer", "Explore")}>
      {base && (
        <section className="word-explore-group">
          <span className="word-explore-label">{t("Forme de base", "Base form")}</span>
          <ul className="word-tutor-list">
            <NavigableRow relative={base} lang={lang} term={statusOf(base.text)} onRelated={onRelated} />
          </ul>
        </section>
      )}
      {forms.length > 0 && (
        <section className="word-explore-group">
          <span className="word-explore-label">{t("Formes", "Forms")}</span>
          <ul className="word-tutor-list">
            {forms.map((form) => (
              <FormRow key={form.text} form={form} lang={lang} term={statusOf(form.text)} />
            ))}
          </ul>
        </section>
      )}
      {parts.length > 0 && (
        <section className="word-explore-group">
          <span className="word-explore-label">{lang === "zh" ? t("Composants", "Components") : t("Éléments", "Parts")}</span>
          <ul className="word-tutor-list">
            {parts.map((line) => (
              <NavigableRow key={line.text} relative={{ ...line, relation: "family" }} lang={lang} term={statusOf(line.text)} onRelated={onRelated} />
            ))}
          </ul>
        </section>
      )}
      {relatives.length > 0 && (
        <section className="word-explore-group">
          <span className="word-explore-label">{t("Mots liés", "Related")}</span>
          <ul className="word-tutor-list">
            {relatives.map((row) => (
              <NavigableRow key={row.text} relative={row} lang={lang} term={statusOf(row.text)} onRelated={onRelated} />
            ))}
          </ul>
        </section>
      )}
      {expressionsList.length > 0 && (
        <section className="word-explore-group">
          <span className="word-explore-label">{t("Expressions", "Expressions")}</span>
          <ul className="word-tutor-list">
            {expressionsList.map((line) => (
              <ChunkRow key={line.text} line={line} lang={lang} term={statusOf(line.text)} onSaved={onSaved} />
            ))}
          </ul>
        </section>
      )}
      {answer.correction && (
        <p className="word-context-usage">{t("Mot probablement entendu", "Likely intended word")} · <bdi lang={lang}>{answer.correction}</bdi></p>
      )}
      {note && <p className="word-context-usage">{note}</p>}
    </div>
  );
}
