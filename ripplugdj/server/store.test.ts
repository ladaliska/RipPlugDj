import { randomUUID } from "node:crypto";
import nano from "nano";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { couchStore, memoryStore, UsernameTakenError, type Store } from "./store.js";

/** The same contract, run against every Store implementation. */
function storeContract(name: string, make: () => Promise<Store>, skip = false) {
  describe.skipIf(skip)(name, () => {
    let store: Store;
    beforeAll(async () => {
      store = await make();
    });

    const user = (id: string) => ({ id, username: id.toUpperCase(), passwordHash: "h", createdAt: 1 });

    it("creates and finds users", async () => {
      await store.createUser(user("alice"));
      expect(await store.findUser("alice")).toEqual(user("alice"));
      expect(await store.findUser("nobody")).toBeNull();
    });

    it("refuses a taken username, even when two sign-ups race", async () => {
      await store.createUser(user("bob"));
      await expect(store.createUser(user("bob"))).rejects.toBeInstanceOf(UsernameTakenError);

      const results = await Promise.allSettled([store.createUser(user("carol")), store.createUser(user("carol"))]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });

    it("creates, finds and deletes sessions", async () => {
      await store.createSession({ id: "s1", userId: "alice", expiresAt: 5000 });
      expect(await store.findSession("s1")).toEqual({ id: "s1", userId: "alice", expiresAt: 5000 });
      await store.deleteSession("s1");
      await store.deleteSession("s1"); // deleting twice is fine
      expect(await store.findSession("s1")).toBeNull();
    });

    it("accepts the session ids Auth produces (64 hex chars)", async () => {
      const id = "0".repeat(64);
      await store.createSession({ id, userId: "alice", expiresAt: 5000 });
      expect(await store.findSession(id)).not.toBeNull();
    });

    it("purges only expired sessions", async () => {
      await store.createSession({ id: "old", userId: "alice", expiresAt: 100 });
      await store.createSession({ id: "new", userId: "alice", expiresAt: 10_000 });
      expect(await store.deleteExpiredSessions(1000)).toBeGreaterThanOrEqual(1);
      expect(await store.findSession("old")).toBeNull();
      expect(await store.findSession("new")).not.toBeNull();
    });
  });
}

storeContract("memoryStore", async () => memoryStore());

// Runs only when a CouchDB is available, e.g.
// COUCHDB_TEST_URL=http://localhost:5984 COUCHDB_TEST_USER=admin COUCHDB_TEST_PASSWORD=... npm test
const couchUrl = process.env.COUCHDB_TEST_URL;
const prefix = `test_${randomUUID().slice(0, 8)}_`;
const couchCreds = {
  url: couchUrl ?? "",
  user: process.env.COUCHDB_TEST_USER ?? "admin",
  password: process.env.COUCHDB_TEST_PASSWORD ?? "",
};
storeContract("couchStore", () => couchStore({ ...couchCreds, prefix }), !couchUrl);

afterAll(async () => {
  if (!couchUrl) return;
  const u = new URL(couchUrl);
  u.username = couchCreds.user;
  u.password = couchCreds.password;
  const couch = nano(u.toString());
  for (const db of ["users", "sessions"]) await couch.db.destroy(prefix + db).catch(() => {});
});
