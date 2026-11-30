import { Fragment, useMemo, useState } from "react";
import { displayText } from "../../lib/tokenize";
import type { LangCode, PassageChunk, Token } from "../../lib/types";
import { chunkSections } from "./chunkSections";
import { knownRuns, type ReaderPart } from "./knownRuns";

export function ChunkReading({ chunks, tokens, first, last, offset, lang, showNotes, revealNotes, blur, cursor, activeParagraph, part }: {
  chunks: PassageChunk[];
  tokens: Token[];
  first: number;
  last: number;
  offset: number;
  lang: LangCode;
  showNotes: boolean;
  revealNotes: boolean;
  blur: boolean;
  cursor: number;
  activeParagraph?: [number, number];
  part(index: number, text: string): ReaderPart;
}) {
  const sections = useMemo(() => chunkSections(chunks, tokens, first, last, offset), [chunks, tokens, first, last, offset]);
  const [hovered, setHovered] = useState<number>();
  const [tapped, setTapped] = useState<number>();

  return sections.map((section) => {
    const phrases = section.map(({ chunk, before, source, after, firstWord, lastWord }) => {
      const parts = source.map(({ index, text }) => part(index, text));
      const spoken = firstWord !== undefined && lastWord !== undefined && cursor >= firstWord && cursor <= lastWord;
      return { chunk, before, source, after, parts, spoken };
    });
    const highlighted = activeParagraph && section.some(({ firstWord, lastWord }) =>
      firstWord !== undefined && lastWord !== undefined && firstWord < activeParagraph[1] && lastWord >= activeParagraph[0]);
    return (
      <section className="reader-chunk-section" key={section[0].chunk.start}>
        <p className={`reader-chunk-line${highlighted ? " playback-paragraph" : ""}`}>
          {phrases.map(({ chunk, before, source, after, parts, spoken }) => (
            <Fragment key={chunk.start}>
              {knownRuns(before.map(({ index, text }) => part(index, text)), blur)}
              {source.length > 0 && (
                <span className={`reader-chunk${spoken ? " chunk-spoken" : ""}`}
                  onPointerEnter={revealNotes ? (event) => { if (event.pointerType !== "touch") setHovered(chunk.start); } : undefined}
                  onPointerLeave={revealNotes ? () => setHovered(undefined) : undefined}>
                  {knownRuns(parts, blur)}
                </span>
              )}
              {knownRuns(after.map(({ index, text }) => part(index, text)), blur)}
            </Fragment>
          ))}
        </p>
        {showNotes && (
          <ul className={`reader-chunk-notes${revealNotes ? " chunk-notes-reveal" : ""}`}>
            {phrases.filter(({ source }) => source.length > 0).map(({ chunk, parts, source, spoken }) => {
              const reading = lang === "zh" ? chunk.parts?.map(({ reading }) => reading).filter(Boolean).join(" ") : undefined;
              const marked = revealNotes && (hovered === chunk.start || tapped === chunk.start);
              return (
                <li key={chunk.start} className={`${marked ? "chunk-note-revealed" : ""}${spoken ? " chunk-note-spoken" : ""}`}
                  tabIndex={revealNotes ? 0 : undefined}
                  onPointerUp={revealNotes ? (event) => {
                    if (event.pointerType === "touch") setTapped(tapped === chunk.start ? undefined : chunk.start);
                  } : undefined}>
                  <strong lang={lang}>{knownRuns(parts.map((piece, i) => ({
                    ...piece, node: displayText(source[i].text, lang),
                  })), blur)}</strong>
                  <span className="reader-chunk-note-answer">
                    {reading && <> — <bdi lang="zh-Latn">{reading}</bdi></>}
                    {" — "}<bdi lang="en">{chunk.translation}</bdi>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  });
}
