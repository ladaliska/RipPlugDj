import { io, type Socket } from "socket.io-client";
import type {
  AddResult,
  ClientToServerEvents,
  RoomState,
  ServerToClientEvents,
} from "../../../shared/protocol.js";

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io();

/** Reactive room state, shared by every component. */
export const room = $state({
  state: null as RoomState | null,
  connected: false,
  /** serverClock = Date.now() + clockOffset */
  clockOffset: 0,
});

socket.on("connect", () => {
  room.connected = true;
  void syncClock();
});
socket.on("disconnect", () => {
  room.connected = false;
});
socket.on("state", (state) => {
  room.state = state;
});

/** Current time on the server's clock, in ms. */
export function serverNow(): number {
  return Date.now() + room.clockOffset;
}

/** Where in the current song everyone should be, in seconds. */
export function expectedPosition(): number {
  const np = room.state?.nowPlaying;
  return np ? Math.max(0, (serverNow() - np.startedAt) / 1000) : 0;
}

export function addSong(url: string): Promise<AddResult> {
  return socket
    .timeout(15_000)
    .emitWithAck("add", url)
    .catch(() => ({ ok: false, error: "The server didn't answer. Try again." }) as const);
}

export function skip(entryId: string): void {
  socket.emit("skip", entryId);
}

/** The server reads the session cookie at connect, so reconnect after login/logout. */
export function reconnect(): void {
  socket.disconnect().connect();
}

/**
 * Estimates the offset between this browser's clock and the server's
 * (NTP-style): ask a few times, trust the fastest round trip, and assume
 * the server answered halfway through it.
 */
async function syncClock(samples = 5): Promise<void> {
  let best: { rtt: number; offset: number } | null = null;
  for (let i = 0; i < samples; i++) {
    const sent = Date.now();
    let server: number;
    try {
      server = await socket.timeout(3000).emitWithAck("time");
    } catch {
      continue;
    }
    const received = Date.now();
    const rtt = received - sent;
    if (!best || rtt < best.rtt) best = { rtt, offset: server + rtt / 2 - received };
  }
  if (best) room.clockOffset = best.offset;
}

setInterval(() => {
  if (socket.connected) void syncClock();
}, 60_000);
