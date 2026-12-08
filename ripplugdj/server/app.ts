import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import path from "node:path";
import express from "express";
import { Server } from "socket.io";
import type { AddResult, ClientToServerEvents, ServerToClientEvents } from "../shared/protocol.js";
import { Room, RoomError } from "./room.js";
import { parseVideoId, type MetadataLookup } from "./youtube.js";

export interface AppOptions {
  lookup: MetadataLookup;
  maxSongSeconds: number;
  /** Folder with the built client. Skipped if it doesn't exist (dev uses Vite). */
  staticDir?: string;
  /** Minimum ms between two `add`s from one connection. */
  addCooldownMs?: number;
}

export interface App {
  http: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  room: Room;
  close(): Promise<void>;
}

export function createApp(options: AppOptions): App {
  const { lookup, maxSongSeconds, staticDir, addCooldownMs = 3000 } = options;

  const web = express();
  web.disable("x-powered-by");
  web.get("/healthz", (_req, res) => {
    res.send("ok");
  });
  if (staticDir && existsSync(staticDir)) {
    web.use(express.static(staticDir));
    web.get("/{*path}", (_req, res) => res.sendFile(path.join(staticDir, "index.html")));
  }

  const http = createServer(web);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http);
  const room = new Room((state) => io.emit("state", state));

  io.on("connection", (socket) => {
    room.setListeners(io.engine.clientsCount);
    socket.emit("state", room.state());
    let lastAdd = 0;

    socket.on("time", (ack) => {
      if (typeof ack === "function") ack(Date.now());
    });

    socket.on("add", async (input, ack) => {
      if (typeof ack !== "function") return;
      const reply = (result: AddResult) => ack(result);

      if (Date.now() - lastAdd < addCooldownMs) {
        return reply({ ok: false, error: "Slow down a little." });
      }
      const videoId = typeof input === "string" ? parseVideoId(input) : null;
      if (!videoId) return reply({ ok: false, error: "That doesn't look like a YouTube link." });
      lastAdd = Date.now();

      try {
        const song = await lookup(videoId);
        if (song.duration <= 0) return reply({ ok: false, error: "Couldn't read the video length." });
        if (song.duration > maxSongSeconds) {
          const max = Math.floor(maxSongSeconds / 60);
          return reply({ ok: false, error: `Songs can be at most ${max} minutes long.` });
        }
        room.add(song);
        reply({ ok: true, song });
      } catch (err) {
        if (err instanceof RoomError) return reply({ ok: false, error: err.message });
        console.error("add failed:", err);
        reply({ ok: false, error: "Something went wrong adding that song." });
      }
    });

    socket.on("skip", (entryId) => {
      if (typeof entryId === "string") room.skip(entryId);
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
