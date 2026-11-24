/** Simulation model of the sketch's 8 ms close / 15 ms open filter. Not a hardware measurement. */
export class DebounceModel {
  private raw = false; private stable = false; private changedAt = 0; private openAt = 0; private armed = false;
  sample(down: boolean, now: number): boolean | null {
    if (down !== this.raw) { this.raw = down; this.changedAt = now; }
    let edge: boolean | null = null;
    if (this.raw !== this.stable && now - this.changedAt >= (down ? 8 : 15)) {
      this.stable = this.raw; if (!this.stable) this.openAt = now;
      if (this.armed) edge = this.stable;
    }
    if (!this.stable && !this.raw && now - this.openAt >= 100) this.armed = true;
    return edge;
  }
}
