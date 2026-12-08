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
  store = await connectCouch(process.env.COUCHDB_URL);
  console.log(`Using CouchDB at ${process.env.COUCHDB_URL}`);
} else {
  console.warn("COUCHDB_URL is not set: accounts are kept in memory and lost on restart.");
  store = memoryStore();
}
const auth = new Auth(store);
setInterval(() => auth.cleanup().catch((e) => console.error("session cleanup:", e)), 60 * 60 * 1000).unref();

// Compiled to dist/server/server/index.js; the client is built to dist/client.
// The built client is in dist/client. Compiled, this file is dist/server/server/index.js;
// run from source (tsx), it's server/index.ts. Look in both places.
const staticDir =
  process.env.STATIC_DIR ??
  [path.resolve(import.meta.dirname, "../../client"), path.resolve(import.meta.dirname, "../dist/client")].find(
    (dir) => existsSync(path.join(dir, "index.html")),
  );

if (!staticDir) console.warn("No built client found: run `npm run build` to serve the page from this server.");

const app = createApp({ lookup, auth, maxSongSeconds, staticDir, trustProxy: process.env.TRUST_PROXY });
app.http.listen(port, () => console.log(`RipPlugDj listening on http://localhost:${port}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

/** CouchDB may still be starting (e.g. right after `docker compose up`), so retry for a while. */
async function connectCouch(url: string): Promise<Store> {
  const options = {
    url,
    user: process.env.COUCHDB_USER ?? "admin",
    password: process.env.COUCHDB_PASSWORD ?? "",
  };
  const deadline = Date.now() + 30_000;
  for (let attempt = 1; ; attempt++) {
    try {
      return await couchStore(options);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 401) {
        console.error("CouchDB refused the login: check COUCHDB_USER and COUCHDB_PASSWORD in .env.");
        process.exit(1);
      }
      if (Date.now() > deadline) {
        console.error(
          `Can't reach CouchDB at ${url} (${(err as Error).message}).\n` +
            "Start it with `docker compose up -d couchdb`, or leave COUCHDB_URL empty in .env " +
            "to keep accounts in memory while developing.",
        );
        process.exit(1);
      }
      if (attempt === 1) console.warn(`Waiting for CouchDB at ${url}…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
