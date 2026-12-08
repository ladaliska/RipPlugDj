/**
 * How far *ahead* of the room this player should seek.
 *
 * After a seek the player buffers, snaps to a keyframe and starts decoding,
 * so it never lands exactly where it was sent. We don't model any of that:
 * after each seek we look at where playback actually ended up relative to
 * the room and nudge the lead by that error. A few seeks in, it fits this
 * device and connection.
 */
export class SeekLead {
  value: number;

  constructor(
    initial = 0.5,
    /** Can go negative: a device that snaps forward on seek needs to aim a little early. */
    private readonly min = -1,
    private readonly max = 4,
    /** Errors bigger than this mean something else happened (ad, stall); don't learn from them. */
    private readonly ignoreAbove = 3,
    /** How much of each error to correct at once; < 1 keeps one odd seek from swinging it. */
    private readonly gain = 0.7,
  ) {
    this.value = initial;
  }

  /**
   * `drift` = player position − room position, measured shortly after a seek
   * settled. Positive means we landed ahead, so lead less next time.
   */
  observe(drift: number): boolean {
    if (!Number.isFinite(drift) || Math.abs(drift) > this.ignoreAbove) return false;
    this.value = Math.min(this.max, Math.max(this.min, this.value - drift * this.gain));
    return true;
  }
}
