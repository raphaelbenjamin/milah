import type { SearchFilters, When } from "../../lib/search";
import type { DiscoverItem } from "../../lib/types";

export function searchKey(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/gu, "").normalize("NFC").trim();
}

// Fresh lessons first. Break ties by audience, format, artwork and publication date.
export function featuredItem(items: DiscoverItem[], now = Date.now() / 1000) {
  let best: DiscoverItem | null = null;
  let bestScore = -1;
  for (const item of items) {
    if (item.lesson_id) continue;
    const score = (now - item.published < 14 * 86400 ? 5 : 0) +
      (item.shelf === "learn" ? 2 : 0) + Number(item.kind === "video") + Number(!!item.image);
    if (score > bestScore || (score === bestScore && item.published > (best?.published ?? 0))) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

/** Les trouvailles de Découvrir selon les filtres : période, durée, bibliothèque, puis l'ordre des dates. */
export function filterFinds(items: DiscoverItem[], f: SearchFilters): DiscoverItem[] {
  const now = Date.now() / 1000;
  const span: Record<Exclude<When, "">, number> = { day: 86400, week: 7 * 86400, month: 31 * 86400, year: 366 * 86400, older: 366 * 86400 };
  const out = items.filter((it) => {
    if (f.hideKnown && it.lesson_id) return false;
    if (f.when) {
      if (!it.published) return false;
      const age = now - it.published;
      if (f.when === "older" ? age < span.older : age > span[f.when]) return false;
    }
    if (f.length && it.duration > 0) {
      if (f.length === "short" && it.duration >= 240) return false;
      if (f.length === "medium" && (it.duration < 240 || it.duration > 1200)) return false;
      if (f.length === "long" && it.duration <= 1200) return false;
    }
    // un article n'a pas de durée : il ne répond pas à un filtre de durée
    if (f.length && it.duration <= 0) return false;
    return true;
  });
  if (f.sort === "recent") out.sort((a, b) => b.published - a.published);
  if (f.sort === "old") out.sort((a, b) => (a.published || Infinity) - (b.published || Infinity));
  return out;
}
