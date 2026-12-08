# RipPlugDj

Watch and listen to YouTube together, in sync. It's a plug.dj-style room: anyone can queue a song, and everyone hears the same second of it.

- **Server:** Node 22, TypeScript, Express, Socket.IO
- **Client:** Svelte 5, TypeScript, Vite
- **Metadata:** YouTube Data API v3

See [ROADMAP.md](ROADMAP.md) for where this is going and [REVIEW.md](REVIEW.md) for the 2026 review of the original version.

## How sync works

The server never counts seconds. For the current song it stores only `startedAt`, its own clock time when the song began. Each client estimates the offset between its clock and the server's (NTP-style, using the fastest of several round trips). From that it computes where the song *should* be: `(serverNow - startedAt) / 1000`. Every 2 s the player compares that with YouTube's actual position and seeks if they're more than 1.5 s apart. It never seeks while buffering or during an ad.

## Getting a YouTube API key

Adding songs needs a free key:

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project.
2. Go to **APIs & Services → Library**, find **YouTube Data API v3**, and click **Enable**.
3. Go to **APIs & Services → Credentials → Create credentials → API key**.

Each added song costs 1 unit of the free 10,000/day quota.

## Running it

All commands are run from `ripplugdj/`.

```bash
cp .env.example .env   # then put your key in .env
```

**With Docker** (serves on port 9068):

```bash
docker compose up -d --build
```

**For development** (hot reload; open http://localhost:5173):

```bash
npm install
npm run dev
```

Other scripts:

| Script | What it does |
|---|---|
| `npm test` | Server tests (queue, link parsing, socket API) |
| `npm run check` | Typecheck server and client |
| `npm run build && npm start` | Production build, served on `PORT` (default 3000) |

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `YOUTUBE_API_KEY` | — | Required to add songs |
| `PORT` | `3000` | HTTP port |
| `MAX_SONG_SECONDS` | `900` | Longest video that can be queued |
