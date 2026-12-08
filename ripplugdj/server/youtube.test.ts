import { describe, expect, it } from "vitest";
import { parseIsoDuration, parseVideoId } from "./youtube.js";

describe("parseVideoId", () => {
  const id = "dQw4w9WgXcQ";
  it.each([
    id,
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=42s&list=PL123`,
    `www.youtube.com/watch?v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/live/${id}`,
    `  ${id}  `,
  ])("accepts %s", (input) => {
    expect(parseVideoId(input)).toBe(id);
  });

  it.each([
    "",
    "hello",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/channel/UC123",
    "javascript:alert(1)",
  ])("rejects %s", (input) => {
    expect(parseVideoId(input)).toBeNull();
  });
});

describe("parseIsoDuration", () => {
  it.each([
    ["PT3M33S", 213],
    ["PT1H", 3600],
    ["PT1H2M3S", 3723],
    ["PT45S", 45],
    ["P1DT1S", 86401],
    ["P0D", 0],
    ["garbage", 0],
  ])("%s → %i", (iso, seconds) => {
    expect(parseIsoDuration(iso)).toBe(seconds);
  });
});
