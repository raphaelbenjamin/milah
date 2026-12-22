import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Segmented } from "../../components/ui";
import { episodeOrder, type Episode, type Show } from "../../catalog/podcasts";
import { ago, openSource } from "../../lib/discover";
import { t } from "../../lib/i18n";
import { useImports } from "../../lib/imports";
import { useLessonOf } from "../../lib/known";
import { formatDuration, useApp } from "../../lib/store";
import { youtubeId } from "../../lib/covers";
import type { LangCode } from "../../lib/types";
import { coverage, rank } from "./recommend";
import { follow, thumb, episodeJob, urlOf, useShows } from "./shows";
import "./shows.css";

function Artwork({ show }: { show: Show }) {
  const [fallback, setFallback] = useState(0);
  const image =
    (!fallback && show.art) ||
    (fallback < 2 &&
      show.episodes[0] &&
      (show.episodes[0].audio
        ? show.episodes[0].image
        : thumb(show.episodes[0].id)));
  return (
    <span className="show-art">
      {image ? (
        <img
          loading="lazy"
          src={image}
          alt=""
          onError={() => setFallback(!fallback && show.art ? 1 : 2)}
        />
      ) : (
        <Icon name="podcast" size={28} />
      )}
    </span>
  );
}
type Model = ReturnType<typeof useShows>;
function Row({
  show,
  e,
  lang,
  model,
  lesson,
  open,
}: {
  show: Show;
  e: Episode;
  lang: LangCode;
  model: Model;
  lesson: number | null;
  open: () => void;
}) {
  const job = useImports((s) =>
    s.jobs.find(
      (j) =>
        j.spec.lang === lang &&
        j.spec.media &&
        (e.audio
          ? j.spec.media.url === e.audio
          : youtubeId(j.spec.media.url) === e.id),
    ),
  );
  const [checking, check] = useState(false);
  const [error, setError] = useState("");
  const a = model.analyses[e.id];
  const image = e.audio ? e.image || show.art : thumb(e.id);
  const pct = coverage(a);
  const done = lesson || job?.lessonId;
  const failed = job?.status === "error";
  const waiting = job && !done && !failed;
  const unavailable =
    /no caption track|aucune piste|no readable|private video|video unavailable/i.test(
      job?.error || error,
    );
  const action = done
    ? t("Dans la bibliothèque", "In Library")
    : waiting
      ? t("Importation…", "Importing…")
      : unavailable
        ? t("Indisponible", "Unavailable")
        : failed
          ? t("Réessayer", "Retry")
          : t("Ajouter à la bibliothèque", "Add to Library");
  const track =
    a?.track === "creator"
      ? t("Créateur", "Creator captions")
      : a?.track === "automatic"
        ? t("Automatiques", "Automatic captions")
        : t("Sous-titres", "Captions");
  function add() {
    if (done) return useApp.getState().openLesson(done);
    useImports.getState().enqueue(episodeJob(lang, show, e));
  }
  return (
    <div className="episode">
      <button className="ep-main" onClick={open} disabled={!!model.selected}>
        {image ? (
          <img loading="lazy" alt="" src={image} />
        ) : (
          <Icon name="podcast" size={24} />
        )}
        <span>
          <strong dir="auto">{e.title}</strong>
          <small>
            <bdi>{show.name}</bdi>{" "}
            {e.duration > 0 && <> · {formatDuration(e.duration)}</>}{" "}
            {e.at > 0 && <> · {ago(e.at)}</>}
            {e.views != null && (
              <>
                {" "}
                · {e.views.toLocaleString()} {t("vues", "views")}
              </>
            )}
          </small>
        </span>
      </button>
      {e.audio ? (
        <span className="ep-analysis audio-note">
          {t(
            "Audio · transcription à l’import",
            "Audio · transcribed on import",
          )}
        </span>
      ) : (
        <button
          className="ep-analysis"
          title={error || t("Analyser à nouveau", "Check vocabulary")}
          disabled={checking}
          onClick={async () => {
            check(true);
            setError("");
            try {
              await model.analyze(e.id);
            } catch (err) {
              setError(String(err));
            } finally {
              check(false);
            }
          }}
        >
          {checking ? (
            t("Analyse…", "Checking…")
          ) : error ? (
            unavailable ? (
              t("Sans sous-titres", "No captions")
            ) : (
              t("Réessayer", "Retry analysis")
            )
          ) : a ? (
            <>
              {track}
              {pct !== null && (
                <small>
                  ≈ {pct}% {t("connus", "known")} · {a.unfamiliar}{" "}
                  {t("inconnus", "unfamiliar")} ·{" "}
                  {pct >= 95
                    ? t("Facile", "Easy")
                    : pct >= 85
                      ? t("Modéré", "Moderate")
                      : t("Difficile", "Challenging")}
                </small>
              )}
            </>
          ) : (
            t("Vocabulaire", "Check vocabulary")
          )}
        </button>
      )}
      <button
        className="btn soft sm ep-add"
        aria-label={action + " · " + e.title}
        disabled={!model.links || !!waiting || (!done && unavailable)}
        title={job?.error || action}
        onClick={add}
      >
        {waiting || (unavailable && !done) || failed ? (
          action
        ) : (
          <Icon name={done ? "check" : "plus"} size={17} />
        )}
      </button>
    </div>
  );
}
export function Shows({ lang, level }: { lang: LangCode; level: number }) {
  const model = useShows(lang);
  const {
    selected,
    select,
    shows,
    follows,
    links,
    analyses,
    busy,
    refresh,
    failed,
    active,
    detail,
    audio,
    setAudio,
  } = model;
  const lessonOf = useLessonOf(lang);
  const lesson = (e: Episode) => lessonOf({ url: e.audio || urlOf(e.id) });
  const [expanded, expand] = useState(false);
  const [limit, setLimit] = useState(30);
  const [query, search] = useState("");
  const [popular, setPopular] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [input, setInput] = useState("");
  const categories = [
    ["language", t("Apprentissage", "Language learning")],
    ["world", t("Actualité et politique", "News & politics")],
    ["knowledge", t("Histoire et sciences", "History & science")],
    ["stories", t("Récits et enquêtes", "Stories & true crime")],
    ["life", t("Vie, culture et entretiens", "Life, culture & interviews")],
  ];
  const filtered = episodeOrder(
    detail?.episodes.filter((e) =>
      e.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    ) ?? [],
    popular && !audio,
  );
  const saved = shows.filter((s) => follows[s.id]);
  const { latest, recommended } = rank(
    shows,
    links ?? [],
    follows,
    level,
    (id) => analyses[id],
    (e) => !!lesson(e),
  );
  const ref = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  useLayoutEffect(() => {
    const view = ref.current?.closest(".view");
    if (view) view.scrollTop = selected ? 0 : scroll.current;
  }, [selected]);
  function open(s: Show) {
    scroll.current = ref.current?.closest(".view")?.scrollTop || 0;
    setLimit(30);
    search("");
    setPopular(false);
    select(s.id);
  }
  function shelf(label: string, list: Show[], following = false, grid = false) {
    return (
      list.length > 0 && (
        <section>
          <div className="collection-heading">
            <h2>{label}</h2>
            {following && list.length > 8 && (
              <button
                className="btn soft sm"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded
                  ? t("Réduire", "Show less")
                  : t("Tout voir", "See all")}
              </button>
            )}
          </div>
          <div className={grid ? "show-shelf all-shows" : "show-shelf"}>
            {list.map((s) => (
              <button key={s.id} onClick={() => open(s)}>
                <Artwork show={s} />
                <bdi>{s.name}</bdi>
              </button>
            ))}
          </div>
        </section>
      )
    );
  }
  function rows(label: string, list: { show: Show; e: Episode }[]) {
    return (
      list.length > 0 && (
        <section>
          <h2>{label}</h2>
          <div className={detail ? "" : "episode-pairs"}>
            {list.map(({ e, show }) => (
              <Row
                key={e.id}
                {...{ show, e, model, lang }}
                lesson={lesson(e)}
                open={() => open(show)}
              />
            ))}
          </div>
        </section>
      )
    );
  }
  return (
    <div className="shows" ref={ref} dir={lang === "he" ? "rtl" : "ltr"}>
      {detail ? (
        <>
          <button className="btn soft sm" onClick={() => select("")}>
            <Icon name="back" size={15} />
            {t("Découvrir", "Discover")}
          </button>
          <div className="show-detail">
            <Artwork show={detail} />
            <div>
              <h2 dir="auto">{detail.name}</h2>
              <p>
                {detail.publisher && (
                  <>
                    <bdi>{detail.publisher}</bdi> ·{" "}
                  </>
                )}
                {[
                  detail.topic,
                  detail.difficulty && "≈ " + detail.difficulty,
                  detail.spoken?.join(" / ").toUpperCase(),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {detail.description && (
                <p dir="auto">{detail.description.split("http")[0].trim()}</p>
              )}
              {detail.review && (
                <p>{t("Source à vérifier", "Source needs verification")}</p>
              )}
              <button
                className="btn primary sm"
                onClick={() => follow(lang, detail, !follows[selected])}
              >
                {follows[selected]
                  ? t("Retirer des favoris", "Remove from favorites")
                  : t("Ajouter aux favoris", "Add to favorites")}
              </button>
              {detail.category === "custom" && (
                <button
                  className="btn soft sm"
                  onClick={() => model.removePlaylist(selected)}
                >
                  {t("Retirer de Découvrir", "Remove from Discover")}
                </button>
              )}
              {active && (
                <button
                  className="btn soft sm"
                  disabled={busy[active]}
                  onClick={() => void refresh(active)}
                >
                  <Icon name="refresh" size={14} />
                  {busy[active]
                    ? t("Actualisation…", "Refreshing…")
                    : t("Actualiser", "Refresh")}
                </button>
              )}
              {detail.official && (
                <button
                  className="btn soft sm"
                  onClick={() => void openSource(detail.official!)}
                >
                  {t("Site officiel", "Official site")}
                </button>
              )}
              {detail.apple && (
                <button
                  className="btn soft sm"
                  onClick={() => void openSource(detail.apple!)}
                >
                  Apple Podcasts
                </button>
              )}
              {detail.spotify && (
                <button
                  className="btn soft sm"
                  onClick={() => void openSource(detail.spotify!)}
                >
                  Spotify
                </button>
              )}
            </div>
          </div>
          <div className="collection-heading">
            {detail.channel && detail.rss && (
              <Segmented
                id="show-source"
                label={t("Source", "Source")}
                value={audio ? "rss" : "youtube"}
                onChange={(v) => {
                  setAudio(v === "rss");
                  search("");
                  setLimit(30);
                }}
                options={[
                  { value: "youtube", label: "YouTube" },
                  {
                    value: "rss",
                    label: t("Audio du podcast", "Podcast audio"),
                  },
                ]}
              />
            )}
            {!audio && detail.episodes.some((e) => e.views != null) && (
              <Segmented
                id="episode-sort"
                label={t("Trier les épisodes", "Sort episodes")}
                value={popular ? "popular" : "source"}
                onChange={(v) => {
                  setPopular(v === "popular");
                  setLimit(30);
                }}
                options={[
                  {
                    value: "source",
                    label: t("Ordre original", "Source order"),
                  },
                  { value: "popular", label: t("Les plus vus", "Most viewed") },
                ]}
              />
            )}
            {detail.episodes.length > 0 && (
              <input
                className="input episode-query"
                type="search"
                aria-label={t("Rechercher un épisode", "Search episodes")}
                placeholder={t("Rechercher un épisode", "Search episodes")}
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  setLimit(30);
                }}
              />
            )}
          </div>
          {failed[active] && (
            <p role="status">
              {t("Actualisation impossible.", "Couldn’t refresh episodes.")}
            </p>
          )}
          {rows(
            t("Épisodes", "Episodes"),
            filtered.slice(0, limit).map((e) => ({ show: detail, e })),
          )}
          {query && !filtered.length && (
            <p>
              {t(
                "Aucun résultat dans les épisodes chargés.",
                "No match in loaded episodes.",
              )}
            </p>
          )}
          {filtered.length > limit ? (
            <button className="btn soft" onClick={() => setLimit(limit + 30)}>
              {t("Voir plus", "Show more")}
            </button>
          ) : (
            (detail.channel || detail.id.startsWith("PL")) &&
            !audio &&
            detail.episodes.length < 200 && (
              <button
                disabled={busy[active]}
                className="btn soft"
                onClick={() => {
                  void refresh(active, true);
                  setLimit(200);
                }}
              >
                {t("Charger les archives YouTube", "Load YouTube archive")}
              </button>
            )
          )}
        </>
      ) : (
        <>
          {shelf(t("Favoris", "Favorites"), saved, true, expanded)}
          {shelf(
            t("Mes sources", "My sources"),
            shows.filter((s) => s.category === "custom" && !follows[s.id]),
          )}
          <div className="collection-heading">
            <h2>{t("Parcourir", "Browse")}</h2>
            <button
              disabled={pending}
              className="btn soft sm"
              aria-expanded={adding}
              onClick={() => {
                setAdding(!adding);
                setError(false);
              }}
            >
              {adding
                ? t("Annuler", "Cancel")
                : t("Ajouter une playlist YouTube", "Add YouTube playlist")}
            </button>
          </div>
          {adding && (
            <form
              className="playlist-link"
              onSubmit={async (e) => {
                e.preventDefault();
                if (pending) return;
                setPending(true);
                setError(false);
                try {
                  if (!(await model.addPlaylist(input))) {
                    setError(true);
                    return;
                  }
                  setInput("");
                  setAdding(false);
                  setPopular(false);
                  search("");
                  setLimit(30);
                } catch {
                  setError(true);
                } finally {
                  setPending(false);
                }
              }}
            >
              <input
                className="input"
                required
                disabled={pending}
                dir="ltr"
                type="url"
                aria-label={t(
                  "Lien de playlist YouTube",
                  "YouTube playlist URL",
                )}
                placeholder={t(
                  "Lien public ou non répertorié",
                  "Public or unlisted playlist URL",
                )}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <button className="btn primary sm" disabled={pending}>
                {pending ? t("Chargement…", "Loading…") : t("Ajouter", "Add")}
              </button>
              {error && (
                <p role="alert">
                  {t(
                    "Vérifiez le lien et la présence de vidéos accessibles de trois minutes ou plus.",
                    "Check the playlist link and make sure it has accessible videos at least three minutes long.",
                  )}
                </p>
              )}
            </form>
          )}
          {categories.map(([category, label]) => (
            <div key={category}>
              {shelf(
                label,
                shows.filter((s) => s.category === category),
                false,
                true,
              )}
            </div>
          ))}
          {rows(t("Derniers épisodes", "Latest episodes"), latest)}
          {rows(t("Pour vous", "Recommended for you"), recommended)}
        </>
      )}
    </div>
  );
}
