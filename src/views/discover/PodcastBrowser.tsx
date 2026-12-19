import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { ago } from "../../lib/discover";
import { t } from "../../lib/i18n";
import { useImports } from "../../lib/imports";
import { useLessonOf } from "../../lib/known";
import { formatDuration, useApp } from "../../lib/store";
import { youtubeId } from "../../lib/covers";
import type { LangCode } from "../../lib/types";
import { coverage, rank } from "./recommend";
import {
  follow,
  thumb,
  episodeJob,
  urlOf,
  useShows,
  type Show,
  type Episode,
} from "./shows";
import "./shows.css";

function Artwork({ show }: { show: Show }) {
  const [fallback, setFallback] = useState(0);
  const image =
    (!fallback && show.art) ||
    (fallback < 2 && show.episodes[0] && thumb(show.episodes[0].id));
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
        youtubeId(j.spec.media.url) === e.id,
    ),
  );
  const [checking, check] = useState(false);
  const [error, setError] = useState("");
  const a = model.analyses[e.id];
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
        <img loading="lazy" alt="" src={thumb(e.id)} />
        <span>
          <strong dir="auto">{e.title}</strong>
          <small>
            <bdi>{show.name}</bdi> · {formatDuration(e.duration)}{" "}
            {e.at > 0 && <> · {ago(e.at)}</>}
          </small>
        </span>
      </button>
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
  } = model;
  const lessonOf = useLessonOf(lang);
  const lesson = (e: Episode) => lessonOf({ url: urlOf(e.id) });
  const detail = shows.find((s) => s.id === selected);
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
    select(s.id);
  }
  function shelf(label: string, list: Show[]) {
    return (
      list.length > 0 && (
        <section>
          <h2>{label}</h2>
          <div className="show-shelf">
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
              <p dir="auto">
                {detail.description?.split("http")[0].trim() ||
                  detail.episodes[0]?.title}
              </p>
              <button
                className="btn primary sm"
                onClick={() => follow(lang, detail, !follows[selected])}
              >
                {follows[selected]
                  ? t("Ne plus suivre", "Unfollow")
                  : t("Suivre", "Follow")}
              </button>
              <button
                className="btn soft sm"
                disabled={busy[selected]}
                onClick={() => void refresh(selected)}
              >
                <Icon name="refresh" size={14} />
                {busy[selected]
                  ? t("Actualisation…", "Refreshing…")
                  : t("Actualiser", "Refresh")}
              </button>
            </div>
          </div>
          {failed[selected] && (
            <p role="status">
              {t("Actualisation impossible.", "Couldn’t refresh episodes.")}
            </p>
          )}
          {rows(
            t("Épisodes", "Episodes"),
            detail.episodes.map((e) => ({ show: detail, e })),
          )}
        </>
      ) : (
        <>
          {shelf(t("Abonnements", "Following"), saved)}
          {rows(t("Derniers épisodes", "Latest episodes"), latest)}
          {rows(t("Pour vous", "Recommended for you"), recommended)}
          {shelf(
            t("Contenu pour apprendre", "Comprehensible input"),
            shows.filter((s) => s.learner && !follows[s.id]),
          )}
          {shelf(
            t("Contenu natif", "Native content"),
            shows.filter((s) => s.learner === false && !follows[s.id]),
          )}
          {!saved.length && (
            <p>
              {t(
                "Suivez une émission ou importez un épisode pour retrouver ses nouveautés ici.",
                "Follow a show or import an episode to see its latest releases here.",
              )}
            </p>
          )}
          {model.unavailable.length > 0 && (
            <details>
              <summary>
                {t("Indisponibles sur YouTube", "Unavailable in this catalog")}
              </summary>
              {model.unavailable.map((s) => s.name).join(" · ")}
            </details>
          )}
        </>
      )}
    </div>
  );
}
