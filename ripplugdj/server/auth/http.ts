import express, { type Request, type Response, type Router } from "express";
import type { ApiError, MeResponse } from "../../shared/protocol.js";
import { Auth, AuthError, RateLimiter, type Session } from "./auth.js";

export const SESSION_COOKIE = "rpd_session";

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header?.split(";") ?? []) {
    const eq = part.indexOf("=");
    if (eq < 1) continue;
    const key = part.slice(0, eq).trim();
    try {
      out[key] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // malformed value: ignore that cookie
    }
  }
  return out;
}

/**
 * Browsers always send Origin on cross-site POSTs and WebSocket handshakes.
 * Requiring it to match our own host blocks other sites from acting as a
 * logged-in user (CSRF / cross-site WebSocket hijacking).
 */
export function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // not a browser cross-site request
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function sessionToken(req: { headers: { cookie?: string } }): string | undefined {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE];
}

export interface AuthRouterOptions {
  /** Max sign-ups per IP per hour. */
  registerLimit?: number;
  /** Max login attempts per IP and per username per 15 minutes. */
  loginLimit?: number;
}

export function authRouter(auth: Auth, options: AuthRouterOptions = {}): Router {
  const registerByIp = new RateLimiter(options.registerLimit ?? 5, 60 * 60 * 1000);
  const loginByIp = new RateLimiter(options.loginLimit ?? 10, 15 * 60 * 1000);
  const loginByName = new RateLimiter(options.loginLimit ?? 10, 15 * 60 * 1000);

  const router = express.Router();
  router.use(express.json({ limit: "4kb" }));

  router.use((req, res, next) => {
    if (req.method !== "GET" && !sameOrigin(req.headers.origin, req.headers.host)) {
      return sendError(res, new AuthError("Cross-site request refused.", 403));
    }
    next();
  });

  router.get("/api/me", async (req, res) => {
    const body: MeResponse = { user: await auth.userForToken(sessionToken(req)) };
    res.set("Cache-Control", "no-store").json(body);
  });

  router.post("/api/register", async (req, res) => {
    if (!registerByIp.hit(req.ip ?? "?")) {
      return sendError(res, new AuthError("Too many sign-ups from here. Try again later.", 429));
    }
    await respondWithSession(req, res, () => auth.register(req.body?.username, req.body?.password));
  });

  router.post("/api/login", async (req, res) => {
    const name = String(req.body?.username ?? "").toLowerCase();
    if (!loginByIp.hit(req.ip ?? "?") || !loginByName.hit(name)) {
      return sendError(res, new AuthError("Too many attempts. Wait a few minutes.", 429));
    }
    await respondWithSession(req, res, () => auth.login(req.body?.username, req.body?.password));
  });

  router.post("/api/logout", async (req, res) => {
    const token = sessionToken(req);
    if (token) await auth.logout(token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    const body: MeResponse = { user: null };
    res.json(body);
  });

  return router;
}

async function respondWithSession(req: Request, res: Response, start: () => Promise<Session>) {
  let session: Session;
  try {
    session = await start();
  } catch (err) {
    return sendError(res, err);
  }
  res.cookie(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure,
    path: "/",
    expires: new Date(session.expiresAt),
  });
  const body: MeResponse = { user: session.user };
  res.json(body);
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    res.status(err.status).json({ error: err.message } satisfies ApiError);
    return;
  }
  console.error("auth error:", err);
  res.status(500).json({ error: "Something went wrong. Try again." } satisfies ApiError);
}
