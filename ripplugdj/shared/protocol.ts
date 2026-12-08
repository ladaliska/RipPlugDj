// Shared contract between server and client. Both sides import this file,
// so a renamed event or changed payload is a compile error, not a silent bug.

export interface Song {
  /** YouTube video id, e.g. "dQw4w9WgXcQ" */
  id: string;
  title: string;
  /** Duration in whole seconds */
  duration: number;
  thumbnail: string;
}

export interface QueuedSong extends Song {
  /** Unique per queue entry, so the same video can be queued twice. */
  entryId: string;
  /** Display name of the user who queued it. */
  addedBy: string;
}

export interface PublicUser {
  /** Lower-cased username. */
  id: string;
  username: string;
}

/** Body of POST /api/login and /api/register. */
export interface Credentials {
  username: string;
  password: string;
}

/** Responses of the /api/* auth endpoints. */
export type MeResponse = { user: PublicUser | null };
export type ApiError = { error: string };

export interface NowPlaying {
  song: QueuedSong;
  /** Server epoch ms when the song started at position 0. */
  startedAt: number;
}

export interface RoomState {
  nowPlaying: NowPlaying | null;
  queue: QueuedSong[];
  listeners: number;
}

export type AddResult = { ok: true; song: Song } | { ok: false; error: string };

export interface ServerToClientEvents {
  state: (state: RoomState) => void;
}

export interface ClientToServerEvents {
  add: (url: string, ack: (result: AddResult) => void) => void;
  /** Skips only if `entryId` is still playing, so two simultaneous clicks skip one song, not two. */
  skip: (entryId: string) => void;
  /** Clock sync: client sends nothing, server answers with its Date.now(). */
  time: (ack: (serverNow: number) => void) => void;
}
