/** A phrase replay stops once. A shadow loop owns the silent practice
 * interval too, including when the file ends before the padded clip does. */
export class ReaderClips {
  private clip: { start?: number; end: number } | null = null;
  private timer: number | undefined;
  get looping() { return this.clip?.start !== undefined; }
  get waiting() { return this.timer !== undefined; }

  clear() {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
    this.clip = null;
  }

  start(end: number, repeatFrom?: number) {
    this.clear();
    this.clip = { start: repeatFrom, end };
  }

  reached(seconds: number, resume: (start: number) => void) {
    const clip = this.clip;
    if (!clip || seconds < clip.end) return false;
    const start = clip.start;
    if (start === undefined) this.clear();
    else if (!this.waiting) {
      this.timer = window.setTimeout(() => {
        if (this.clip !== clip) return;
        this.timer = undefined;
        resume(start);
      }, 750);
    }
    return true;
  }
}

/** Order position writes across rapid seeks, pause and completion. A late
 * native pause may arrive after the Reader has already forgotten a lesson. */
export class ReaderPosition {
  current: number;
  private saved: number;
  private pending = Promise.resolve();
  private forgotten = false;

  constructor(initial: number) {
    this.current = this.saved = initial;
  }

  resume() { this.forgotten = false; }

  remember(seconds: number, force: boolean, write: (value: number) => Promise<unknown>) {
    if (this.forgotten || !Number.isFinite(seconds) || seconds < 0) return;
    this.current = seconds;
    if (Math.abs(seconds - this.saved) < (force ? 0.05 : 1)) return;
    const previous = this.saved;
    this.saved = seconds;
    this.pending = this.pending.then(async () => {
      if (!this.forgotten) await write(Math.round(seconds * 10) / 10);
    }).catch(() => {
      if (!this.forgotten && this.saved === seconds) this.saved = previous;
    });
  }

  forget() {
    this.forgotten = true;
    this.current = this.saved = 0;
    return this.pending;
  }
}
