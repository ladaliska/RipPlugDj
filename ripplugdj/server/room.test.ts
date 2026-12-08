import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomState, Song } from "../shared/protocol.js";
import { MAX_QUEUE_LENGTH, Room, RoomError } from "./room.js";

const song = (id: string, duration = 60): Song => ({
  id: id.padEnd(11, "x"),
  title: `Song ${id}`,
  duration,
  thumbnail: "",
});

describe("Room", () => {
  let states: RoomState[];
  let room: Room;

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    states = [];
    room = new Room((s) => states.push(s));
  });
  afterEach(() => {
    room.dispose();
    vi.useRealTimers();
  });

  it("plays the first song added right away (regression: it used to be skipped)", () => {
    room.add(song("a"), "tester");
    expect(room.state().nowPlaying?.song.id).toBe(song("a").id);
    expect(room.state().nowPlaying?.startedAt).toBe(1_000_000);
    expect(room.state().queue).toEqual([]);
  });

  it("queues further songs and advances when a song ends", () => {
    room.add(song("a", 10), "tester");
    room.add(song("b", 20), "tester");
    expect(room.state().queue.map((s) => s.id)).toEqual([song("b").id]);

    vi.advanceTimersByTime(10_000);
    expect(room.state().nowPlaying?.song.id).toBe(song("b").id);
    expect(room.state().nowPlaying?.startedAt).toBe(1_010_000);

    vi.advanceTimersByTime(20_000);
    expect(room.state().nowPlaying).toBeNull();
  });

  it("starts playing again when a song is added to an empty room", () => {
    room.add(song("a", 5), "tester");
    vi.advanceTimersByTime(5_000);
    expect(room.state().nowPlaying).toBeNull();
    room.add(song("b"), "tester");
    expect(room.state().nowPlaying?.song.id).toBe(song("b").id);
  });

  it("skips only the song the client saw, so double clicks skip once", () => {
    room.add(song("a"), "tester");
    room.add(song("b"), "tester");
    room.add(song("c"), "tester");
    const current = room.state().nowPlaying!.song.entryId;

    expect(room.skip(current)).toBe(true);
    expect(room.skip(current)).toBe(false);
    expect(room.state().nowPlaying?.song.id).toBe(song("b").id);
  });

  it("does not let an old timer end the next song early after a skip", () => {
    room.add(song("a", 10), "tester");
    room.add(song("b", 60), "tester");
    vi.advanceTimersByTime(5_000);
    room.skip(room.state().nowPlaying!.song.entryId);
    vi.advanceTimersByTime(10_000);
    expect(room.state().nowPlaying?.song.id).toBe(song("b").id);
  });

  it("rejects duplicates and a full queue", () => {
    room.add(song("a"), "tester");
    expect(() => room.add(song("a"), "tester")).toThrow(RoomError);
    for (let i = 0; i < MAX_QUEUE_LENGTH; i++) room.add(song(`q${i}`), "tester");
    expect(() => room.add(song("z"), "tester")).toThrow(/full/);
  });

  it("broadcasts state on every change", () => {
    room.add(song("a"), "tester");
    room.setListeners(3);
    expect(states.at(-1)?.listeners).toBe(3);
    expect(states.length).toBe(2);
  });
});
