import type { Song } from "../shared/protocol.js";
import { RoomError } from "./room.js";

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** Extracts the 11-character video id from a YouTube URL or a bare id. */
export function parseVideoId(input: string): string | null {
  const text = input.trim();
  if (ID_PATTERN.test(text)) return text;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }

  let candidate: string | null = null;
  if (url.hostname === "youtu.be") {
    candidate = url.pathname.split("/")[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    const [, first, second] = url.pathname.split("/");
    if (first === "watch") candidate = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(first ?? "")) candidate = second ?? null;
  }
  return candidate && ID_PATTERN.test(candidate) ? candidate : null;
}

/** Parses an ISO-8601 duration like "PT1H2M3S" or "P1DT2S" into seconds. */
export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [, d = "0", h = "0", min = "0", s = "0"] = m;
  return Number(d) * 86400 + Number(h) * 3600 + Number(min) * 60 + Number(s);
}

export type MetadataLookup = (videoId: string) => Promise<Song>;

interface VideosResponse {
  items?: Array<{
    id: string;
    snippet: {
      title: string;
      liveBroadcastContent: string;
      thumbnails: Record<string, { url: string } | undefined>;
    };
    contentDetails: { duration: string };
    status: { embeddable: boolean; privacyStatus: string };
  }>;
}

/** Looks up video metadata through the YouTube Data API v3 (1 quota unit per call). */
export function youTubeDataApi(apiKey: string): MetadataLookup {
  return async (videoId) => {
    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.search = new URLSearchParams({
      part: "snippet,contentDetails,status",
      id: videoId,
      key: apiKey,
    }).toString();

    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      console.error(`YouTube API ${res.status}: ${await res.text()}`);
      throw new RoomError("Couldn't reach YouTube. Try again in a moment.");
    }
    const video = ((await res.json()) as VideosResponse).items?.[0];
    if (!video) throw new RoomError("That video doesn't exist or is private.");
    if (!video.status.embeddable) throw new RoomError("That video can't be played outside YouTube.");
    if (video.snippet.liveBroadcastContent !== "none") {
      throw new RoomError("Live streams and premieres can't be queued.");
    }

    const thumbs = video.snippet.thumbnails;
    return {
      id: video.id,
      title: video.snippet.title,
      duration: parseIsoDuration(video.contentDetails.duration),
      thumbnail: (thumbs.medium ?? thumbs.default)?.url ?? "",
    };
  };
}
