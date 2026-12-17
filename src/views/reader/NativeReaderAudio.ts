import { Channel, invoke } from "@tauri-apps/api/core";

const Open = 0, Play = 1, Pause = 2, Seek = 3, Rate = 4, Close = 5, Position = 6;

// Tauri async commands may finish out of order. Serialize them across lesson
// changes, including cleanup of an engine still opening in the background.
let pending = Promise.resolve();
export class NativeReaderAudio {
  private session = crypto.randomUUID();
  private revision = 0;
  private polling = false;
  private closed = false;
  private seconds = 0;
  private rendered = 0;
  private clockAt = 0;
  private speed = 1;
  duration = 0;
  paused = true;
  ended = false;
  readonly error = null;
  readonly readyState = 4;

  private readonly id: number;
  private readonly onPause: () => void;
  private readonly onEnd: () => void;
  private readonly onFailure: () => void;

  constructor(id: number, onPause: () => void, onEnd: () => void, onFailure: () => void) {
    this.id = id;
    this.onPause = onPause;
    this.onEnd = onEnd;
    this.onFailure = onFailure;
  }

  private send(action: number, value = 0, remote?: Channel<number>, title?: string) {
    const request = pending.then(() => invoke<number>("reader_audio", {
      id: this.id, session: this.session, action, value, remote, title,
    }));
    pending = request.then(() => {}, () => {});
    return request;
  }

  async open(title?: string, toggle?: () => void) {
    // macOS may send an explicit play/pause instead of a toggle, or repeat it.
    const remote = toggle ? new Channel<number>((action) => {
      if (this.closed) return;
      if (action === 0 || (action === Play && this.paused) || (action === Pause && !this.paused)) toggle();
    }) : undefined;
    this.duration = await this.send(Open, 0, remote, title);
  }

  private async command(action: number, value = 0) {
    const revision = this.revision;
    try {
      const seconds = await this.send(action, value);
      if (this.closed || revision !== this.revision) return;
      if (action === Position && !this.paused) {
        const advanced = seconds > this.seconds + 1e-4;
        this.seconds = seconds;
        if (advanced) this.clockAt = performance.now();
        if (seconds > this.rendered || this.rendered - seconds > 0.15) {
          this.rendered = seconds;
        }
      } else {
        this.seconds = seconds;
        this.rendered = seconds;
        this.clockAt = 0;
      }
      if (!this.paused && seconds >= this.duration) {
        this.paused = this.ended = true;
        this.clockAt = 0;
        this.onEnd();
      } else if (action === Pause) this.onPause();
    } catch {
      if (!this.closed && revision === this.revision) this.onFailure();
    }
  }

  poll() {
    if (this.polling || this.paused || this.closed) return;
    this.polling = true;
    void this.command(Position).finally(() => { this.polling = false; });
  }

  get currentTime() {
    if (this.paused || this.ended || this.clockAt <= 0) return this.seconds;
    const elapsed = Math.min(0.25, Math.max(0, (performance.now() - this.clockAt) / 1000));
    const est = Math.min(this.duration, this.seconds + elapsed * this.speed);
    if (est > this.rendered) this.rendered = est;
    return this.rendered;
  }
  set currentTime(value: number) {
    this.revision++;
    this.ended = false;
    this.seconds = Math.min(this.duration, Math.max(0, value));
    this.rendered = this.seconds;
    this.clockAt = 0;
    void this.command(Seek, this.seconds);
  }

  get playbackRate() { return this.speed; }
  set playbackRate(value: number) {
    if (this.speed === value) return;
    if (!this.paused && this.clockAt > 0) {
      this.seconds = this.currentTime;
      this.clockAt = performance.now();
    }
    this.speed = value;
    void this.command(Rate, value);
  }

  play() {
    this.revision++;
    if (this.ended) {
      this.seconds = 0;
      this.rendered = 0;
    }
    this.clockAt = 0;
    this.paused = this.ended = false;
    return this.command(Play);
  }

  pause() {
    if (this.paused) return;
    this.seconds = this.currentTime;
    this.rendered = this.seconds;
    this.clockAt = 0;
    this.revision++;
    this.paused = true;
    void this.command(Pause);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    void this.send(Close).catch(() => {});
  }
}
