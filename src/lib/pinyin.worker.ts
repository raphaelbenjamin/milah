import { prepare } from "./pinyin";
import type { Token } from "./types";

self.onmessage = ({ data }: MessageEvent<{ id: number; tokens: Token[] }>) => {
  const result = prepare(data.tokens);
  self.postMessage({ id: data.id, ...result });
};
