import type { ComponentPropsWithoutRef } from "react";
import type { Token } from "../../lib/types";
import { selectionContext } from "./pagePreload";
import type { Selection } from "./WordPanel";

export function studySelection(text: string, tokens: Token[], a: number, b: number): Selection | null {
  if (!tokens[a]?.w || !tokens[b]?.w || a > b) return null;
  const { sentenceStart, sentenceEnd, sentence } = selectionContext(text, tokens, a, b);
  const start = tokens[a].s;
  const end = tokens[b].e;
  const words = tokens.slice(a, b + 1).filter((token) => token.w);
  const clean = (value: string) => value.replace(/\s+/g, " ");
  return {
    surface: clean(text.slice(start, end)),
    key: words.map((word) => word.k).join(" "),
    sentence,
    before: clean(text.slice(sentenceStart, start)).trimStart(),
    after: clean(text.slice(end, sentenceEnd)).trimEnd(),
    isPhrase: words.length > 1,
    words: words.length,
    tokenIndex: a,
  };
}

export function StudyWord({ translation, pinAt, className = "", children, ...props }:
  ComponentPropsWithoutRef<"span"> & { translation?: string; pinAt?: number }) {
  const pinned = pinAt !== undefined;
  return (
    <span {...props} className={className + (translation ? " has-inline-translation" : "")}>
      {children}
      {translation && <span className={`reader-inline-translation${pinned ? "" : " transient"}`}
        data-inline-position={pinAt} dir="auto" title={pinned ? translation : undefined}>{translation}</span>}
    </span>
  );
}
