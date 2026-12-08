<script lang="ts">
  import { authDialog, login, register } from "./auth.svelte";

  let dialog: HTMLDialogElement;
  let username = $state("");
  let password = $state("");
  let busy = $state(false);
  let error = $state<string | null>(null);

  const isLogin = $derived(authDialog.mode === "login");

  $effect(() => {
    if (authDialog.open && !dialog.open) {
      error = null;
      password = "";
      dialog.showModal();
    } else if (!authDialog.open && dialog.open) {
      dialog.close();
    }
  });

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = null;
    const creds = { username: username.trim(), password };
    error = isLogin ? await login(creds) : await register(creds);
    busy = false;
    if (!error) {
      password = "";
      authDialog.open = false;
    }
  }

  function switchMode(): void {
    authDialog.mode = isLogin ? "register" : "login";
    error = null;
  }
</script>

<dialog bind:this={dialog} onclose={() => (authDialog.open = false)}>
  <form onsubmit={submit}>
    <h2>{isLogin ? "Log in" : "Create an account"}</h2>

    <label>
      Username
      <input
        type="text"
        bind:value={username}
        autocomplete="username"
        required
        minlength="3"
        maxlength="20"
        pattern={isLogin ? undefined : "[A-Za-z0-9][A-Za-z0-9_\\-]+"}
      />
    </label>
    <label>
      Password
      <input
        type="password"
        bind:value={password}
        autocomplete={isLogin ? "current-password" : "new-password"}
        required
        minlength={isLogin ? undefined : 8}
        maxlength="128"
      />
    </label>
    {#if !isLogin}
      <p class="hint muted">
        3–20 letters, numbers, _ or -, starting with a letter or number. At least 8 characters
        for the password. There's no password
        reset yet, so pick one you'll remember.
      </p>
    {/if}

    {#if error}
      <p class="error" role="alert">{error}</p>
    {/if}

    <div class="actions">
      <button type="button" class="ghost" onclick={() => (authDialog.open = false)}>Cancel</button>
      <button type="submit" disabled={busy}>
        {busy ? "…" : isLogin ? "Log in" : "Sign up"}
      </button>
    </div>

    <p class="switch muted">
      {isLogin ? "No account yet?" : "Already have one?"}
      <button type="button" class="link" onclick={switchMode}>
        {isLogin ? "Sign up" : "Log in"}
      </button>
    </p>
  </form>
</dialog>

<style>
  dialog {
    width: min(360px, calc(100vw - 2rem));
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.6);
  }
  form {
    display: grid;
    gap: 0.9rem;
    padding: 1.5rem;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  label {
    display: grid;
    gap: 0.35rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .hint {
    margin: 0;
    font-size: 0.8rem;
  }
  .error {
    margin: 0;
    color: var(--warn);
    font-size: 0.9rem;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .switch {
    margin: 0;
    font-size: 0.85rem;
    text-align: center;
  }
  .link {
    background: none;
    padding: 0;
    color: var(--accent);
    font-weight: 600;
  }
</style>
