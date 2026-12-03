import { describe, expect, it } from "vitest";
import { createRevealMemory } from "../../src/gift/objects/logic/reveals";
import { requestUnlock } from "../../src/gift/objects/logic/server";
import { createUnlocker, viewFor } from "../../src/gift/objects/logic/unlock";
import { fakeFetch } from "./fakeFetch";

const memory = () => createRevealMemory(() => null);

describe("requestUnlock", () => {
  it("says who is asking: this browser, and the sender's key when this browser made the gift", async () => {
    const f = fakeFetch({ status: 200, body: { code: "A", url: "" } }, { status: 200, body: { code: "A", url: "" } });
    await requestUnlock(f.fetch, "g", "t", undefined, {
      "X-Tear-Here-Client": "browser-0123456789abcdef",
      Authorization: "Bearer sender-key-0123456789",
    });
    await requestUnlock(f.fetch, "g", "t");
    expect(f.headers[0]).toEqual({
      "X-Tear-Here-Client": "browser-0123456789abcdef",
      Authorization: "Bearer sender-key-0123456789",
      "Content-Type": "application/json",
    });
    expect(f.headers[1]).toEqual({ "Content-Type": "application/json" });
  });

  it("looks up who is asking for each request, so a key saved later still counts", async () => {
    const f = fakeFetch({ status: 503 }, { status: 200, body: { code: "A", url: "" } });
    let key = "";
    const u = createUnlocker({
      fetch: f.fetch,
      giftId: "g",
      objectId: "t",
      memory: memory(),
      asker: (): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {}),
    });
    await u.unlock();
    key = "sender-key-0123456789";
    await u.retry();
    expect(f.headers[0]?.Authorization).toBeUndefined();
    expect(f.headers[1]?.Authorization).toBe("Bearer sender-key-0123456789");
  });

  it("tells a gift with every place taken apart from a wrong answer, and does not ask again", async () => {
    const f = fakeFetch({ status: 403, body: { error: "limit_reached" } });
    const result = await requestUnlock(f.fetch, "g", "t", "x", { "X-Tear-Here-Client": "browser-0123456789abcdef" });
    expect(result).toEqual({ ok: false, reason: "limit_reached" });
    expect(viewFor(result)).toEqual({ phase: "closed", reason: "limit_reached" });
    const u = createUnlocker({
      fetch: fakeFetch({ status: 403, body: { error: "limit_reached" } }).fetch,
      giftId: "g",
      objectId: "t",
      memory: memory(),
      asker: () => ({ "X-Tear-Here-Client": "browser-0123456789abcdef" }),
    });
    expect(await u.unlock("x")).toEqual({ phase: "closed", reason: "limit_reached" });
  });

  it("posts the ticket id, and the answer when there is one", async () => {
    const f = fakeFetch({ status: 200, body: { code: "AB-12", url: "" } }, { status: 200, body: { code: "", url: "https://x.example/r" } });
    await requestUnlock(f.fetch, "gift123", "tick1");
    await requestUnlock(f.fetch, "gift123", "tick2", "Biscuit");
    expect(f.calls[0]).toEqual({ url: "/api/gifts/gift123/unlock", method: "POST", body: { objectId: "tick1" } });
    expect(f.calls[1]?.body).toEqual({ objectId: "tick2", answer: "Biscuit" });
  });

  it("reads every refusal the server can give", async () => {
    const f = fakeFetch(
      { status: 403, body: { error: "wrong_answer", triesLeft: 2 } },
      { status: 429, body: { error: "too_many_tries" }, headers: { "Retry-After": "300" } },
      { status: 423, body: { error: "locked" } },
      { status: 404, body: { error: "not_found" } },
      { status: 400, body: { error: "bad_request" } },
      { status: 502, body: "<html>bad gateway</html>" },
      { status: 200, body: { nope: true } },
      "offline",
    );
    const results = [];
    for (let i = 0; i < 8; i++) results.push(await requestUnlock(f.fetch, "g", "t", "x"));
    expect(results).toEqual([
      { ok: false, reason: "wrong_answer", triesLeft: 2 },
      { ok: false, reason: "too_many_tries", retryAfterSeconds: 300 },
      { ok: false, reason: "locked" },
      { ok: false, reason: "not_found" },
      { ok: false, reason: "needs_answer" },
      { ok: false, reason: "server" },
      { ok: false, reason: "server" },
      { ok: false, reason: "offline" },
    ]);
  });
});

describe("viewFor", () => {
  it("maps answers to what the ticket shows", () => {
    expect(viewFor({ ok: true, code: "C", url: "" })).toEqual({ phase: "open", code: "C", url: "" });
    expect(viewFor({ ok: false, reason: "wrong_answer", triesLeft: 0 })).toEqual({ phase: "wrong", triesLeft: 0 });
    expect(viewFor({ ok: false, reason: "too_many_tries", retryAfterSeconds: null })).toEqual({ phase: "wait" });
    expect(viewFor({ ok: false, reason: "locked" })).toEqual({ phase: "closed", reason: "locked" });
    expect(viewFor({ ok: false, reason: "offline" })).toEqual({ phase: "failed", reason: "offline" });
  });
});

