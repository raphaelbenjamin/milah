import { applyReview, prepare, type Review } from "./pinyin";
import type { Token } from "./types";

let passage: ReturnType<typeof prepare>;
self.onmessage = ({ data }: MessageEvent<{ tokens?: Token[]; rows?: Review }>) => {
  if (data.tokens) {
    passage = prepare(data.tokens);
    self.postMessage(passage);
  } else if (data.rows) {
    applyReview(passage.readings, data.rows);
    self.postMessage({ readings: passage.readings });
  }
};
