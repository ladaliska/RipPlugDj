import type { ApiError, Credentials, MeResponse, PublicUser } from "../../../shared/protocol.js";
import { reconnect } from "./room.svelte";

export const auth = $state({
  user: null as PublicUser | null,
  /** False until we've asked the server who we are. */
  ready: false,
});

export const authDialog = $state({
  open: false,
  mode: "login" as "login" | "register",
});

export function openAuth(mode: "login" | "register"): void {
  authDialog.mode = mode;
  authDialog.open = true;
}

async function call(path: string, body?: Credentials): Promise<MeResponse | ApiError> {
  try {
    const res = await fetch(path, {
      method: body || path.endsWith("logout") ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.headers.get("content-type")?.includes("application/json")) {
      return { error: `The server answered ${res.status} instead of the login API. Is it running?` };
    }
    return (await res.json()) as MeResponse | ApiError;
  } catch {
    return { error: "Can't reach the server." };
  }
}

function apply(result: MeResponse | ApiError): string | null {
  if ("error" in result) return result.error;
  const changed = result.user?.id !== auth.user?.id;
  auth.user = result.user;
  if (changed) reconnect();
  return null;
}

export async function loadMe(): Promise<void> {
  const result = await call("/api/me");
  if ("user" in result) auth.user = result.user;
  auth.ready = true;
}

/** Returns an error message, or null on success. */
export async function login(credentials: Credentials): Promise<string | null> {
  return apply(await call("/api/login", credentials));
}

export async function register(credentials: Credentials): Promise<string | null> {
  return apply(await call("/api/register", credentials));
}

export async function logout(): Promise<void> {
  apply(await call("/api/logout"));
}
