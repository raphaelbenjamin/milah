import { prepare, prepareRange } from "./pinyin";
import type { Token } from "./types";

type WorkerRequest =
  | { kind: "range"; id: number; tokens: Token[]; start: number; end: number }
  | { kind: "full"; id: number; tokens: Token[] };

// Keep the last token array in the worker so subsequent chunk requests don't re-clone 45,000 tokens!
let cachedLessonId = -1;
let cachedTokens: Token[] | null = null;

self.onmessage = ({ data }: MessageEvent<
  | { kind: "load"; lessonKey: number; tokens: Token[] }
  | { kind: "range"; id: number; lessonKey: number; start: number; end: number }
  | { kind: "full"; id: number; lessonKey: number }
  | WorkerRequest
>) => {
  if (data.kind === "load") {
    cachedLessonId = data.lessonKey;
    cachedTokens = data.tokens;
    return;
  }
  if (data.kind === "range") {
    const tokens = "tokens" in data ? data.tokens : (cachedLessonId === data.lessonKey ? cachedTokens : null);
    if (!tokens) {
      self.postMessage({ id: data.id, start: data.start, end: data.end, readings: [] });
      return;
    }
    const readings = prepareRange(tokens, data.start, data.end);
    self.postMessage({ id: data.id, start: data.start, end: data.end, readings });
    return;
  }
  const tokens = "tokens" in data ? data.tokens : (cachedLessonId === data.lessonKey ? cachedTokens : null);
  if (!tokens) {
    self.postMessage({ id: data.id, readings: [], batches: [] });
    return;
  }
  const result = prepare(tokens);
  self.postMessage({ id: data.id, ...result });
};
