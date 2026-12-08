import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import path from "node:path";
import express from "express";
import { Server } from "socket.io";
import type {
  AddResult,
  ClientToServerEvents,
  PublicUser,
  ServerToClientEvents,
} from "../shared/protocol.js";
import type { Auth } from "./auth/auth.js";
import { authRouter, sameOrigin, sessionToken, type AuthRouterOptions } from "./auth/http.js";
import { Room, RoomError } from "./room.js";
import { parseVideoId, type MetadataLookup } from "./youtube.js";

export interface AppOptions {
  lookup: MetadataLookup;
  auth: Auth;
  authLimits?: AuthRouterOptions;
  maxSongSeconds: number;
  /** Folder with the built client. Skipped if it doesn't exist (dev uses Vite). */
  staticDir?: string;
  /**
   * Which proxies may set X-Forwarded-For/-Proto (Express "trust proxy").
   * Default: this machine and private networks, which covers Caddy or
   * cloudflared on the host talking to the app inside Docker.
   */
  trustProxy?: string;
  /** Minimum ms between two `add`s from one user. */
  addCooldownMs?: number;
}

interface SocketData {
  user: PublicUser | null;
}

export interface App {
  http: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  room: Room;
  close(): Promise<void>;
}

export function createApp(options: AppOptions): App {
  const { lookup, auth, maxSongSeconds, staticDir, addCooldownMs = 3000 } = options;

  const web = express();
  web.disable("x-powered-by");
  // Trust X-Forwarded-* only from local/private proxies (Caddy, cloudflared),
  // so rate limits see the real client IP and cookies know when it's HTTPS.
  web.set("trust proxy", options.trustProxy ?? "loopback, linklocal, uniquelocal");
  web.use(authRouter(auth, options.authLimits));
  web.get("/healthz", (_req, res) => {
    res.send("ok");
  });
  if (staticDir && existsSync(staticDir)) {
    web.use(express.static(staticDir));
    web.get("/{*path}", (_req, res) => res.sendFile(path.join(staticDir, "index.html")));
  } else {
    // No built client: say what to do instead of a bare "Cannot GET /".
    web.get("/", (_req, res) => {
      res
        .type("text/plain")
        .send(
          "RipPlugDj server is running, but the web client isn't built.\n\n" +
            "- Developing? Open the Vite dev server on port 5173 (npm run dev).\n" +
            "- Serving it? Run `npm run build`, then `npm start`.\n",
        );
    });
  }

  const http = createServer(web);
  const io: App["io"] = new Server(http, {
    allowRequest: (req, done) => done(null, sameOrigin(req.headers.origin, req.headers.host)),
  });
  const lastAddByUser = new Map<string, number>();

  // Who is this? Read the session cookie once, at connect. Clients reconnect after login/logout.
  io.use(async (socket, next) => {
    try {
      socket.data.user = await auth.userForToken(sessionToken(socket.request));
      next();
    } catch (err) {
      console.error("socket auth failed:", err);
      socket.data.user = null;
      next();
    }
  });
  const room = new Room((state) => io.emit("state", state));

  io.on("connection", (socket) => {
    room.setListeners(io.engine.clientsCount);
    socket.emit("state", room.state());

    socket.on("time", (ack) => {
      if (typeof ack === "function") ack(Date.now());
    });

    socket.on("add", async (input, ack) => {
      if (typeof ack !== "function") return;
      const reply = (result: AddResult) => ack(result);

      const user = socket.data.user;
      if (!user) return reply({ ok: false, error: "Log in to add songs." });
      if (Date.now() - (lastAddByUser.get(user.id) ?? 0) < addCooldownMs) {
        return reply({ ok: false, error: "Slow down a little." });
      }
      const videoId = typeof input === "string" ? parseVideoId(input) : null;
      if (!videoId) return reply({ ok: false, error: "That doesn't look like a YouTube link." });
      lastAddByUser.set(user.id, Date.now());

      try {
        const song = await lookup(videoId);
        if (song.duration <= 0) return reply({ ok: false, error: "Couldn't read the video length." });
        if (song.duration > maxSongSeconds) {
          const max = Math.floor(maxSongSeconds / 60);
          return reply({ ok: false, error: `Songs can be at most ${max} minutes long.` });
        }
        room.add(song, user.username);
        reply({ ok: true, song });
      } catch (err) {
        if (err instanceof RoomError) return reply({ ok: false, error: err.message });
        console.error("add failed:", err);
        reply({ ok: false, error: "Something went wrong adding that song." });
      }
    });

    socket.on("skip", (entryId) => {
      if (socket.data.user && typeof entryId === "string") room.skip(entryId);
    });

    socket.on("disconnect", () => room.setListeners(io.engine.clientsCount));
  });

  return {
    http,
    io,
    room,
    close: async () => {
      room.dispose();
      await io.close();
    },
  };
}
