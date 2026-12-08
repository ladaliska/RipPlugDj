import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ClientToServerEvents, RoomState, ServerToClientEvents } from "../shared/protocol.js";
import { createApp, type App, type AppOptions } from "./app.js";
import { Auth } from "./auth/auth.js";
import { memoryStore } from "./store.js";
import type { MetadataLookup } from "./youtube.js";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const fakeLookup: MetadataLookup = async (id) => ({
  id,
  title: `Video ${id}`,
  duration: id.startsWith("L") ? 5000 : 120,
  thumbnail: "",
});

describe("app", () => {
  let app: App;
  let url: string;
  const clients: Client[] = [];

  const start = async (overrides: Partial<AppOptions> = {}) => {
    app = createApp({
      lookup: fakeLookup,
      auth: new Auth(memoryStore()),
      maxSongSeconds: 900,
      addCooldownMs: 0,
      ...overrides,
    });
    await new Promise<void>((r) => app.http.listen(0, r));
    url = `http://localhost:${(app.http.address() as AddressInfo).port}`;
  };

  beforeEach(() => start());
  afterEach(async () => {
    clients.splice(0).forEach((c) => c.disconnect());
    await app.close();
  });

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(url + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  /** Signs up and returns the session cookie (`name=value`). */
  const signUp = async (username: string): Promise<string> => {
    const res = await post("/api/register", { username, password: "password123" });
    expect(res.status).toBe(200);
    return res.headers.get("set-cookie")!.split(";")[0]!;
  };

  const join = async (cookie?: string): Promise<{ socket: Client; states: RoomState[] }> => {
    const socket: Client = connect(url, {
      transports: ["websocket"],
      extraHeaders: cookie ? { cookie } : {},
    });
    clients.push(socket);
    const states: RoomState[] = [];
    socket.on("state", (s) => states.push(s));
    await new Promise<void>((r) => socket.once("state", () => r()));
    return { socket, states };
  };

  const nextState = (socket: Client) => new Promise<RoomState>((r) => socket.once("state", r));

  describe("auth API", () => {
    it("signs up with an HttpOnly session cookie and knows who you are", async () => {
      const res = await post("/api/register", { username: "Lada", password: "password123" });
      expect(await res.json()).toEqual({ user: { id: "lada", username: "Lada" } });
      const setCookie = res.headers.get("set-cookie")!;
      expect(setCookie).toMatch(/^rpd_session=/);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);

      const cookie = setCookie.split(";")[0]!;
      const me = await fetch(`${url}/api/me`, { headers: { cookie } });
      expect(await me.json()).toEqual({ user: { id: "lada", username: "Lada" } });
    });

    it("logs in, logs out, and forgets the session", async () => {
      await signUp("lada");
      const login = await post("/api/login", { username: "LADA", password: "password123" });
      expect(login.status).toBe(200);
      const cookie = login.headers.get("set-cookie")!.split(";")[0]!;

      await post("/api/logout", {}, { cookie });
      const me = await fetch(`${url}/api/me`, { headers: { cookie } });
      expect(await me.json()).toEqual({ user: null });
    });

    it("returns readable errors", async () => {
      await signUp("lada");
      const taken = await post("/api/register", { username: "LADA", password: "password123" });
      expect(taken.status).toBe(409);
      expect(await taken.json()).toEqual({ error: "That username is taken." });

      const wrong = await post("/api/login", { username: "lada", password: "nope-nope" });
      expect(wrong.status).toBe(401);
    });

    it("refuses cross-site POSTs", async () => {
      const res = await post(
        "/api/register",
        { username: "evil", password: "password123" },
        { origin: "https://evil.example" },
      );
      expect(res.status).toBe(403);
    });

    it("rate-limits login attempts", async () => {
      await app.close();
      await start({ authLimits: { loginLimit: 2 } });
      const attempt = () => post("/api/login", { username: "x", password: "nope-nope" });
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(429);
    });
  });

  describe("socket API", () => {
    it("adds a song as a user, broadcasts it with their name, and a guest sees it", async () => {
      const a = await join(await signUp("Lada"));
      const result = await a.socket.emitWithAck("add", "https://youtu.be/dQw4w9WgXcQ");
      expect(result).toMatchObject({ ok: true, song: { id: "dQw4w9WgXcQ" } });

      const guest = await join();
      expect(guest.states[0]?.nowPlaying?.song).toMatchObject({ id: "dQw4w9WgXcQ", addedBy: "Lada" });
      expect(guest.states[0]?.listeners).toBe(2);
    });

    it("lets guests listen but not add or skip", async () => {
      const user = await join(await signUp("lada"));
      await user.socket.emitWithAck("add", "aaaaaaaaaaa");
      await user.socket.emitWithAck("add", "bbbbbbbbbbb");

      const guest = await join();
      expect(await guest.socket.emitWithAck("add", "ccccccccccc")).toEqual({
        ok: false,
        error: "Log in to add songs.",
      });
      guest.socket.emit("skip", guest.states.at(-1)!.nowPlaying!.song.entryId);
      await guest.socket.emitWithAck("time"); // round trip so the skip was processed
      expect(app.room.state().nowPlaying?.song.id).toBe("aaaaaaaaaaa");
    });

    it("ignores a forged or stale session cookie", async () => {
      const guest = await join("rpd_session=forged");
      expect(await guest.socket.emitWithAck("add", "aaaaaaaaaaa")).toMatchObject({ ok: false });
    });

    it("refuses WebSocket connections from other sites", async () => {
      const socket: Client = connect(url, {
        transports: ["websocket"],
        extraHeaders: { origin: "https://evil.example" },
        reconnection: false,
      });
      clients.push(socket);
      const error = await new Promise<Error>((r) => socket.once("connect_error", r));
      expect(error).toBeInstanceOf(Error);
    });

    it("rejects bad links and too-long videos with a readable error", async () => {
      const { socket } = await join(await signUp("lada"));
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
      const a = await join(await signUp("lada"));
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
      const { socket } = await join(await signUp("lada"));
      (socket as unknown as { emit: (...a: unknown[]) => void }).emit("skip", { evil: true });
      (socket as unknown as { emit: (...a: unknown[]) => void }).emit("add", 42, () => {});
      expect(await socket.emitWithAck("time")).toBeTypeOf("number");
    });

    it("rate-limits adds per user, across that user's tabs", async () => {
      await app.close();
      await start({ addCooldownMs: 60_000 });
      const cookie = await signUp("lada");
      const tab1 = await join(cookie);
      const tab2 = await join(cookie);
      expect(await tab1.socket.emitWithAck("add", "aaaaaaaaaaa")).toMatchObject({ ok: true });
      expect(await tab2.socket.emitWithAck("add", "bbbbbbbbbbb")).toEqual({
        ok: false,
        error: "Slow down a little.",
      });
    });
  });
});

describe("behind a proxy", () => {
  it("rate-limits per real client IP from X-Forwarded-For, not per proxy", async () => {
    const app = createApp({
      lookup: fakeLookup,
      auth: new Auth(memoryStore()),
      maxSongSeconds: 900,
      authLimits: { loginLimit: 1 },
    });
    await new Promise<void>((r) => app.http.listen(0, r));
    const url = `http://localhost:${(app.http.address() as AddressInfo).port}`;
    const login = (ip: string, username: string) =>
      fetch(`${url}/api/login`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ username, password: "nope-nope" }),
      }).then((r) => r.status);

    expect(await login("203.0.113.1", "a")).toBe(401);
    expect(await login("203.0.113.1", "b")).toBe(429); // same client, over the limit
    expect(await login("203.0.113.2", "c")).toBe(401); // another client isn't affected
    await app.close();
  });
});