describe("createUnlocker", () => {
  it("opens on the right answer, remembers it and reports it once", async () => {
    const mem = memory();
    const opened: unknown[] = [];
    const f = fakeFetch({ status: 200, body: { code: "WNTR-7F12", url: "https://tickets.example/a" } });
    const u = createUnlocker({ fetch: f.fetch, giftId: "g1", objectId: "t1", memory: mem, onOpen: (r) => opened.push(r) });
    const seen: string[] = [];
    u.subscribe(() => seen.push(u.get().phase));
    expect(u.get()).toEqual({ phase: "sealed" });
    await u.unlock("Biscuit");
    expect(seen).toEqual(["asking", "open"]);
    expect(u.get()).toEqual({ phase: "open", code: "WNTR-7F12", url: "https://tickets.example/a" });
    expect(opened).toEqual([{ code: "WNTR-7F12", url: "https://tickets.example/a" }]);
    expect(mem.get("g1", "t1")).toEqual({ code: "WNTR-7F12", url: "https://tickets.example/a" });
    // Once open, no more requests.
    await u.unlock("Biscuit");
    expect(f.calls.length).toBe(1);
  });

  it("starts open, without asking, when this session has already seen it", async () => {
    const mem = memory();
    mem.set("g1", "t1", { code: "SEEN", url: "" });
    const f = fakeFetch();
    const u = createUnlocker({ fetch: f.fetch, giftId: "g1", objectId: "t1", memory: mem });
    expect(u.get()).toEqual({ phase: "open", code: "SEEN", url: "" });
    expect(f.calls.length).toBe(0);
  });

  it("says how many tries are left after a wrong answer, then lets the person try again", async () => {
    const f = fakeFetch({ status: 403, body: { error: "wrong_answer", triesLeft: 4 } }, { status: 200, body: { code: "OK", url: "" } });
    const u = createUnlocker({ fetch: f.fetch, giftId: "g", objectId: "t", memory: memory() });
    await u.unlock("Rex");
    expect(u.get()).toEqual({ phase: "wrong", triesLeft: 4 });
    await u.unlock("Biscuit");
    expect(u.get().phase).toBe("open");
    expect(f.calls.map((c) => (c.body as { answer?: string }).answer)).toEqual(["Rex", "Biscuit"]);
  });

  it("asks the person to wait after too many tries", async () => {
    const f = fakeFetch({ status: 429, body: { error: "too_many_tries" } });
    const u = createUnlocker({ fetch: f.fetch, giftId: "g", objectId: "t", memory: memory() });
    await u.unlock("again");
    expect(u.get()).toEqual({ phase: "wait" });
  });

  it("retries the same request after going offline", async () => {
    const mem = memory();
    const f = fakeFetch("offline", { status: 503 }, { status: 200, body: { code: "BACK", url: "" } });
    const u = createUnlocker({ fetch: f.fetch, giftId: "g", objectId: "t", memory: mem });
    await u.unlock("Biscuit");
    expect(u.get()).toEqual({ phase: "failed", reason: "offline" });
    expect(mem.get("g", "t")).toBeNull();
    await u.retry();
    expect(u.get()).toEqual({ phase: "failed", reason: "server" });
    await u.retry();
    expect(u.get()).toEqual({ phase: "open", code: "BACK", url: "" });
    expect(f.calls.map((c) => c.body)).toEqual([
      { objectId: "t", answer: "Biscuit" },
      { objectId: "t", answer: "Biscuit" },
      { objectId: "t", answer: "Biscuit" },
    ]);
  });

  it("does not send a second request while one is out", async () => {
    let release!: (r: Response) => void;
    const slow = new Promise<Response>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const u = createUnlocker({
      fetch: () => {
        calls += 1;
        return slow;
      },
      giftId: "g",
      objectId: "t",
      memory: memory(),
    });
    const first = u.unlock();
    await u.unlock();
    expect(u.get().phase).toBe("asking");
    expect(calls).toBe(1);
    release(new Response(JSON.stringify({ code: "X", url: "" }), { status: 200 }));
    await first;
    expect(u.get().phase).toBe("open");
  });

  it("gives up for good on a time-locked gift", async () => {
    const f = fakeFetch({ status: 423, body: { error: "locked" } });
    const u = createUnlocker({ fetch: f.fetch, giftId: "g", objectId: "t", memory: memory() });
    await u.unlock();
    expect(u.get()).toEqual({ phase: "closed", reason: "locked" });
  });
});
