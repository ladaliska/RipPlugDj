<script lang="ts">
  import type { QueuedSong } from "../../../shared/protocol.js";
  import { formatDuration } from "./format";

  let { queue }: { queue: QueuedSong[] } = $props();

  const total = $derived(queue.reduce((sum, s) => sum + s.duration, 0));
</script>

<div class="head">
  <h2>Up next</h2>
  {#if queue.length}
    <span class="muted">{queue.length} · {formatDuration(total)}</span>
  {/if}
</div>

{#if queue.length === 0}
  <p class="muted empty">The queue is empty.</p>
{:else}
  <ol>
    {#each queue as song, i (song.entryId)}
      <li>
        <span class="pos">{i + 1}</span>
        {#if song.thumbnail}
          <img src={song.thumbnail} alt="" loading="lazy" />
        {:else}
          <span class="thumb"></span>
        {/if}
        <span class="text">
          <span class="title" title={song.title}>{song.title}</span>
          <span class="muted by">{song.addedBy}</span>
        </span>
        <span class="muted">{formatDuration(song.duration)}</span>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 0.75rem;
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  .empty {
    margin: 0;
  }
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  li {
    display: grid;
    grid-template-columns: 1.5rem 4rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem;
    border-radius: 8px;
    font-size: 0.9rem;
  }
  li:hover {
    background: var(--surface-2);
  }
  .pos {
    color: var(--muted);
    text-align: right;
  }
  img,
  .thumb {
    display: block;
    background: var(--surface-2);
    width: 4rem;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    border-radius: 4px;
  }
  .text {
    display: grid;
    min-width: 0;
  }
  .by {
    font-size: 0.75rem;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
