/** One cache per lesson, text and translation configuration. Cursor changes
 * can reuse a pending batch. Replacing the scope invalidates all its replies. */
export class LanternAhead {
  readonly cache = new Map<string, string>();
  private range = { start: -1, end: -1 };
  private request?: object;

  reset() {
    this.request = undefined;
    this.range = { start: -1, end: -1 };
    this.cache.clear();
  }

  needs(cursor: number, length: number) {
    if (this.request || cursor < 0 || cursor >= length) return false;
    return cursor < this.range.start || cursor >= this.range.end ||
      (this.range.end < length && cursor > this.range.start && cursor + 40 >= this.range.end);
  }

  async load(start: number, end: number, keys: string[],
    fetch: () => Promise<({ translation: string } | null)[]>) {
    if (this.request) return false;
    this.range = { start, end };
    if (!keys.length) return false;
    const job = {};
    this.request = job;
    try {
      const results = await fetch();
      if (this.request !== job) return false;
      keys.forEach((key, index) => {
        const gloss = results[index]?.translation?.trim();
        if (gloss) this.cache.set(key, gloss);
      });
      for (const key of this.cache.keys()) {
        if (this.cache.size <= 480) break;
        this.cache.delete(key);
      }
      return true;
    } catch {
      // Avoid retrying every word on a failed batch.
      return false;
    } finally {
      if (this.request === job) this.request = undefined;
    }
  }
}
