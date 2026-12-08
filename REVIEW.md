# RipPlugDj — Project Review

*Review written December 2026, covering the code as it was last committed (January 2024).*

## TL;DR

RipPlugDj is a small, working prototype of a **synchronized YouTube listening room** in the spirit of plug.dj. One global room, a shared queue, a server-driven clock, and clients that get pulled back to the server's position. About **400 lines of hand-written code** (Node/Express/Socket.IO backend plus a vanilla JS frontend), shipped as a Docker image.

The core idea works: the server is the source of truth for "what's playing and at what second", and that's the right architecture. But it's a proof of concept. It has no users, no rooms, no persistence and no input validation, and a few bugs would crash or desync it under real use. The roadmap (login → search → rooms → UI → optimization) is sensible, but the foundations need fixing before any of it.

---

## 1. What was built

### Timeline

| Period | Commits | What happened |
|---|---|---|
| 18–22 Apr 2023 | 10 | First server (`server.js`), queue + timer, skip fixes |
| 9–10 May 2023 | 40 | Rewrite to `newserver.js`, playlist broadcast, time sync, low-res experiments (reverted), dark mode, ChatGPT-generated CSS |
| May–Jun 2023 | 14 | Docker, README, roadmap, demo screenshots, "quality control" |
| Jan 2024 | 2 | Port change, docker-compose tweak |

66 commits in total. Most of the work happened in a two-day burst in May 2023.

### Features that work

- **Add a song by YouTube URL.** The server resolves its title, ID and length via `ytdl-core`.
- **Shared FIFO queue.** Songs play in the order they were added.
- **Server-authoritative playback.** A 1-second `setInterval` on the server counts seconds. When the count reaches the video length, it moves to the next song.
- **Late-join support.** A new client gets the current video plus its offset (`start: sec`).
- **Drift correction.** The server broadcasts `time` every second, and any client more than 0.5 s off seeks to the server's position.
- **Anti-pause.** If a client pauses, it immediately resumes playing.
- **Skip button.** Moves the whole room to the next song.
- **Playlist view.** Shows the upcoming 15 titles.
- **Local volume slider.**
- **Docker deployment** via `docker-compose`, exposing port 9068.

### Architecture

```
Browser (index.html + iframe.js)                Node (newserver.js)
 ├─ YT IFrame API player        ◄── "song" {code, sec} ──┐
 ├─ playlist table              ◄── "playlist" [titles]  │  obj[]  (in-memory queue)
 ├─ drift correction            ◄── "time" sec (1 Hz)    │  count  (current index)
 ├─ insert box   ── "insert" url ─────────────────────►  │  sec    (position counter)
 └─ skip button  ── "skip" ───────────────────────────►  └─ ytdl.getBasicInfo(url)
```

### Files

| File | Status |
|---|---|
| `ripplugdj/src/newserver.js` | **Active server** (the Dockerfile runs it) |
| `ripplugdj/src/server.js` | Dead. The older version, superseded |
| `ripplugdj/src/public/js/iframe.js` | Active client |
| `ripplugdj/src/index.html` | Active page |
| `ripplugdj/src/public/css/index.css` | Active styles (partly unused selectors) |
| `ripplugdj/src/test.html` | Stub of a login/join form. Never wired up |
| `ripplugdj/src/songs.json` | Unused seed data (note the `"lenght"` typo) |
| `ripplugdj/src/config/config.json.example` | Loaded at startup, but `url` is never used |
| `ripplugdj/docker-compose.yml` | Starts MySQL + Adminer, which the code never uses |

---

## 2. Bugs and correctness problems

Ordered by how much they hurt.

### Critical

