import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ClientToServerEvents, RoomState, ServerToClientEvents } from "../shared/protocol.js";
import { createApp, type App } from "./app.js";
import type { MetadataLookup } from "./youtube.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const fakeLookup: MetadataLookup = async (id) => ({
  id,
  title: `Video ${id}`,
  duration: id.startsWith("L") ? 5000 : 120,
  thumbnail: "",
});

describe("socket API", () => {
  let app: App;
  let url: string;
  const clients: Client[] = [];

  beforeEach(async () => {
    app = createApp({ lookup: fakeLookup, maxSongSeconds: 900, addCooldownMs: 0 });
    await new Promise<void>((r) => app.http.listen(0, r));
    url = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    clients.splice(0).forEach((c) => c.disconnect());
    await app.close();
  });

  const join = async (): Promise<{ socket: Client; states: RoomState[] }> => {
    const socket: Client = connect(url, { transports: ["websocket"] });
    clients.push(socket);
    const states: RoomState[] = [];
    socket.on("state", (s) => states.push(s));
    await new Promise<void>((r) => socket.once("state", () => r()));
    return { socket, states };
  };

  const nextState = (socket: Client) =>
    new Promise<RoomState>((r) => socket.once("state", r));

  it("adds a song, broadcasts it, and lets a late joiner see it", async () => {
    const a = await join();
    const result = await a.socket.emitWithAck("add", "https://youtu.be/dQw4w9WgXcQ");
    expect(result).toMatchObject({ ok: true, song: { id: "dQw4w9WgXcQ" } });

    const b = await join();
    expect(b.states[0]?.nowPlaying?.song.id).toBe("dQw4w9WgXcQ");
    expect(b.states[0]?.listeners).toBe(2);
  });

  it("rejects bad links and too-long videos with a readable error", async () => {
    const { socket } = await join();
    expect(await socket.emitWithAck("add", "not a link")).toEqual({
      ok: false,
      error: "That doesn't look like a YouTube link.",
    });
    expect(await socket.emitWithAck("add", "LLLLLLLLLLL")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/at most 15 minutes/),
    });
  });

  it("skips the current song for everyone", async () => {
    const a = await join();
    await a.socket.emitWithAck("add", "aaaaaaaaaaa");
    await a.socket.emitWithAck("add", "bbbbbbbbbbb");
    const playing = a.states.at(-1)!.nowPlaying!.song.entryId;

    const b = await join();
    const update = nextState(b.socket);
    a.socket.emit("skip", playing);
    expect((await update).nowPlaying?.song.id).toBe("bbbbbbbbbbb");
  });

  it("answers clock sync requests", async () => {
    const { socket } = await join();
    const serverNow = await socket.emitWithAck("time");
    expect(Math.abs(serverNow - Date.now())).toBeLessThan(1000);
  });

  it("survives malformed events", async () => {
    const { socket } = await join();
    (socket as unknown as { emit: (...a: unknown[]) => void }).emit("skip", { evil: true });
    (socket as unknown as { emit: (...a: unknown[]) => void }).emit("add", 42, () => {});
    expect(await socket.emitWithAck("time")).toBeTypeOf("number");
  });

  it("rate-limits adds per connection", async () => {
    await app.close();
    app = createApp({ lookup: fakeLookup, maxSongSeconds: 900, addCooldownMs: 60_000 });
    await new Promise<void>((r) => app.http.listen(0, r));
    url = `http://localhost:${(app.http.address() as AddressInfo).port}`;

    const { socket } = await join();
    expect(await socket.emitWithAck("add", "aaaaaaaaaaa")).toMatchObject({ ok: true });
    expect(await socket.emitWithAck("add", "bbbbbbbbbbb")).toEqual({
      ok: false,
      error: "Slow down a little.",
    });
  });
});
