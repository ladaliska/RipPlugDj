<script lang="ts">
  import AddSong from "./lib/AddSong.svelte";
  import { auth, loadMe, logout, openAuth } from "./lib/auth.svelte";
  import AuthDialog from "./lib/AuthDialog.svelte";
  import { formatDuration } from "./lib/format";
  import Player from "./lib/Player.svelte";
  import Queue from "./lib/Queue.svelte";
  import { expectedPosition, room, skip } from "./lib/room.svelte";

  // Browsers block autoplay with sound until the user interacts with the page.
  let joined = $state(false);
  let volume = $state(Number(localStorage.getItem("volume") ?? 50));
  let position = $state(0);

  const nowPlaying = $derived(room.state?.nowPlaying ?? null);
  const progress = $derived(nowPlaying ? Math.min(1, position / nowPlaying.song.duration) : 0);

  $effect(() => localStorage.setItem("volume", String(volume)));
  void loadMe();

  $effect(() => {
    const tick = setInterval(() => (position = expectedPosition()), 500);
    return () => clearInterval(tick);
  });
</script>

<header>
  <h1>Rip<span>Plug</span>Dj</h1>
  <div class="right">
    <div class="status">
      <span class="dot" class:online={room.connected}></span>
      {#if room.connected}
        {room.state?.listeners ?? 0} listening
      {:else}
        reconnecting…
      {/if}
    </div>
    {#if auth.ready}
      {#if auth.user}
        <span class="me">{auth.user.username}</span>
        <button class="ghost small" onclick={logout}>Log out</button>
      {:else}
        <button class="ghost small" onclick={() => openAuth("login")}>Log in</button>
        <button class="small" onclick={() => openAuth("register")}>Sign up</button>
      {/if}
    {/if}
  </div>
</header>
<AuthDialog />

<main>
  <section class="stage">
    {#if joined}
      <Player {volume} />
    {:else}
      <button class="join" onclick={() => (joined = true)}>
        <span class="big">▶</span>
        Tune in
      </button>
    {/if}

    <div class="card now">
      {#if nowPlaying}
        <div class="meta">
          <div class="label">Now playing</div>
          <div class="title" title={nowPlaying.song.title}>{nowPlaying.song.title}</div>
          <div class="muted by">added by {nowPlaying.song.addedBy}</div>
        </div>
        <div class="progress" aria-hidden="true">
          <div class="bar" style:transform="scaleX({progress})"></div>
        </div>
        <div class="controls">
          <span class="muted time">
            {formatDuration(position)} / {formatDuration(nowPlaying.song.duration)}
          </span>
          <label class="volume">
            <span aria-hidden="true">🔊</span>
            <input type="range" min="0" max="100" bind:value={volume} aria-label="Volume" />
          </label>
          {#if auth.user}
            <button class="ghost" onclick={() => skip(nowPlaying.song.entryId)}>Skip</button>
          {/if}
        </div>
      {:else}
        <div class="muted">Nothing playing right now.</div>
      {/if}
    </div>
  </section>

  <aside class="card side">
    <AddSong />
    <hr />
    <Queue queue={room.state?.queue ?? []} />
  </aside>
</main>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.5rem;
    border-bottom: 1px solid var(--border);
  }
  h1 {
    margin: 0;
    font-size: 1.3rem;
    letter-spacing: -0.02em;
  }
  h1 span {
    color: var(--accent);
  }
  .right {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .me {
    font-weight: 600;
  }
  .small {
    padding: 0.35rem 0.8rem;
    font-size: 0.85rem;
  }
  .by {
    font-size: 0.85rem;
    margin-top: 0.15rem;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .dot {
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    background: var(--warn);
  }
  .dot.online {
    background: var(--ok);
  }
  .small {
    white-space: nowrap;
  }
  @media (max-width: 520px) {
    header {
      padding: 0.75rem 1rem;
    }
    .status {
      display: none;
    }
  }

  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    gap: 1.5rem;
    padding: 1.5rem;
    max-width: 1400px;
    margin: 0 auto;
    align-items: start;
  }
  @media (max-width: 900px) {
    main {
      grid-template-columns: minmax(0, 1fr);
      padding: 1rem;
    }
  }

  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  .join {
    aspect-ratio: 16 / 9;
    display: grid;
    place-content: center;
    gap: 0.5rem;
    font-size: 1.2rem;
    border-radius: var(--radius);
    background: radial-gradient(circle at center, #2a1840, #000 70%);
  }
  .join:hover {
    background: radial-gradient(circle at center, #3a2058, #000 70%);
  }
  .big {
    font-size: 3rem;
    color: var(--accent);
  }

  .now {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }
  .label {
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--accent);
  }
  .title {
    font-size: 1.1rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .progress {
    height: 4px;
    background: var(--surface-2);
    border-radius: 2px;
    overflow: hidden;
  }
  .bar {
    height: 100%;
    background: var(--accent);
    transform-origin: left;
    transition: transform 0.5s linear;
  }
  .controls {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .time {
    font-variant-numeric: tabular-nums;
    font-size: 0.85rem;
  }
  .volume {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-left: auto;
  }
  .volume input {
    width: 110px;
  }

  .side {
    min-width: 0;
    position: sticky;
    top: 1rem;
  }
  hr {
    border: 0;
    border-top: 1px solid var(--border);
    margin: 1rem 0;
  }
</style>
