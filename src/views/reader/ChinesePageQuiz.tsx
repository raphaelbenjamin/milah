import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "../../components/ui";
import { errorText } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { ChineseAnnotation, Explanation, Term, Token } from "../../lib/types";
import { useChineseAnnotations } from "./ChineseStudy";
import { requestExplanationBatch, selectionContext } from "./pagePreload";

interface Entry {
  word: string;
  pinyin: string;
  meaning: string;
  sentence?: string;
  example?: string;
}

const extras: [string, string, string, string][] = [
  ["白", "bái", "white", "blanc"], ["黑", "hēi", "black", "noir"],
  ["红", "hóng", "red", "rouge"], ["日", "rì", "day", "jour"],
  ["衣服", "yīfu", "clothing", "vêtements"], ["钱", "qián", "money", "argent"],
  ["回", "huí", "return", "revenir"], ["纸", "zhǐ", "paper", "papier"],
  ["商店", "shāngdiàn", "shop", "magasin"], ["学生", "xuésheng", "student", "élève"],
  ["天气", "tiānqì", "weather", "météo"], ["昨天", "zuótiān", "yesterday", "hier"],
];

const clean = (s: string) => s.trim().split(/[;／]/)[0].trim();
const normalized = (s: string) => s.toLowerCase().replace(/[\s'’-]/g, "");

function optionsFor(entry: Entry, pool: Entry[], kind: "pinyin" | "meaning", seed: number) {
  const seen = new Set([normalized(entry[kind])]);
  const options = [entry];
  const alternatives = [...pool].sort((a, b) =>
    Math.abs(a.pinyin.length - entry.pinyin.length) - Math.abs(b.pinyin.length - entry.pinyin.length));
  for (const other of alternatives) {
    const key = normalized(other[kind]);
    if (options.length >= 4) break;
    if (!key || seen.has(key) || other.word === entry.word) continue;
    seen.add(key);
    options.push(other);
  }
  const offset = seed % options.length;
  return [...options.slice(offset), ...options.slice(0, offset)];
}

export function ChinesePageQuiz({ text, tokens, start, end, terms, onClose }: {
  text: string; tokens: Token[]; start: number; end: number; terms: Record<string, Term>; onClose(): void;
}) {
  const annotations = useChineseAnnotations(true, tokens, start, end);
  const targets = useMemo(() => {
    const targets = new Map<string, { selection: string; sentence: string; saved: string }>();
    for (let i = start; i < end; i++) {
      const token = tokens[i];
      if (!token?.w || !/\p{Script=Han}/u.test(token.t) || targets.has(token.k)) continue;
      const term = terms[token.k];
      if (term && term.status >= 1 && term.status <= 3) {
        targets.set(token.k, { selection: token.t, sentence: selectionContext(text, tokens, i, i).sentence, saved: term.translation });
      }
    }
    return [...targets.values()];
  }, [tokens, start, end, terms, text]);
  const [generated, setGenerated] = useState<Record<string, Explanation>>({});
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [error, setError] = useState("");
  const [drill, setDrill] = useState<{ entries: Entry[]; pool: Entry[] } | null>(null);
  const [position, setPosition] = useState(0);
  const [kind, setKind] = useState<"pinyin" | "meaning">("pinyin");
  const [picked, setPicked] = useState<Entry>();
  const entryOf = (word: string, annotation?: ChineseAnnotation, sentence?: string, saved?: string): Entry | undefined => {
    const answer = generated[word];
    const pinyin = annotation?.pinyin?.trim() || answer?.reading?.trim();
    const meaning = clean(saved || answer?.meaning || annotation?.gloss || "");
    if (!pinyin || !meaning) return;
    return { word, pinyin, meaning, sentence, example: answer?.examples[0]?.text };
  };
  const ready = targets.flatMap(({ selection, sentence, saved }) => {
    const entry = entryOf(selection, annotations[selection], sentence, saved);
    return entry ? [entry] : [];
  });
  const missing = targets.filter(({ selection, saved }) => !entryOf(selection, annotations[selection], undefined, saved));
  const fillMissing = async () => {
    if (request.current) return;
    const run = new AbortController();
    request.current = run;
    setBusy(true);
    setError("");
    try {
      for (let i = 0; i < missing.length && !run.signal.aborted; i += 12) {
        const batch = missing.slice(i, i + 12);
        const rows = await requestExplanationBatch("zh", batch.map((target) => ({ ...target, requireReading: true })));
        if (run.signal.aborted) break;
        setGenerated((previous) => {
          const next = { ...previous };
          rows.forEach((answer, index) => { if (answer) next[batch[index].selection] = answer; });
          return next;
        });
      }
    } catch (error) {
      if (!run.signal.aborted) setError(errorText(error));
    } finally {
      request.current = null;
      if (!run.signal.aborted) setBusy(false);
    }
  };
  const current = drill?.entries[position];
  const pool = [
    ...Object.entries(annotations).flatMap(([word, data]) => {
      const entry = entryOf(word, data);
      return entry ? [entry] : [];
    }),
    ...extras.map(([word, pinyin, en, fr]) => ({ word, pinyin, meaning: t(fr, en) })),
  ];
  const options = current && drill ? optionsFor(current, drill.pool, kind, position * 3 + (kind === "pinyin" ? 1 : 2)) : [];
  const advance = () => {
    setPicked(undefined);
    if (kind === "pinyin") setKind("meaning");
    else {
      setKind("pinyin");
      setPosition((p) => p + 1);
    }
  };
  return (
    <Sheet open onClose={onClose} title={t("Quiz chinois de la page", "Chinese page quiz")} width={650}
      footer={current ? <button className="btn primary" type="button" disabled={!picked} onClick={advance}>
        {kind === "pinyin" ? t("Au sens", "Next: meaning") : t("Suivant", "Next")}
      </button> : undefined}>
      {current ? (
        <div className="zh-quiz">
          <div className="zh-quiz-head"><strong lang="zh">{current.word}</strong><small>{position + 1} / {drill!.entries.length}</small></div>
          <p>{kind === "pinyin" ? t("Quel pinyin correspond à ce mot ?", "Which pinyin matches these characters?")
            : t("Que signifie ce mot dans ce contexte ?", "What does this word mean here?")}</p>
          {kind === "meaning" && current.sentence && <small lang="zh">{current.sentence}</small>}
          <ol>
            {options.map((option, index) => <li key={option[kind]}>
              <button type="button" disabled={!!picked} data-result={picked && option === current ? "correct" : picked === option ? "wrong" : undefined}
                onClick={() => setPicked(option)}>
                <span>{String.fromCharCode(65 + index)}</span>{option[kind]}
              </button>
            </li>)}
          </ol>
          {picked && <div role="status" className="zh-quiz-feedback">
            {picked !== current && <small>{picked[kind]} → {picked.word} ({picked.pinyin}){kind === "meaning" ? ` · ${picked.meaning}` : ""}</small>}
            <strong>{current.word} ({current.pinyin}){kind === "meaning" ? ` — ${current.meaning}` : ""}</strong>
            {kind === "meaning" && (current.example || current.sentence) && <small lang="zh">{current.example || current.sentence}</small>}
          </div>}
        </div>
      ) : drill ? (
        <p>{t("Quiz terminé.", "Page quiz complete.")} <button className="btn sm soft" onClick={() => { setDrill(null); setPosition(0); }}>{t("Recommencer", "Start again")}</button></p>
      ) : (
        <div className="zh-quiz">
          <p>{targets.length ? t(`${ready.length} sur ${targets.length} mots prêts.`, `${ready.length} of ${targets.length} Learning words ready.`)
            : t("Marquez les mots à apprendre sur cette page.", "Mark words as Learning on this page to practice them here.")}</p>
          <div className="zh-quiz-start">
            <button type="button" className="btn primary" disabled={!ready.length || busy} onClick={() => setDrill({ entries: ready, pool: [...ready, ...pool] })}>{t("Commencer le quiz", "Start quiz")}</button>
            {!!missing.length && <button type="button" className="btn soft" disabled={busy} onClick={() => void fillMissing()}>
              {busy ? t("Préparation…", "Preparing…") : t("Compléter les mots manquants avec l’IA", "Fill missing words with AI")}
            </button>}
          </div>
          {error && <p role="status">{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
