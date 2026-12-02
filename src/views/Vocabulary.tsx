import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { useCompact } from "../components/MobileNav";
import { Segmented } from "../components/ui";
import { SearchField, ToolButton, WindowBar } from "../presentation/WindowControls";
import { api, errorText, isTauri } from "../lib/api";
import { exportVocabulary } from "../lib/menu";
import { count, t } from "../lib/i18n";
import { inLang } from "../lib/langs";
import { useApp } from "../lib/store";
import { pronounce } from "../lib/pronounce";
import type { Term, TermQuery } from "../lib/types";

const PAGE = 60;

export function Vocabulary() {
  const lang = useApp((s) => s.lang)();
  const settings = useApp((s) => s.settings);
  const compact = useCompact();
  const toast = useApp((s) => s.toast);
  const refreshKnown = useApp((s) => s.refreshKnown);
  const [filter, setFilter] = useState<TermQuery["filter"]>("learning");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<Term[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  const load = async (offset = 0) => {
    const id = ++request.current;
    setLoading(true);
    try {
      const res = await api().termsList({ lang, filter, search, limit: PAGE, offset });
      if (request.current !== id) return;
      setItems((prev) => (offset ? [...prev, ...res.items] : res.items));
      setTotal(res.total);
    } catch (e) {
      if (request.current === id) toast(errorText(e), "error");
    } finally {
      if (request.current === id) setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => void load(0), search ? 180 : 0);
    return () => {
      window.clearTimeout(t);
      request.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, filter, search]);

  const setStatus = async (tm: Term, status: number) => {
    setItems((prev) => prev.map((x) => (x.term === tm.term ? { ...x, status: status as Term["status"] } : x)));
    await api().termSet({ lang, term: tm.term, status });
    if (status === 4 || tm.status === 4) void refreshKnown();
  };

  const exportCsv = () => exportVocabulary(lang);

  return (
    <>
      <WindowBar title={t("Vocabulaire", "Vocabulary")}>
        <SearchField
          label={t("Chercher un mot ou un sens", "Search vocabulary")}
          value={search}
          onChange={setSearch}
        />
        {isTauri && (
          <ToolButton onClick={exportCsv} title={t("Exporter en CSV", "Export as CSV")}>
            <Icon name="export" size={14} /> {t("Exporter", "Export")}
          </ToolButton>
        )}
      </WindowBar>
      <div className="view">
        <div className="view-inner">
          <header className="page-head">
            <div>
              <h1>{t("Vocabulaire", "Vocabulary")}</h1>
              <p>{t(`Mots et expressions ${inLang(lang)}`, `Words and phrases ${inLang(lang)}`)}</p>
            </div>
            <span className="muted num">{count(total, "terme", "termes", "term", "terms")}</span>
          </header>

          <div className="vocab-toolbar">
            <Segmented
              id="vocab-filter"
              label={t("Filtrer", "Filter")}
              value={filter}
              onChange={(v) => setFilter(v as TermQuery["filter"])}
              options={[
                { value: "learning", label: compact ? t("À l'étude", "Learning") : t("En apprentissage", "Learning") },
                { value: "known", label: t("Connus", "Known") },
                { value: "phrases", label: t("Expressions", "Phrases") },
                { value: "ignored", label: t("Ignorés", "Ignored") },
                { value: "all", label: t("Tous", "All") },
              ]}
            />
          </div>

          {!loading && items.length === 0 ? (
            <div className="empty">
              <Icon name="vocab" size={28} />
              <h3>{t("Aucun terme", "No terms")}</h3>
              <p>{search.trim()
                ? t("Modifiez la recherche ou le filtre.", "Change the search or filter.")
                : t("Les mots enregistrés dans le lecteur apparaissent ici.", "Words you save in the Reader appear here.")}</p>
            </div>
          ) : (
            <div className="vocab-list" role="table" aria-label={t("Vocabulaire", "Vocabulary")} aria-busy={loading}>
              <div className="vocab-row head" role="row">
                <span role="columnheader">{t("Terme", "Term")}</span>
                <span role="columnheader">{t("Sens", "Meaning")}</span>
                <span role="columnheader">{t("Contexte", "Context")}</span>
                <span role="columnheader">{t("Statut", "Status")}</span>
              </div>
              {items.map((tm) => (
                <div key={tm.term} className="vocab-row" role="row">
                  <span className="vocab-term" role="cell" lang={lang} dir="auto">
                    {tm.term}
                    <button
                      className="icon-btn"
                      style={{ width: 26, height: 26 }}
                      onClick={() => void pronounce(tm.term, lang, settings[`voice_${lang}`])}
                      aria-label={t(`Prononcer ${tm.term}`, `Pronounce ${tm.term}`)}
                      title={t(`Prononcer ${tm.term}`, `Pronounce ${tm.term}`)}
                    >
                      <Icon name="speaker" size={14} />
                    </button>
                  </span>
                  <span className="vocab-tr" role="cell" dir="auto">{tm.translation || <span className="muted">·</span>}</span>
                  <span className="vocab-ctx" role="cell" lang={lang} dir="auto" title={tm.context}>
                    {tm.context || "·"}
                  </span>
                  <span role="cell">
                    <span className="status-dots" role="group" aria-label={t(`Statut de ${tm.term}`, `Status of ${tm.term}`)}>
                      {[1, 2, 3, 4].map((s) => (
                        <button key={s} aria-pressed={tm.status === s} aria-label={s === 4 ? t("Connu", "Known") : t(`Niveau ${s}`, `Level ${s}`)} title={s === 4 ? t("Connu", "Known") : t(`Niveau ${s}`, `Level ${s}`)} className={`s${s} ${tm.status === s ? "on" : ""}`} onClick={() => setStatus(tm, s)}>
                          {s === 4 ? <Icon name="check" size={13} stroke={2.4} /> : s}
                        </button>
                      ))}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
          {items.length < total && (
            <div style={{ display: "flex", justifyContent: "center", padding: 20 }}>
              <button className="btn soft" onClick={() => load(items.length)} disabled={loading}>
                {t("Afficher plus", "Show more")}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
