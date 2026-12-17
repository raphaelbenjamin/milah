import { invoke } from "@tauri-apps/api/core";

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

  private send(action: number, value = 0) {
    const request = pending.then(() => invoke<number>("reader_audio", {
      id: this.id, session: this.session, action, value,
    }));
    pending = request.then(() => {}, () => {});
    return request;
  }

  async open() {
    this.duration = await this.send(Open);
  }

  private async command(action: number, value = 0) {
    const revision = this.revision;
    try {
      const seconds = await this.send(action, value);
      if (this.closed || revision !== this.revision) return;
      this.seconds = seconds;
      if (!this.paused && seconds >= this.duration) {
        this.paused = this.ended = true;
        this.onEnd();
      } else if (action === Pause) this.onPause();
    } catch {
      if (!this.closed) this.onFailure();
    }
  }

  poll() {
    if (this.polling || this.paused || this.closed) return;
    this.polling = true;
    void this.command(Position).finally(() => { this.polling = false; });
  }

  get currentTime() { return this.seconds; }
  set currentTime(value: number) {
    this.revision++;
    this.ended = false;
    this.seconds = Math.min(this.duration, Math.max(0, value));
    void this.command(Seek, this.seconds);
  }

  get playbackRate() { return this.speed; }
  set playbackRate(value: number) {
    if (this.speed === value) return;
    this.speed = value;
    void this.command(Rate, value);
  }

  play() {
    this.revision++;
    if (this.ended) this.seconds = 0;
    this.paused = this.ended = false;
    return this.command(Play);
  }

  pause() {
    if (this.paused) return;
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
