import { useEffect, useMemo } from "react";
import { actionLabel, compareVersions, releaseDate, RELEASES, runAction, tx, unseenReleases, versionOf, type Release } from "../lib/changelog";
import { t } from "../lib/i18n";
import { useApp } from "../lib/store";
import { Icon } from "./Icon";
import { Sheet } from "./ui";

/* Nouveautés : après une mise à jour, ce qui a changé depuis la dernière version vue ;
   depuis Réglages › À propos, tout l'historique. */

/** Ouvre les nouveautés d'elles-mêmes après une mise à jour (jamais pendant l'accueil ou la visite). */
export function useNewsOnUpdate() {
  const ready = useApp((s) => s.ready);
  const onboarded = useApp((s) => s.settings.onboarded);
  const replay = useApp((s) => s.replay);
  const tour = useApp((s) => s.tour);
  const version = useApp((s) => s.info?.version ?? "");
  const seen = useApp((s) => s.settings.seen_version ?? "");
  useEffect(() => {
    if (!ready || !onboarded || replay || tour !== null || !version) return;
    const current = version.match(/\d+\.\d+\.\d+/)?.[0];
    if (!current || (seen && compareVersions(seen, current) >= 0)) return;
    if (!unseenReleases(version, seen).length) {
      // rien à raconter (version de correction) : on retient simplement la version
      void useApp.getState().setSetting("seen_version", current);
      return;
    }
    // un instant après l'ouverture, quand la bibliothèque est posée
    const timer = window.setTimeout(() => useApp.getState().openNews("update"), 1400);
    return () => window.clearTimeout(timer);
  }, [ready, onboarded, replay, tour, version, seen]);
}

export function News() {
  const which = useApp((s) => s.news);
  const close = useApp((s) => s.closeNews);
  const version = useApp((s) => s.info?.version ?? "");
  const seen = useApp((s) => s.settings.seen_version ?? "");

  // la liste est figée à l'ouverture : fermer (et retenir la version) ne la vide pas pendant la sortie
  const list = useMemo<Release[]>(() => {
    if (!which) return [];
    const unseen = which === "update" ? unseenReleases(version, seen) : [];
    return unseen.length ? unseen : RELEASES.filter((r) => r.items.length && compareVersions(versionOf(r, version), version) <= 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which]);

  useEffect(() => {
    if (!which) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) return;
      if (e.key === "Enter" && !(e.target as HTMLElement).closest?.("button")) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [which, close]);

  const act = (action: string) => {
    close();
    runAction(action);
  };

  return (
    <Sheet open={!!which && !!list.length} onClose={close} title={t("Nouveautés de Milah", "What’s new in Milah")} width={660}
      footer={<button className="btn primary" onClick={close}>{t("Terminé", "Done")}</button>}>
      {list.map((release, index) => (
        <section key={release.version} className="news-release">
          <header>
            <h3>Milah {versionOf(release, version)}</h3>
            {releaseDate(release) && <span className="muted">{releaseDate(release)}</span>}
          </header>
          <p>{tx(release.title)}</p>
          <ul className="news-items">
            {release.items.map((item) => (
              <li key={tx(item.title)}>
                <Icon name={item.icon} size={16} />
                <div>
                  <strong>{tx(item.title)}</strong>
                  <p>{tx(item.body)}</p>
                  {index === 0 && item.action && (
                    <button className="btn sm ghost" onClick={() => act(item.action!)}>
                      {actionLabel(item.action)} <Icon name="forward" size={13} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}
