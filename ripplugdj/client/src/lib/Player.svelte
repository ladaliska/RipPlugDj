<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { expectedPosition, room } from "./room.svelte";
  import { SeekLead } from "./seekLead";
  import { loadYouTubeApi } from "./youtube";

  let { volume }: { volume: number } = $props();

  /** How far a client may drift (seconds) before we seek it back in line. */
  const DRIFT_TOLERANCE = 0.75;
  /** After a seek, give the player this long to settle before judging it again. */
  const SEEK_COOLDOWN_MS = 3000;

  let host: HTMLDivElement;
  let player = $state<YT.Player | null>(null);
  let problem = $state<string | null>(null);
  let loadedEntry: string | null = null;
  const lead = new SeekLead();
  let lastSeekAt = 0;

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
              if (e.data !== YT.PlayerState.PLAYING) return;
              // Just started after a load/seek: learn from it, then check right away
              // instead of waiting for the next interval tick.
              if (lead.playing(performance.now()) !== null) {
                lastSeekAt = 0;
                setTimeout(correctDrift, 400);
              }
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

    const timer = setInterval(correctDrift, 1000);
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
    untrack(() => {
      if (np) {
        markSeek();
        player!.loadVideoById({ videoId: np.song.id, startSeconds: aheadOf(expectedPosition()) });
      } else {
        player!.stopVideo();
      }
    });
  });

  $effect(() => {
    if (!player) return;
    player.unMute();
    player.setVolume(volume);
  });

  function markSeek(): void {
    lastSeekAt = performance.now();
    lead.seekStarted(lastSeekAt);
  }

  /** Where to seek so playback starts in step with the room once buffering is done. */
  function aheadOf(expected: number): number {
    return expected + lead.value;
  }

  function correctDrift(): void {
    if (!player || !nowPlaying) return;
    if (performance.now() - lastSeekAt < SEEK_COOLDOWN_MS) return;
    const expected = expectedPosition();
    if (expected + lead.value >= nowPlaying.song.duration) return;

    const state = player.getPlayerState();
    if (state === YT.PlayerState.PAUSED || state === YT.PlayerState.CUED) {
      // No pausing in a shared room: jump back to where everyone else is.
      markSeek();
      player.seekTo(aheadOf(expected), true);
      player.playVideo();
    } else if (state === YT.PlayerState.PLAYING) {
      if (Math.abs(player.getCurrentTime() - expected) > DRIFT_TOLERANCE) {
        markSeek();
        player.seekTo(aheadOf(expected), true);
      }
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
  .problem {
    position: absolute;
    inset: auto 0 0 0;
    padding: 0.75rem 1rem;
    background: rgb(0 0 0 / 0.75);
    color: var(--warn);
    font-size: 0.9rem;
  }
</style>
