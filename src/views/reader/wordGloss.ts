/** A short gloss can sit under one word. Longer text belongs in passage lookup. */
export function compactWordGloss(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const gloss = value.trim();
  return Array.from(gloss).length <= 64 && !/[\n\r\u2028\u2029]/.test(gloss) &&
    /[\p{L}\p{N}]/u.test(gloss) && gloss.split(/\s+/).length <= 5;
}
