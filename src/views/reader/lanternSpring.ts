export interface LanternBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Critically/overdamped spring matching Milah 1.6's lantern physics
 * (stiffness: 760, damping: 50, mass: 0.5). Preserves velocity across rapid
 * word transitions so the highlight glides smoothly instead of snapping.
 */
export const LANTERN_SPRING = {
  stiffness: 760,
  damping: 50,
  mass: 0.5,
} as const;

const POS_EPS = 0.15;
const VEL_EPS = 0.5;
const MAX_SUBSTEP = 0.008;

export class LanternSpring {
  current: LanternBox = { x: 0, y: 0, width: 0, height: 0 };
  target: LanternBox = { x: 0, y: 0, width: 0, height: 0 };
  private vx = 0;
  private vy = 0;
  private vw = 0;
  private vh = 0;
  active = false;

  snap(box: LanternBox) {
    this.current = { ...box };
    this.target = { ...box };
    this.vx = 0;
    this.vy = 0;
    this.vw = 0;
    this.vh = 0;
    this.active = false;
  }

  moveTo(box: LanternBox) {
    this.target = { ...box };
    const settled =
      Math.abs(this.target.x - this.current.x) <= POS_EPS &&
      Math.abs(this.target.y - this.current.y) <= POS_EPS &&
      Math.abs(this.target.width - this.current.width) <= POS_EPS &&
      Math.abs(this.target.height - this.current.height) <= POS_EPS &&
      Math.abs(this.vx) <= VEL_EPS &&
      Math.abs(this.vy) <= VEL_EPS &&
      Math.abs(this.vw) <= VEL_EPS &&
      Math.abs(this.vh) <= VEL_EPS;
    if (settled) {
      this.snap(box);
      return false;
    }
    this.active = true;
    return true;
  }

  /** Advance the spring by `dtSec` seconds. Returns `true` if another frame is needed. */
  step(dtSec: number): boolean {
    if (!this.active) return false;
    // A suspended window has already spent the transition budget.
    if (!Number.isFinite(dtSec) || dtSec >= 0.15) {
      this.snap(this.target);
      return false;
    }
    const clamped = Math.min(0.05, Math.max(0.001, dtSec));
    const steps = Math.max(1, Math.ceil(clamped / MAX_SUBSTEP));
    const h = clamped / steps;
    const { stiffness: k, damping: c, mass: m } = LANTERN_SPRING;

    for (let i = 0; i < steps; i++) {
      const ax = (k * (this.target.x - this.current.x) - c * this.vx) / m;
      this.vx += ax * h;
      this.current.x += this.vx * h;

      const ay = (k * (this.target.y - this.current.y) - c * this.vy) / m;
      this.vy += ay * h;
      this.current.y += this.vy * h;

      const aw = (k * (this.target.width - this.current.width) - c * this.vw) / m;
      this.vw += aw * h;
      this.current.width += this.vw * h;

      const ah = (k * (this.target.height - this.current.height) - c * this.vh) / m;
      this.vh += ah * h;
      this.current.height += this.vh * h;
    }

    const done =
      Math.abs(this.target.x - this.current.x) <= POS_EPS &&
      Math.abs(this.target.y - this.current.y) <= POS_EPS &&
      Math.abs(this.target.width - this.current.width) <= POS_EPS &&
      Math.abs(this.target.height - this.current.height) <= POS_EPS &&
      Math.abs(this.vx) <= VEL_EPS &&
      Math.abs(this.vy) <= VEL_EPS &&
      Math.abs(this.vw) <= VEL_EPS &&
      Math.abs(this.vh) <= VEL_EPS;

    if (done) {
      this.snap(this.target);
      return false;
    }
    return true;
  }
}
