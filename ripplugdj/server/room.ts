import { randomUUID } from "node:crypto";
import type { NowPlaying, QueuedSong, RoomState, Song } from "../shared/protocol.js";

export const MAX_QUEUE_LENGTH = 100;

/**
 * One listening room: a queue and the song currently playing.
 *
 * The playback position is never counted; it is derived from `startedAt`,
 * so the server clock cannot drift and late joiners get the exact offset.
 */
export class Room {
  private queue: QueuedSong[] = [];
  private nowPlaying: NowPlaying | null = null;
  private endTimer: NodeJS.Timeout | null = null;
  private listeners = 0;

  constructor(private readonly onChange: (state: RoomState) => void) {}

  add(song: Song, addedBy: string): QueuedSong {
    if (this.queue.length >= MAX_QUEUE_LENGTH) {
      throw new RoomError(`The queue is full (${MAX_QUEUE_LENGTH} songs).`);
    }
    if (this.contains(song.id)) {
      throw new RoomError("That video is already playing or queued.");
    }
    const entry: QueuedSong = { ...song, entryId: randomUUID(), addedBy };
    this.queue.push(entry);
    if (this.nowPlaying) this.emit();
    else this.playNext();
    return entry;
  }

  /** Skips the current song, but only if it is still `entryId`. */
  skip(entryId: string): boolean {
    if (this.nowPlaying?.song.entryId !== entryId) return false;
    this.playNext();
    return true;
  }

  setListeners(count: number): void {
    this.listeners = count;
    this.emit();
  }

  state(): RoomState {
    return {
      nowPlaying: this.nowPlaying,
      queue: [...this.queue],
      listeners: this.listeners,
    };
  }

  dispose(): void {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
  }

  private contains(videoId: string): boolean {
    return this.nowPlaying?.song.id === videoId || this.queue.some((s) => s.id === videoId);
  }

  private playNext(): void {
    this.dispose();
    const next = this.queue.shift();
    if (next) {
      this.nowPlaying = { song: next, startedAt: Date.now() };
      this.endTimer = setTimeout(() => this.playNext(), next.duration * 1000);
    } else {
      this.nowPlaying = null;
    }
    this.emit();
  }

  private emit(): void {
    this.onChange(this.state());
  }
}

/** An error whose message is safe to show to the user. */
export class RoomError extends Error {}
