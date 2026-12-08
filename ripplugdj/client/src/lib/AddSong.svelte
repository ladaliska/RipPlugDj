<script lang="ts">
  import { auth, openAuth } from "./auth.svelte";
  import { addSong } from "./room.svelte";

  let url = $state("");
  let busy = $state(false);
  let message = $state<{ kind: "ok" | "error"; text: string } | null>(null);

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!url.trim() || busy) return;
    busy = true;
    message = null;
    const result = await addSong(url);
    busy = false;
    if (result.ok) {
      message = { kind: "ok", text: `Added “${result.song.title}”` };
      url = "";
    } else {
      message = { kind: "error", text: result.error };
    }
  }
</script>

{#if !auth.user}
  <div class="guest">
    <p class="muted">You're listening as a guest.</p>
    <button onclick={() => openAuth("login")}>Log in to add songs</button>
  </div>
{:else}
<form onsubmit={submit}>
  <input
    type="text"
    bind:value={url}
    placeholder="Paste a YouTube link…"
    aria-label="YouTube link"
    autocomplete="off"
  />
  <button type="submit" disabled={busy || !url.trim()}>{busy ? "Adding…" : "Add"}</button>
</form>
{#if message}
  <p class="message {message.kind}" role="status">{message.text}</p>
{/if}
{/if}

<style>
  .guest {
    display: grid;
    gap: 0.6rem;
  }
  .guest p {
    margin: 0;
    font-size: 0.9rem;
  }
  form {
    display: flex;
    gap: 0.5rem;
  }
  input {
    flex: 1;
    min-width: 0;
  }
  .message {
    margin: 0.5rem 0 0;
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }
  .ok {
    color: var(--ok);
  }
  .error {
    color: var(--warn);
  }
</style>
