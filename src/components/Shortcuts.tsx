import { motion, useReducedMotion } from "motion/react";
import { Fragment } from "react";
import { t } from "../lib/i18n";
import { closeShortcuts, useMenu } from "../lib/menu";
import { isWindows, modKey as M } from "../lib/platform";
import { useApp } from "../lib/store";
import { Sheet } from "./ui";

/** Une ligne : les touches (plusieurs combinaisons possibles) et ce qu'elles font. */
type Row = { keys: string[][]; label: string };

function groups(arrowSeek: boolean): { title: string; rows: Row[] }[] {
  // les touches telles qu'elles sont écrites sur le clavier : celui du Mac ou celui d'un PC
  const shift = isWindows ? t("Maj", "Shift") : "⇧";
  const enter = isWindows ? t("Entrée", "Enter") : "↩";
  const pages = isWindows ? [[t("Pg préc.", "Page Up")], [t("Pg suiv.", "Page Down")]] : [["fn", "↑"], ["fn", "↓"]];
  return [
    {
      title: t("Dans une leçon", "In a lesson"),
      rows: [
        { keys: [["←", "→"]], label: arrowSeek
          ? t("Reculer ou avancer de 3 secondes avec audio ; sinon, changer de mot", "Back or forward 3 seconds with audio, otherwise move between words")
          : t("Mot précédent, mot suivant", "Previous word, next word") },
        { keys: [["A"], ["D"]], label: t("Mot nouveau ou en apprentissage précédent ou suivant", "Previous or next New or Learning word") },
        { keys: [["S"]], label: t("Consulter le mot et l’ajouter à l’apprentissage", "Look up the word and mark it as Learning") },
        { keys: [["W"]], label: t("Marquer le mot comme connu", "Mark the word as Known") },
        { keys: [[shift, "←"], [shift, "→"]], label: t("Étendre la sélection", "Extend the selection") },
        { keys: [["1", "2", "3"]], label: t("Mot en apprentissage, niveau 1 à 3", "Word being learned, level 1 to 3") },
        { keys: [["K"], ["4"]], label: t("Mot connu", "Known word") },
        { keys: [["H"]], label: t("Basculer le flou", "Toggle blur") },
        { keys: [["X"]], label: t("Ignorer le mot", "Ignore the word") },
        { keys: [["0"]], label: t("Remettre le mot à nouveau", "Make the word new again") },
        { keys: [[t("Espace", "Space")]], label: t("Lire ou mettre en pause", "Play or pause") },
        { keys: [[enter]], label: t("Terminer la page", "Finish the page") },
        { keys: pages, label: t("Page précédente ou suivante", "Previous or next page") },
        { keys: [["C"]], label: t("Discuter de la leçon", "Chat about the lesson") },
        { keys: [["V"]], label: t("Fermer la vidéo, ou la faire revenir", "Close the video, or bring it back") },
        { keys: [[t("Échap", "Esc")]], label: t("Effacer la sélection, quitter le plein écran", "Clear the selection, leave full screen") },
      ],
    },
    {
      title: t("Partout", "Anywhere"),
      rows: [
        { keys: [[M, "N"]], label: t("Nouvelle leçon", "New lesson") },
        { keys: [[M, "O"]], label: t("Ouvrir un fichier", "Open a file") },
        { keys: [[M, "L"]], label: t("Importer un lien", "Import a link") },
        { keys: [isWindows ? [M, shift, "N"] : [shift, M, "N"]], label: t("Nouvelle conversation", "New conversation") },
        { keys: [[M, "F"]], label: t("Rechercher", "Search") },
        { keys: [[M, "R"]], label: t("Reprendre la lecture", "Resume reading") },
        { keys: [[M, "1…6"]], label: t("Bibliothèque, Découvrir… jusqu'à Progrès", "Library, Discover… up to Progress") },
        { keys: [[M, "S"]], label: t("Sauvegarder la progression", "Back up progress") },
        { keys: [[M, ","]], label: t("Réglages", "Settings") },
        ...(isWindows ? [{ keys: [[M, "/"]], label: t("Raccourcis clavier", "Keyboard shortcuts") }] : []),
      ],
    },
    {
      title: t("Affichage", "Display"),
      rows: [
        { keys: [[M, "="], [M, "-"]], label: t("Agrandir ou réduire le texte", "Bigger or smaller text") },
        { keys: [[M, "0"]], label: t("Taille d'origine", "Default size") },
        { keys: [isWindows ? [M, "B"] : ["⌃", "⌘", "S"]], label: t("Panneau d'inspection, dans une leçon", "Inspector panel, in a lesson") },
        { keys: [isWindows ? [M, "I"] : ["⌃", "⌘", "I"]], label: t("Panneau du mot à droite ou flottant", "Word panel docked or floating") },
        { keys: [isWindows ? ["F11"] : ["⌃", "⌘", "F"]], label: t("Plein écran", "Full screen") },
      ],
    },
    {
      title: t("Sélection de leçons, dans la bibliothèque et les playlists", "Selecting lessons, in the library and playlists"),
      rows: [
        { keys: [[shift, t("clic", "click")]], label: t("Sélectionner toutes les leçons jusqu'à celle-ci", "Select every lesson up to this one") },
        { keys: [[M, "A"]], label: t("Tout sélectionner", "Select all") },
        {
          keys: [[isWindows ? t("Suppr", "Delete") : "⌫"]],
          label: t("Supprimer les leçons sélectionnées (dans une playlist : les en retirer)", "Delete the selected lessons (in a playlist: remove them from it)"),
        },
        { keys: [[t("Échap", "Esc")]], label: t("Terminer la sélection", "Done selecting") },
      ],
    },
    {
      title: t("Aperçu de Découvrir", "Discover preview"),
      rows: [
        { keys: [[t("Espace", "Space")]], label: t("Lire ou mettre en pause", "Play or pause") },
        { keys: [["←"], ["→"]], label: t("Reculer ou avancer de 5 secondes", "Back or forward 5 seconds") },
        { keys: [[t("Échap", "Esc")]], label: t("Fermer l'aperçu", "Close the preview") },
      ],
    },
  ];
}

/** Raccourcis clavier (menu Aide, ⌘/ ; sous Windows, Ctrl+/) : ceux du lecteur n'étaient écrits nulle part. */
export function Shortcuts() {
  const open = useMenu((s) => s.shortcuts);
  const arrowSeek = useApp((s) => s.settings.arrow_seek === "1");
  const reduceMotion = useReducedMotion();
  return (
    <Sheet open={open} onClose={closeShortcuts} title={t("Raccourcis clavier", "Keyboard shortcuts")} width={780}>
      <div className="keys-grid">
        {groups(arrowSeek).map((g, gi) => (
          <motion.section
            key={g.title}
            className="keys-group"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduceMotion ? { duration: 0 } : { delay: gi * 0.02, duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="eyebrow">{g.title}</span>
            <ul>
              {g.rows.map((r) => (
                <li key={r.label}>
                  <span className="keys-label">{r.label}</span>
                  <span className="keys">
                    {r.keys.map((combo, i) => (
                      <Fragment key={i}>
                        {i > 0 && <span className="keys-or">{t("ou", "or")}</span>}
                        {combo.map((k) => (
                          <kbd key={k} className="kbd">
                            {k}
                          </kbd>
                        ))}
                      </Fragment>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </motion.section>
        ))}
      </div>
    </Sheet>
  );
}
