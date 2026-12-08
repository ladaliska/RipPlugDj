import { describe, expect, it } from "vitest";
import { SeekLead } from "./seekLead";

describe("SeekLead", () => {
  it("learns towards the measured buffering delay", () => {
    const lead = new SeekLead(0.5);
    for (let i = 0; i < 6; i++) {
      lead.seekStarted(i * 10_000);
      lead.playing(i * 10_000 + 2000); // this connection always needs 2 s
    }
    expect(lead.value).toBeCloseTo(2, 1);
  });

  it("ignores PLAYING events that didn't follow a seek", () => {
    const lead = new SeekLead(0.5);
    expect(lead.playing(1000)).toBeNull();
    expect(lead.value).toBe(0.5);
  });

  it("ignores very long waits (ads, stalls) and clamps the result", () => {
    const lead = new SeekLead(0.5, 0.05, 4, 6);
    lead.seekStarted(0);
    expect(lead.playing(15_000)).toBeNull();
    expect(lead.value).toBe(0.5);

    const fast = new SeekLead(0.1);
    fast.seekStarted(0);
    fast.playing(0);
    fast.seekStarted(0);
    fast.playing(0);
    expect(fast.value).toBe(0.05);
  });
});
