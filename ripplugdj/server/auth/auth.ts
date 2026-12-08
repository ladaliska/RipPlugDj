import { createHash, randomBytes } from "node:crypto";
import type { PublicUser } from "../../shared/protocol.js";
import { UsernameTakenError, type Store, type UserRecord } from "../store.js";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./passwords.js";

/** Must start with a letter or digit: CouchDB refuses document ids that start with "_". */
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** An error whose message is safe to show to the user. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export interface Session {
  user: PublicUser;
  token: string;
  expiresAt: number;
}

const toPublic = (u: UserRecord): PublicUser => ({ id: u.id, username: u.username });
// Hex, not base64url: base64url can start with "_", and CouchDB refuses
// document ids that do (about 1 in 64 sessions failed to save).
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export class Auth {
  constructor(
    private readonly store: Store,
    private readonly ttlMs = SESSION_TTL_MS,
  ) {}

  async register(username: unknown, password: unknown): Promise<Session> {
    if (typeof username !== "string" || !USERNAME_PATTERN.test(username)) {
      throw new AuthError("Usernames are 3–20 letters, numbers, _ or -, starting with a letter or number.");
    }
    if (typeof password !== "string" || password.length < PASSWORD_MIN) {
      throw new AuthError(`Passwords need at least ${PASSWORD_MIN} characters.`);
    }
    if (password.length > PASSWORD_MAX) {
      throw new AuthError(`Passwords can be at most ${PASSWORD_MAX} characters.`);
    }

    const user: UserRecord = {
      id: username.toLowerCase(),
      username,
      passwordHash: await hashPassword(password),
      createdAt: Date.now(),
    };
    try {
      await this.store.createUser(user);
    } catch (err) {
      if (err instanceof UsernameTakenError) throw new AuthError(err.message, 409);
      throw err;
    }
    return this.startSession(user);
  }

  async login(username: unknown, password: unknown): Promise<Session> {
    const fail = new AuthError("Wrong username or password.", 401);
    if (typeof username !== "string" || typeof password !== "string") throw fail;
    if (username.length > 64 || password.length > PASSWORD_MAX) throw fail;

    const user = await this.store.findUser(username.toLowerCase());
    // Hash even when the user doesn't exist, so timing doesn't reveal which usernames are real.
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw fail;
    return this.startSession(user);
  }

  async logout(token: string): Promise<void> {
    await this.store.deleteSession(hashToken(token));
  }

  async userForToken(token: string | undefined): Promise<PublicUser | null> {
    if (!token || token.length > 100) return null;
    const session = await this.store.findSession(hashToken(token));
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      await this.store.deleteSession(session.id);
      return null;
    }
    const user = await this.store.findUser(session.userId);
    return user ? toPublic(user) : null;
  }

  async cleanup(): Promise<number> {
    return this.store.deleteExpiredSessions(Date.now());
  }

  private async startSession(user: UserRecord): Promise<Session> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + this.ttlMs;
    await this.store.createSession({ id: hashToken(token), userId: user.id, expiresAt });
    return { user: toPublic(user), token, expiresAt };
  }
}

/** Fixed-window counter: at most `limit` hits per key per `windowMs`. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Records a hit; returns false if the key is over the limit. */
  hit(key: string, now = Date.now()): boolean {
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (this.hits.size > 10_000) this.prune(now);
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.limit;
  }

  private prune(now: number): void {
    for (const [key, e] of this.hits) if (e.resetAt <= now) this.hits.delete(key);
  }
}
