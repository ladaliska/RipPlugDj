<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { expectedPosition, room } from "./room.svelte";
  import { SeekLead } from "./seekLead";
  import { loadYouTubeApi } from "./youtube";

  let { volume }: { volume: number } = $props();

  /** How far a client may drift (seconds) before we seek it back in line. */
  const DRIFT_TOLERANCE = 0.35;
  /** After a seek has settled, leave the player alone this long before judging it again. */
  const SEEK_COOLDOWN_MS = 3000;
  /** How long after playback resumes we measure where the seek actually landed. */
  const SETTLE_MS = 700;
  /** A seek that hasn't resumed by now is stuck behind an ad or a stall: stop waiting for it. */
  const SETTLE_GIVE_UP_MS = 10_000;
  /** Re-seeks allowed in a row right after settling, before falling back to the slow loop. */
  const MAX_QUICK_RETRIES = 2;

  const debug = new URLSearchParams(location.search).has("debug");

  let host: HTMLDivElement;
  let player = $state<YT.Player | null>(null);
  let problem = $state<string | null>(null);
  let loadedEntry: string | null = null;

  const lead = new SeekLead();
  /** A seek/load is in flight and we still want to learn from where it lands. */
  let settling = false;
  let seekAt = 0;
  let settledAt = 0;
  let quickRetries = 0;
  let stats = $state({ drift: 0, lead: lead.value, seeks: 0 });

  const nowPlaying = $derived(room.state?.nowPlaying ?? null);

  onMount(() => {
    let destroyed = false;
    // The API replaces its target element, so give it one Svelte doesn't own.
    const target = document.createElement("div");
    host.append(target);

    loadYouTubeApi()
      .then((api) => {
        if (destroyed) return;
        const p = new api.Player(target, {
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            playsinline: 1,
            rel: 0,
          },
          events: {
            onReady: () => (player = p),
            onStateChange: (e) => {
              if (e.data === YT.PlayerState.PLAYING && settling) setTimeout(settle, SETTLE_MS);
            },
            onError: (e) => {
              problem =
                e.data === 101 || e.data === 150
                  ? "The uploader doesn't allow this video to play here."
                  : "YouTube couldn't play this video.";
            },
          },
        });
      })
      .catch((e: Error) => (problem = e.message));

    const timer = setInterval(check, 1000);
    return () => {
      destroyed = true;
      clearInterval(timer);
      player?.destroy();
    };
  });

  // Load a new video only when the queue entry changes; one player for the whole session.
  $effect(() => {
    if (!player) return;
    const np = nowPlaying;
    const entry = np?.song.entryId ?? null;
    if (entry === loadedEntry) return;
    loadedEntry = entry;
    problem = null;
    quickRetries = 0;
    untrack(() => {
      if (np) {
        startSeek();
        player!.loadVideoById({ videoId: np.song.id, startSeconds: aheadOf(expectedPosition()) });
      } else {
        settling = false;
        player!.stopVideo();
      }
    });
  });

  $effect(() => {
    if (!player) return;
    player.unMute();
    player.setVolume(volume);
  });

  function startSeek(): void {
    settling = true;
    seekAt = performance.now();
    stats.seeks++;
  }

  /** Seek so that, once buffering is done, playback lines up with the room. */
  function aheadOf(expected: number): number {
    return Math.max(0, expected + lead.value);
  }

  function seekToRoom(): void {
    if (!player) return;
    startSeek();
    player.seekTo(aheadOf(expectedPosition()), true);
    player.playVideo();
  }

  function drift(): number {
    return player!.getCurrentTime() - expectedPosition();
  }

  /** Runs shortly after a seek resumed playing: learn from where it landed, retry if still off. */
  function settle(): void {
    if (!player || !nowPlaying || !settling) return;
    if (player.getPlayerState() !== YT.PlayerState.PLAYING) return; // next PLAYING will call us again
    settling = false;
    settledAt = performance.now();

    const d = drift();
    lead.observe(d);
    stats.drift = d;
    stats.lead = lead.value;

    if (Math.abs(d) > DRIFT_TOLERANCE && quickRetries < MAX_QUICK_RETRIES) {
      quickRetries++;
      seekToRoom();
    } else {
      quickRetries = 0;
    }
  }

  /** Slow loop, every second. */
  function check(): void {
    if (!player || !nowPlaying) return;
    const now = performance.now();

    if (settling) {
      if (now - seekAt < SETTLE_GIVE_UP_MS) return;
      settling = false; // ad or stall: don't learn from this one
      settledAt = now;
    }

    const expected = expectedPosition();
    if (expected + lead.value >= nowPlaying.song.duration) return;

    const state = player.getPlayerState();
    if (state === YT.PlayerState.PAUSED || state === YT.PlayerState.CUED) {
      // No pausing in a shared room: jump back to where everyone else is.
      seekToRoom();
    } else if (state === YT.PlayerState.PLAYING) {
      const d = drift();
      stats.drift = d;
      if (Math.abs(d) > DRIFT_TOLERANCE && now - settledAt > SEEK_COOLDOWN_MS) seekToRoom();
    }
    // BUFFERING / UNSTARTED (often an ad): leave it alone, we'll catch up after.
  }
</script>

<div class="screen">
  <div class="video" bind:this={host} class:hidden={!nowPlaying}></div>
  {#if !nowPlaying}
    <div class="idle">
      <span class="big">🎧</span>
      <p>Nothing is playing. Add a song to start the party.</p>
    </div>
  {/if}
  {#if debug && nowPlaying}
    <div class="debug">
      drift {stats.drift >= 0 ? "+" : ""}{stats.drift.toFixed(2)}s · lead {stats.lead.toFixed(2)}s ·
      clock {(room.clockOffset / 1000).toFixed(2)}s · seeks {stats.seeks}
    </div>
  {/if}
  {#if problem && nowPlaying}
    <div class="problem">{problem}</div>
  {/if}
</div>

<style>
  .screen {
    position: relative;
    aspect-ratio: 16 / 9;
    background: #000;
    border-radius: var(--radius);
    overflow: hidden;
  }
  .video,
  .video :global(iframe) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
  }
  /* Hidden but alive, so the player keeps its state between songs. */
  .hidden {
    visibility: hidden;
  }
  .idle {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    color: var(--muted);
    gap: 0.5rem;
  }
  .big {
    font-size: 3rem;
  }
  .debug {
    position: absolute;
    top: 0.5rem;
    left: 0.5rem;
    padding: 0.25rem 0.5rem;
    background: rgb(0 0 0 / 0.75);
    border-radius: 6px;
    font: 0.75rem/1.4 ui-monospace, monospace;
    color: var(--ok);
    pointer-events: none;
  }
  .problem {
    position: absolute;
    inset: auto 0 0 0;
    padding: 0.75rem 1rem;
    background: rgb(0 0 0 / 0.75);
    color: var(--warn);
    font-size: 0.9rem;
  }
</style>
