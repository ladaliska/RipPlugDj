import { describe, expect, it } from "vitest";
import { SeekLead } from "./seekLead";

/** Simulates a device that, after being sent to `target`, really plays from `target + bias - lag`. */
function simulate(lead: SeekLead, lag: number, bias: number, seeks: number): number {
  let drift = 0;
  for (let i = 0; i < seeks; i++) {
    drift = lead.value - lag + bias; // where it landed relative to the room
    lead.observe(drift);
  }
  return drift;
}

describe("SeekLead", () => {
  it("converges on a slow connection that lands behind", () => {
    const lead = new SeekLead(0.5);
    const last = simulate(lead, 2.0, 0, 6);
    expect(Math.abs(last)).toBeLessThan(0.05);
    expect(lead.value).toBeCloseTo(2, 1);
  });

  it("backs off on a fast connection that lands ahead (the late-joiner bug)", () => {
    const lead = new SeekLead(0.5);
    const last = simulate(lead, 0.1, 0.2, 6); // fast load, plus a keyframe snap forward
    expect(Math.abs(last)).toBeLessThan(0.05);
    expect(lead.value).toBeLessThan(0.5);
  });

  it("ignores absurd errors (ads, stalls) and stays within bounds", () => {
    const lead = new SeekLead(0.5, -1, 4);
    expect(lead.observe(15)).toBe(false);
    expect(lead.observe(Number.NaN)).toBe(false);
    expect(lead.value).toBe(0.5);

    lead.observe(2.9);
    lead.observe(2.9);
    expect(lead.value).toBe(-1);
  });
});
