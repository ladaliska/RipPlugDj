# RipPlugDj — Roadmap

*Built from the review grilling in December 2026. The review itself is in [REVIEW.md](REVIEW.md).*

## Decisions made

| Topic | Decision |
|---|---|
| Audience | Public, strangers welcome |
| Why | To actually use it, and to finally finish it |
| Queue model | **DJ rotation** (plug.dj style): personal playlists, a waitlist, one song per turn |
| Voting | **Woot / Meh** |
| Identity | **Own username/password login** (changed from OAuth). Guests can listen, logged-in users can DJ, vote and chat |
| Database | **CouchDB** (changed from SQLite) |
| Rooms | **Anyone can create**, with a cap on rooms per user |
| Chat | **Yes** |
| Hosting | Home server for now |
| Stack | **TypeScript** everywhere: Node 22 + Express + Socket.IO server, **Svelte 5** + Vite client |
| Base code | Built on Adam's `rewrite-refactor` TypeScript branch |
| Old live instance | Not running |

## Definition of done

> RipPlugDj is finished when **I'm happy with the look**, it **works with a few people**, and it **syncs nicely**.

Measurable version:
- 5 people in one room, on different networks, for 1 hour, with no manual refreshes.
- All clients stay within about 1 s of each other (excluding ads).
- Everyone can log in, join the waitlist, DJ a song, woot or meh, and chat.
- I'd show the UI to a stranger without apologising for it.

Anything that doesn't serve one of these bullets is **post-1.0**.

---

## Milestones

Each milestone should leave the app usable. Ship them in order.

### M0 — Foundations (the rewrite)
- [x] Node 22 LTS, `.dockerignore`, config via env vars
- [x] Delete `server.js`, `songs.json`, `test.html`, the unused deps, and MySQL/Adminer from compose
- [x] Server rewritten around a `Room` class (state per room, no globals)
- [x] Idiomatic `socket.on(...)` handlers with input validation
- [x] Metadata via **YouTube Data API v3** instead of `ytdl-core`; reject invalid or too-long videos
- [x] Persistence: **CouchDB** for accounts and sessions
- [x] Tests for queue, link parsing and the socket API (vitest)
- [ ] Lint + formatter, CI running tests on push

### M1 — Sync that feels good *(done criterion: "syncs nicely")*
- [x] Server clock = `startedAt` timestamp, not `sec++`
- [x] Clients compensate for latency (server timestamp + RTT/2)
- [x] Drift threshold around 1–2 s; no seeking while `BUFFERING`
- [x] One YouTube player for the session, reused via `loadVideoById`; volume kept between songs
- [x] "Click to join" gate for the browser autoplay policy
- [x] Ads: don't fight the player while it's buffering or in an ad; resync afterwards
- [ ] Ads: show "you're in an ad" in the UI
- [ ] Test with 5 real clients on different networks

### M2 — Identity
- [x] Own username/password accounts in CouchDB (scrypt hashes, unique names via doc id)
- [x] Sessions: random token in an HttpOnly cookie, only its hash stored, 30 days
- [x] Rate-limited login/sign-up, same error and timing for unknown users and wrong passwords
- [x] Origin check against cross-site requests and WebSocket hijacking
- [x] Guests listen only; logged-in users add and skip; queue shows who added what
- [ ] Password change, and an admin way to reset a password
- [ ] Optional email for password reset (needs a mail sender)
- [ ] User profile: avatar, display name separate from login name

### M3 — DJ rotation *(the plug.dj core)*
- [ ] Personal playlists (create, add by URL, reorder, delete)
- [ ] Room waitlist: join or leave, one song per turn, then you go to the back
- [ ] Limits: max song length, waitlist size
- [ ] Current DJ can skip their own song

### M4 — Woot / Meh
- [ ] Woot / Meh buttons, live counts
- [ ] Auto-skip when Meh reaches the threshold *(open question Q1)*
- [ ] DJ points from woots *(open question Q2)*

### M5 — Chat
- [ ] Room chat (text only, no HTML; render with `textContent`)
- [ ] Rate limit per user
- [ ] Moderation: delete message, mute, ban (owner and mods)

### M6 — Rooms
- [ ] Create room (cap per user, *open question Q3*), room URL slug
- [ ] Roles: owner, moderator, user, guest
- [ ] Owner settings: name, description, max song length, "maintenance" mode
- [ ] Room list / lobby with listener counts
- [ ] Empty rooms: persist settings, stop playback

### M7 — Look & feel *(done criterion: "happy with the look")*
- [ ] Responsive layout (desktop and mobile)
- [ ] Audience visualisation (avatars in the room)
- [ ] Room customisation (background, accent colour)
- [ ] Page title, favicon, branding

### M8 — Home-server deployment
- [ ] HTTPS reverse proxy (Caddy) **or** Cloudflare Tunnel. Login cookies must only travel over HTTPS on the internet.
- [ ] Backups of CouchDB (replication to a second CouchDB, or a scheduled dump of the volume)
- [ ] Basic logging and restart-on-crash

### Post-1.0 (explicitly not required for "done")
- In-app YouTube search (100 quota units per search, roughly 100 searches/day on the free quota)
- SoundCloud or other sources
- Leaderboards, levels, cosmetics
- Scaling beyond one server

---

## Open questions

1. **Meh threshold:** auto-skip at more than 50% Meh of active listeners? Is there a minimum number of voters?
2. **Points:** do woots give DJ points, or is that post-1.0?
3. **Room cap:** how many rooms per user (1? 3?), and is there a global cap on your home server?
4. **Is M6 (multiple rooms) needed for "done"?** The definition of done only requires *one room with a few people*. Multiple rooms could be post-1.0.
