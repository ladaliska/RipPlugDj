/**
 * Learns how long this browser takes to start playing after a seek or load,
 * so the player can seek that far *ahead* of the room. While it buffers, the
 * room catches up to the spot it landed on, and both start together.
 */
export class SeekLead {
  /** Seconds to seek ahead. Starts with a guess and adapts per device/connection. */
  value: number;
  private pendingSince: number | null = null;

  constructor(
    initial = 0.5,
    private readonly min = 0.05,
    private readonly max = 4,
    /** Samples longer than this are probably ads or stalls, not normal buffering. */
    private readonly ignoreAbove = 6,
  ) {
    this.value = initial;
  }

  /** Call right before seekTo / loadVideoById. `now` is in ms. */
  seekStarted(now: number): void {
    this.pendingSince = now;
  }

  /** Call when the player reports PLAYING. Returns the measured delay in seconds, if any. */
  playing(now: number): number | null {
    if (this.pendingSince === null) return null;
    const took = (now - this.pendingSince) / 1000;
    this.pendingSince = null;
    if (took > this.ignoreAbove) return null;
    // Smooth it: one slow or fast seek shouldn't swing the next one wildly.
    this.value = Math.min(this.max, Math.max(this.min, this.value * 0.5 + took * 0.5));
    return took;
  }
}
