import nano, { type DocumentScope, type ServerScope } from "nano";

export interface UserRecord {
  /** Lower-cased username; unique. */
  id: string;
  /** As typed at sign-up, for display. */
  username: string;
  passwordHash: string;
  createdAt: number;
}

export interface SessionRecord {
  /** SHA-256 of the session token. The token itself is never stored. */
  id: string;
  userId: string;
  expiresAt: number;
}

export class UsernameTakenError extends Error {
  constructor() {
    super("That username is taken.");
  }
}

export interface Store {
  /** Throws UsernameTakenError if the id exists. Must be race-free. */
  createUser(user: UserRecord): Promise<void>;
  findUser(id: string): Promise<UserRecord | null>;
  createSession(session: SessionRecord): Promise<void>;
  findSession(id: string): Promise<SessionRecord | null>;
  deleteSession(id: string): Promise<void>;
  deleteExpiredSessions(now: number): Promise<number>;
}

/** Keeps everything in memory. For tests and for running without CouchDB. */
export function memoryStore(): Store {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  return {
    async createUser(user) {
      if (users.has(user.id)) throw new UsernameTakenError();
      users.set(user.id, { ...user });
    },
    async findUser(id) {
      const u = users.get(id);
      return u ? { ...u } : null;
    },
    async createSession(session) {
      sessions.set(session.id, { ...session });
    },
    async findSession(id) {
      const s = sessions.get(id);
      return s ? { ...s } : null;
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async deleteExpiredSessions(now) {
      let n = 0;
      for (const [id, s] of sessions) if (s.expiresAt <= now && sessions.delete(id)) n++;
      return n;
    },
  };
}

interface UserDoc {
  _id: string;
  _rev?: string;
  username: string;
  passwordHash: string;
  createdAt: number;
}

interface SessionDoc {
  _id: string;
  _rev?: string;
  userId: string;
  expiresAt: number;
}

export interface CouchOptions {
  url: string;
  user: string;
  password: string;
  /** Database names are `${prefix}users` and `${prefix}sessions`. */
  prefix?: string;
}

/**
 * CouchDB-backed store. Usernames are unique because the user's id is the
 * document `_id`: a second insert of the same id gets a 409 conflict, so two
 * people can't register the same name at once.
 */
export async function couchStore(options: CouchOptions): Promise<Store> {
  const { url, user, password, prefix = "ripplugdj_" } = options;
  const authUrl = new URL(url);
  authUrl.username = encodeURIComponent(user);
  authUrl.password = encodeURIComponent(password);
  const couch: ServerScope = nano({ url: authUrl.toString() });

  await ensureDb(couch, "_users"); // CouchDB logs errors forever if this system db is missing
  const users: DocumentScope<UserDoc> = couch.use(await ensureDb(couch, `${prefix}users`));
  const sessions: DocumentScope<SessionDoc> = couch.use(await ensureDb(couch, `${prefix}sessions`));
  await sessions.createIndex({ index: { fields: ["expiresAt"] }, name: "by-expiry" });

  return {
    async createUser(u) {
      try {
        await users.insert({ _id: u.id, username: u.username, passwordHash: u.passwordHash, createdAt: u.createdAt });
      } catch (err) {
        if (statusOf(err) === 409) throw new UsernameTakenError();
        throw err;
      }
    },
    async findUser(id) {
      const doc = await getOrNull(users, id);
      return doc
        ? { id: doc._id, username: doc.username, passwordHash: doc.passwordHash, createdAt: doc.createdAt }
        : null;
    },
    async createSession(s) {
      await sessions.insert({ _id: s.id, userId: s.userId, expiresAt: s.expiresAt });
    },
    async findSession(id) {
      const doc = await getOrNull(sessions, id);
      return doc ? { id: doc._id, userId: doc.userId, expiresAt: doc.expiresAt } : null;
    },
    async deleteSession(id) {
      const doc = await getOrNull(sessions, id);
      if (!doc?._rev) return;
      try {
        await sessions.destroy(id, doc._rev);
      } catch (err) {
        if (statusOf(err) !== 404 && statusOf(err) !== 409) throw err;
      }
    },
    async deleteExpiredSessions(now) {
      const { docs } = await sessions.find({
        selector: { expiresAt: { $lte: now } },
        fields: ["_id", "_rev"],
        limit: 1000,
      });
      if (docs.length === 0) return 0;
      await sessions.bulk({ docs: docs.map((d) => ({ _id: d._id, _rev: d._rev, _deleted: true }) as never) });
      return docs.length;
    },
  };
}

async function ensureDb(couch: ServerScope, name: string): Promise<string> {
  try {
    await couch.db.create(name);
  } catch (err) {
    if (statusOf(err) !== 412) throw err; // 412 = already exists
  }
  return name;
}

async function getOrNull<T extends object>(db: DocumentScope<T>, id: string) {
  try {
    return await db.get(id);
  } catch (err) {
    if (statusOf(err) === 404) return null;
    throw err;
  }
}

function statusOf(err: unknown): number | undefined {
  return (err as { statusCode?: number } | null)?.statusCode;
}