1. **A bad URL can crash the server.** In `insert()`, `ytdl.getBasicInfo(url)` has no `.catch()`. A typo, a private video or an age-restricted video produces an unhandled promise rejection. On Node 15+ that **kills the process** and wipes the whole queue. It only survives today because the Docker image pins Node 12.
2. **`ytdl-core` is effectively dead.** YouTube regularly breaks it, and the package is unmaintained. Since your only metadata source is ytdl, inserting songs will stop working. Use the **YouTube Data API v3** (`videos.list?part=snippet,contentDetails`) instead: it is stable, gives you the duration, and the same key powers the "Search Engine" roadmap item.
3. **`express.static` is registered inside route handlers** (`app.use(...)` inside `app.get('/')`). Every page load adds another static middleware to the stack, so memory grows forever. Static files also 404 until someone has hit `/` once. Move it to the top level.
4. **The client crashes on `time` before a player exists.** `player.getCurrentTime()` is called while `player` is still `null` (or isn't ready yet), which throws a TypeError every second until the first song loads.

### Sync and playback

5. **The server clock drifts.** Counting `sec++` in `setInterval(…, 1000)` accumulates drift, because timers fire late under load. Store `startedAt = Date.now()` and compute `position = (Date.now() - startedAt) / 1000`. This is also simpler, and you get skip, seek and pause for free.
6. **The 0.5 s threshold is too tight** once you add network latency, buffering and ads. Clients on slow connections will seek-loop and stutter. Use around 2 s, compensate for latency (send a server timestamp and let the client add its RTT/2), and don't seek while the player is `BUFFERING`.
7. **Ads break sync.** During a YouTube pre-roll the player can't seek, and the anti-pause logic fights with it.
8. **The song ends 1 s late** because the check happens before `sec++`. Minor, but it adds up together with item 5.
9. **`tag.onload = call();`** calls `call()` immediately and assigns `undefined`. It should be `tag.onload = call;`. It works today only because `YT.ready` papers over the race. The API is also loaded **three times** (`www-widgetapi.js`, `player_api`, `iframe_api`). Load `iframe_api` once and use `onYouTubeIframeAPIReady`.
10. **Autoplay policy.** Browsers block unmuted autoplay before a user gesture, so fresh visitors may get a silent or paused player. Add a "Join room / click to listen" gate (`test.html` was half-heading there anyway).
11. **The volume slider crashes before the first song** (`player.setVolume` on `null`). Its value is also lost on every song, because a new player is created each time. Reuse one player with `loadVideoById()` instead of destroying and recreating the div.
12. `player.setPlaybackQuality()` is a deprecated no-op. YouTube ignores it, which is probably why the "Low Res" experiments kept getting reverted.

### Queue and state

13. **No validation or rate limiting.** Anyone can flood the queue, insert 10-hour videos or skip endlessly. There is no vote-skip and no per-user limit.
14. **`obj[]` grows forever.** Played songs are never removed (only `count` moves forward). That's harmless at small scale, but it's an accidental history with no use.
15. **Everything is in memory.** A restart wipes the queue, and nothing is persisted.
16. `length` from ytdl is a **string**. `sec >= time` works through coercion, but it's fragile.

---

## 3. Code quality

- **Dead code:** `server.js`, `songs.json`, `searchSong()`, the unused `config.url`, and CSS rules for `.search` / `.playlist` / `a` that don't match the markup. Delete them. They make the project look less finished than it is.
- **Globals everywhere** (`obj`, `count`, `sec`, `isRunning`, `call`). This is the main blocker for **multiple rooms**: all room state needs to live in a `Room` object/class first.
- **`socket.onAny` + if/else chain** instead of `socket.on("insert", …)`. Idiomatic handlers would be clearer and let you validate each event.
- **`isRunning = 0/1`** instead of booleans. `var` everywhere. Inconsistent indentation.
- **Copy-paste:** `sendPlaylist()` builds the same array in both branches.
- **Meaningless headers:** `Access-Control-Allow-Origin: https://www.youtube.com/` on your HTML does nothing, `Same-Site` isn't a real header, and `Cross-Origin-Resource-Policy` isn't needed here.
- **Unused dependencies:** `mysql` (never imported; it also doesn't support MySQL 8 default auth, which is why the compose file needs `mysql_native_password`), and `path` (that's a Node built-in, and the npm package is something else).
- **`<title>Document</title>`.** The page has no name.
- **No tests, no linter, no CI.**

## 4. Ops and security

- **`node:12.18.1`** has been end-of-life since 2022. Move to Node 22 LTS.
- **docker-compose exposes Adminer on 8080** with MySQL root password `ChangeMe`, for a DB the app doesn't use. If this is still deployed anywhere, remove it now.
- **No `.dockerignore`**, so a local `node_modules` gets copied into the image.
- The Dockerfile overwrites the config with the example, so config can't actually be set. Use environment variables instead.
- **Commit hygiene:** "fix", "TmpFix", "Revert", "little Changes". Fine for a solo prototype, but they won't help you later.
- The README is in Czech and the code comments are in English. Pick one, preferably English if you want contributors.

## 5. What's good

- **The right core architecture.** A server-authoritative timeline with clients slaved to it is exactly how plug.dj-like apps should work.
- **Late-join offset** works.
- **No XSS in the playlist.** `createTextNode` is used for user-controlled titles. Keep doing that.
- **Small and readable.** You can hold the whole thing in your head, which makes it an easy base for a rewrite.
- **There's a roadmap**, and it's in a sensible order.

---

## 6. Your roadmap, annotated

From `roadmap.png`:

| Stage | Items | Comment |
|---|---|---|
| **Login** | DB-backed login, guest mode, room ownership | Do it, but don't build auth yourself. Use OAuth (Google/Discord) plus guest nicknames. Pick Postgres or SQLite over raw `mysql`. |
| **Search Engine** | Search YouTube from the app | The YouTube Data API `search.list` costs **100 quota units per call** (default 10k/day, so about 100 searches/day). You'll need caching, or a different source. |
| **More rooms** | Multiple rooms, "maintenance" mode | Needs the `Room` refactor first. Socket.IO rooms (`socket.join(roomId)`) map onto this directly. |
| **Better UI** | Responsive, room customization, show users | The current layout uses `position:absolute` over a grid and will break on mobile. A small framework (Svelte/Vue/React) would pay off here. |
| **Optimization** | — | Mostly solved by the timestamp-based clock and by reusing one player. |

**Suggested order:** fix the critical bugs → `Room` refactor → persistence → guest identity → rooms → DJ queue/voting → login → search → UI polish.

---

## 7. Quick-win checklist

- [ ] Add `.catch()` to `insert`, validate the URL/ID, and reject videos over N minutes
- [ ] Replace `ytdl-core` with the YouTube Data API v3
- [ ] Move `express.static` to the top level
- [ ] Clock based on `startedAt` timestamp instead of `sec++`
- [ ] Guard `player` null checks; one player plus `loadVideoById`
- [ ] Fix `tag.onload = call`; load the IFrame API once
- [ ] "Click to join" gate for the autoplay policy
- [ ] Delete `server.js`, `songs.json`, the unused deps, and MySQL/Adminer from compose
- [ ] Node 22, `.dockerignore`, config via env vars
- [ ] Give the page a real `<title>`
