import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { useCompact } from "../components/MobileNav";
import {
  MilahButton,
  MilahDragBar,
  MilahEmptyState,
  MilahIconButton,
  MilahPageHeader,
  MilahSearchField,
  MilahSegmented,
} from "../components/milah";
import { api, errorText, isTauri } from "../lib/api";
import { exportVocabulary } from "../lib/menu";
import { count, t } from "../lib/i18n";
import { langInfo } from "../lib/langs";
import { useApp } from "../lib/store";
import { pronounce } from "../lib/pronounce";
import type { Term, TermQuery } from "../lib/types";

const PAGE = 60;

export function Vocabulary() {
  const lang = useApp((s) => s.lang());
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
    const timer = window.setTimeout(() => void load(0), search ? 160 : 0);
    return () => {
      window.clearTimeout(timer);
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
      <MilahDragBar>
        <MilahSearchField
          label={t("Chercher un mot ou un sens", "Search vocabulary")}
          value={search}
          onChange={setSearch}
        />
        {isTauri ? (
          <MilahButton variant="quiet" size="sm" icon="export" onClick={exportCsv} title={t("Exporter en CSV", "Export CSV")}>
            {t("Exporter", "Export")}
          </MilahButton>
        ) : null}
      </MilahDragBar>
      <div className="view">
        <div className="milah-library-wrap">
          <MilahPageHeader
            title={t("Vocabulaire", "Vocabulary")}
            meta={`${langInfo(lang).name} · ${count(total, "terme", "termes", "term", "terms")}`}
          >
            <MilahSegmented<TermQuery["filter"]>
              label={t("Filtrer", "Filter")}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "learning", label: compact ? t("À l'étude", "Learning") : t("En apprentissage", "Learning") },
                { value: "known", label: t("Connus", "Known") },
                { value: "phrases", label: t("Expressions", "Phrases") },
                { value: "ignored", label: t("Ignorés", "Ignored") },
                { value: "all", label: t("Tous", "All") },
              ]}
            />
          </MilahPageHeader>

          {!loading && items.length === 0 ? (
            <MilahEmptyState
              icon="vocab"
              title={search.trim() ? t("Aucun résultat", "No matches") : t("Aucun terme", "No terms yet")}
              description={
                search.trim()
                  ? t("Essayez un autre filtre ou terme de recherche.", "Try a different filter or search term.")
                  : t("Les mots enregistrés dans le lecteur apparaissent ici.", "Words you look up in the Reader appear here.")
              }
              actions={
                search.trim() ? (
                  <MilahButton variant="secondary" size="sm" onClick={() => setSearch("")}>
                    {t("Effacer", "Clear search")}
                  </MilahButton>
                ) : undefined
              }
            />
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
                    <span>{tm.term}</span>
                    <MilahIconButton
                      size="sm"
                      onClick={() => void pronounce(tm.term, lang, settings[`voice_${lang}`])}
                      aria-label={t(`Prononcer ${tm.term}`, `Pronounce ${tm.term}`)}
                      title={t(`Prononcer ${tm.term}`, `Pronounce ${tm.term}`)}
                    >
                      <Icon name="speaker" size={14} />
                    </MilahIconButton>
                  </span>
                  <span className="vocab-tr" role="cell" dir="auto">
                    {tm.translation || <span className="muted">·</span>}
                  </span>
                  <span className="vocab-ctx" role="cell" lang={lang} dir="auto" title={tm.context}>
                    {tm.context || "·"}
                  </span>
                  <span role="cell">
                    <span className="status-dots" role="group" aria-label={t(`Statut de ${tm.term}`, `Status of ${tm.term}`)}>
                      {[1, 2, 3, 4].map((s) => (
                        <button
                          key={s}
                          type="button"
                          data-status={s}
                          data-active={tm.status === s ? "true" : undefined}
                          aria-pressed={tm.status === s}
                          aria-label={s === 4 ? t("Connu", "Known") : t(`Niveau ${s}`, `Level ${s}`)}
                          title={s === 4 ? t("Connu", "Known") : t(`Niveau ${s}`, `Level ${s}`)}
                          className={`s${s} ${tm.status === s ? "on" : ""}`}
                          onClick={() => void setStatus(tm, s)}
                        >
                          {s === 4 ? <Icon name="check" size={13} stroke={2.4} /> : s}
                        </button>
                      ))}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {items.length < total ? (
            <div style={{ display: "flex", justifyContent: "center", padding: 20 }}>
              <MilahButton variant="secondary" onClick={() => void load(items.length)} disabled={loading}>
                {t("Afficher plus", "Show more")}
              </MilahButton>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
