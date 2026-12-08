# RipPlugDj

Watch and listen to YouTube together, in sync. It's a plug.dj-style room: anyone can queue a song, and everyone hears the same second of it.

- **Server:** Node 22, TypeScript, Express, Socket.IO
- **Client:** Svelte 5, TypeScript, Vite
- **Accounts:** own username/password login, stored in **CouchDB**
- **Metadata:** YouTube Data API v3

See [ROADMAP.md](ROADMAP.md) for where this is going and [REVIEW.md](REVIEW.md) for the 2026 review of the original version.

## How sync works

The server never counts seconds. For the current song it stores only `startedAt`, its own clock time when the song began. Each client estimates the offset between its clock and the server's (NTP-style, using the fastest of several round trips). From that it computes where the song *should* be: `(serverNow - startedAt) / 1000`. Every 2 s the player compares that with YouTube's actual position and seeks if they're more than 1.5 s apart. It never seeks while buffering or during an ad.

## Accounts

Anyone can listen as a guest. To add or skip songs you need an account (username + password, no email).

- Passwords are hashed with **scrypt** (built into Node, OWASP parameters). Plain passwords are never stored or logged.
- A login creates a random session token in an `HttpOnly`, `SameSite=Lax` cookie that lasts 30 days. CouchDB stores only a SHA-256 hash of the token, so a leaked database can't be used to log in.
- Logins are rate-limited per IP and per username, and a failed login takes the same time whether or not the user exists.
- Requests and WebSocket connections from other websites are refused (Origin check).
- **There is no password reset yet.** A forgotten password can be fixed by deleting the user's document in CouchDB's admin UI, after which they can sign up again.

Data lives in two CouchDB databases: `ripplugdj_users` (document id = lower-cased username, so names are unique) and `ripplugdj_sessions`. The admin UI is at http://localhost:5984/_utils.

## Getting a YouTube API key

Adding songs needs a free key:

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project.
2. Go to **APIs & Services → Library**, find **YouTube Data API v3**, and click **Enable**.
3. Go to **APIs & Services → Credentials → Create credentials → API key**.

Each added song costs 1 unit of the free 10,000/day quota.

## Running it

All commands are run from `ripplugdj/`.

```bash
cp .env.example .env   # then fill in YOUTUBE_API_KEY and COUCHDB_PASSWORD
```

**With Docker** (app + CouchDB, serves on port 9068):

```bash
docker compose up -d --build
```

**For development** (hot reload; open http://localhost:5173). Start CouchDB in Docker, then the app:

```bash
docker compose up -d couchdb
npm install
npm run dev
```

Without Docker you can leave `COUCHDB_URL` empty in `.env`. Accounts are then kept in memory and disappear when the server restarts, which is fine for trying things out.

Other scripts:

| Script | What it does |
|---|---|
| `npm test` | Tests (queue, link parsing, auth, socket API, sync). Set `COUCHDB_TEST_URL`, `COUCHDB_TEST_USER` and `COUCHDB_TEST_PASSWORD` to also run the store tests against a real CouchDB |
| `npm run check` | Typecheck server and client |
| `npm run build && npm start` | Production build, served on `PORT` (default 3000) |

## Sharing it over the internet (quick test)

A [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) gives you a temporary public HTTPS link, with no account or router setup:

```bash
npm run build
npm start
cloudflared tunnel --url http://localhost:3000
```

Or tunnel the dev server instead (`npm run dev`, then `--url http://localhost:5173`). The link changes on every start, and anyone who has it can get in, so stop the tunnel when you're done. If the link says the site can't be reached, wait 30 seconds and run `ipconfig /flushdns` (Windows), because a new link takes a moment to appear.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `YOUTUBE_API_KEY` | — | Required to add songs |
| `COUCHDB_USER` / `COUCHDB_PASSWORD` | — | CouchDB admin account (Compose creates CouchDB with it) |
| `COUCHDB_URL` | — | CouchDB address for `npm run dev`/`npm start`. Empty means in-memory accounts. Compose sets its own |
| `PORT` | `3000` | HTTP port |
| `MAX_SONG_SECONDS` | `900` | Longest video that can be queued |
| `TRUST_PROXY` | `loopback, linklocal, uniquelocal` | Which proxies may report the client's real IP ([Express syntax](https://expressjs.com/en/guide/behind-proxies.html)). The default fits a tunnel or Caddy on the same machine or LAN |
