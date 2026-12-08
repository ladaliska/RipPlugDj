import { describe, expect, it } from "vitest";
import { memoryStore } from "../store.js";
import { Auth, AuthError, RateLimiter } from "./auth.js";
import { hashPassword, verifyPassword } from "./passwords.js";

describe("passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("Auth", () => {
  const make = (ttl?: number) => new Auth(memoryStore(), ttl);

  it("registers, then logs in case-insensitively", async () => {
    const auth = make();
    const reg = await auth.register("Lada_01", "hunter22hunter");
    expect(reg.user).toEqual({ id: "lada_01", username: "Lada_01" });
    expect(await auth.userForToken(reg.token)).toEqual(reg.user);

    const login = await auth.login("LADA_01", "hunter22hunter");
    expect(login.user.username).toBe("Lada_01");
    expect(login.token).not.toBe(reg.token);
  });

  it("refuses taken names regardless of case", async () => {
    const auth = make();
    await auth.register("Lada", "password123");
    await expect(auth.register("lada", "password123")).rejects.toMatchObject({ status: 409 });
  });

  it.each([
    ["ab", "password123", /3–20/],
    ["has space", "password123", /3–20/],
    ["a".repeat(21), "password123", /3–20/],
    ["_lada", "password123", /starting with a letter/],
    ["-lada", "password123", /starting with a letter/],
    ["okname", "short", /at least 8/],
    ["okname", "x".repeat(129), /at most 128/],
    [42, "password123", /3–20/],
  ])("rejects bad sign-up %s / %s", async (username, password, message) => {
    await expect(make().register(username, password)).rejects.toThrow(message);
  });

  it("gives the same error for a wrong password and an unknown user", async () => {
    const auth = make();
    await auth.register("lada", "password123");
    const wrong = await auth.login("lada", "nope-nope").catch((e: AuthError) => e);
    const unknown = await auth.login("ghost", "nope-nope").catch((e: AuthError) => e);
    expect(wrong).toBeInstanceOf(AuthError);
    expect((wrong as AuthError).message).toBe((unknown as AuthError).message);
    expect((wrong as AuthError).status).toBe(401);
  });

  it("stores session ids CouchDB accepts (regression: ~1 in 64 started with '_')", async () => {
    const ids: string[] = [];
    const store = memoryStore();
    const create = store.createSession.bind(store);
    store.createSession = async (s) => {
      ids.push(s.id);
      return create(s);
    };
    const auth = new Auth(store);
    await auth.register("lada", "password123");
    for (let i = 0; i < 300; i++) await auth.login("lada", "password123");
    expect(ids.every((id) => /^[0-9a-f]{64}$/.test(id))).toBe(true);
  }, 120_000);

  it("logs out and expires sessions", async () => {
    const auth = make();
    const { token } = await auth.register("lada", "password123");
    await auth.logout(token);
    expect(await auth.userForToken(token)).toBeNull();

    const short = make(-1); // already expired
    const s = await short.register("lada", "password123");
    expect(await short.userForToken(s.token)).toBeNull();
    expect(await short.userForToken(undefined)).toBeNull();
    expect(await short.userForToken("x".repeat(500))).toBeNull();
  });
});

describe("RateLimiter", () => {
  it("allows `limit` hits per window per key", () => {
    const rl = new RateLimiter(2, 1000);
    expect([rl.hit("a", 0), rl.hit("a", 1), rl.hit("a", 2)]).toEqual([true, true, false]);
    expect(rl.hit("b", 2)).toBe(true);
    expect(rl.hit("a", 1000)).toBe(true);
  });
});
