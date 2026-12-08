import { existsSync } from "node:fs";
import path from "node:path";
import { createApp } from "./app.js";
import { Auth } from "./auth/auth.js";
import { couchStore, memoryStore, type Store } from "./store.js";
import { RoomError } from "./room.js";
import { youTubeDataApi, type MetadataLookup } from "./youtube.js";

// Local runs read .env; Docker passes the same variables via env_file.
if (existsSync(".env")) process.loadEnvFile(".env");

const port = Number(process.env.PORT ?? 3000);
const maxSongSeconds = Number(process.env.MAX_SONG_SECONDS ?? 900);
const apiKey = process.env.YOUTUBE_API_KEY;

let lookup: MetadataLookup;
if (apiKey) {
  lookup = youTubeDataApi(apiKey);
} else {
  console.warn("YOUTUBE_API_KEY is not set: adding songs is disabled. See README.");
  lookup = async () => {
    throw new RoomError("The server has no YouTube API key configured.");
  };
}

let store: Store;
if (process.env.COUCHDB_URL) {
  store = await couchStore({
    url: process.env.COUCHDB_URL,
    user: process.env.COUCHDB_USER ?? "admin",
    password: process.env.COUCHDB_PASSWORD ?? "",
  });
  console.log(`Using CouchDB at ${process.env.COUCHDB_URL}`);
} else {
  console.warn("COUCHDB_URL is not set: accounts are kept in memory and lost on restart.");
  store = memoryStore();
}
const auth = new Auth(store);
setInterval(() => auth.cleanup().catch((e) => console.error("session cleanup:", e)), 60 * 60 * 1000).unref();

// Compiled to dist/server/server/index.js; the client is built to dist/client.
const staticDir = process.env.STATIC_DIR ?? path.resolve(import.meta.dirname, "../../client");

const app = createApp({ lookup, auth, maxSongSeconds, staticDir, trustProxy: process.env.TRUST_PROXY });
app.http.listen(port, () => console.log(`RipPlugDj listening on http://localhost:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
