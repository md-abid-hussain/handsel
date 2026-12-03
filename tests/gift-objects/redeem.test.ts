import { describe, expect, it } from "vitest";
import { createRedeemer } from "../../src/gift/objects/logic/redeem";
import { requestRedeem } from "../../src/gift/objects/logic/server";
import { fakeFetch } from "./fakeFetch";

const state = (redeemed: Record<string, number[]>) => ({ redeemed, unlocked: [] });

describe("requestRedeem", () => {
  it("posts the coupon and reads back the gift's state", async () => {
    const f = fakeFetch({ status: 200, body: state({ coup1: [0, 2] }) });
    const result = await requestRedeem(f.fetch, "gift9", "coup1", 2);
    expect(f.calls[0]).toEqual({ url: "/api/gifts/gift9/redeem", method: "POST", body: { objectId: "coup1", index: 2 } });
    expect(result).toEqual({ ok: true, state: state({ coup1: [0, 2] }) });
  });

  it("turns failures into reasons", async () => {
    const f = fakeFetch("offline", { status: 500 }, { status: 404 }, { status: 423 }, { status: 200, body: { odd: 1 } });
    const reasons = [];
    for (let i = 0; i < 5; i++) {
      const r = await requestRedeem(f.fetch, "g", "c", 0);
      reasons.push(r.ok ? "ok" : r.reason);
    }
    expect(reasons).toEqual(["offline", "server", "not_found", "locked", "server"]);
  });
});

describe("requestRedeem on a gift limited to a few browsers", () => {
  it("says which browser is asking, and reads a refusal when every place is taken", async () => {
    const f = fakeFetch({ status: 403, body: { error: "limit_reached" } });
    const result = await requestRedeem(f.fetch, "g", "c", 1, {
      "X-Tear-Here-Client": "browser-0123456789abcdef",
      Authorization: "Bearer sender-key-0123456789",
    });
    expect(f.headers[0]?.["X-Tear-Here-Client"]).toBe("browser-0123456789abcdef");
    expect(f.headers[0]?.Authorization).toBe("Bearer sender-key-0123456789");
    expect(result).toEqual({ ok: false, reason: "limit_reached" });
  });

  it("puts the coupon back and says why", async () => {
    const f = fakeFetch({ status: 403, body: { error: "limit_reached" } });
    const r = createRedeemer({ fetch: f.fetch, giftId: "g", objectId: "c", confirmed: [], asker: () => ({ "X-Tear-Here-Client": "browser-0123456789abcdef" }) });
    expect(await r.redeem(0)).toBe(false);
    expect(r.get()).toEqual({ redeemed: [], pending: [], failed: { index: 0, reason: "limit_reached" } });
  });
});

describe("createRedeemer", () => {
  it("starts from what the gift's state already says", () => {
    const r = createRedeemer({ fetch: fakeFetch().fetch, giftId: "g", objectId: "c", confirmed: [2, 0] });
    expect(r.get().redeemed).toEqual([0, 2]);
  });

  it("shows a coupon redeemed at once, then confirms it and reports it", async () => {
    let release!: (r: Response) => void;
    const reply = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const confirmed: number[] = [];
    const r = createRedeemer({ fetch: () => reply, giftId: "g", objectId: "c", confirmed: [], onConfirmed: (i) => confirmed.push(i) });
    const done = r.redeem(1);
    expect(r.get().redeemed).toEqual([1]);
    expect(r.get().pending).toEqual([1]);
    expect(confirmed).toEqual([]);
    release(new Response(JSON.stringify(state({ c: [0, 1] })), { status: 200 }));
    expect(await done).toBe(true);
    // The server also knew of coupon 0, redeemed on another device.
    expect(r.get()).toEqual({ redeemed: [0, 1], pending: [], failed: null });
    expect(confirmed).toEqual([1]);
  });

  it("rolls back with a reason when the server cannot be reached", async () => {
    const f = fakeFetch("offline");
    const confirmed: number[] = [];
    const r = createRedeemer({ fetch: f.fetch, giftId: "g", objectId: "c", confirmed: [0], onConfirmed: (i) => confirmed.push(i) });
    expect(await r.redeem(2)).toBe(false);
    expect(r.get()).toEqual({ redeemed: [0], pending: [], failed: { index: 2, reason: "offline" } });
    expect(confirmed).toEqual([]);
  });

  it("clears the failure on the next try and succeeds", async () => {
    const f = fakeFetch({ status: 500 }, { status: 200, body: state({ c: [2] }) });
    const r = createRedeemer({ fetch: f.fetch, giftId: "g", objectId: "c", confirmed: [] });
    await r.redeem(2);
    expect(r.get().failed?.reason).toBe("server");
    const second = r.redeem(2);
    expect(r.get().failed).toBeNull();
    expect(await second).toBe(true);
    expect(r.get().redeemed).toEqual([2]);
  });

  it("never asks twice for the same coupon", async () => {
    const f = fakeFetch({ status: 200, body: state({ c: [1] }) });
    const r = createRedeemer({ fetch: f.fetch, giftId: "g", objectId: "c", confirmed: [3] });
    expect(await r.redeem(3)).toBe(true);
    const a = r.redeem(1);
    const b = r.redeem(1);
    expect(await b).toBe(false);
    expect(await a).toBe(true);
    expect(f.calls.length).toBe(1);
  });

  it("rolling one back keeps the others", async () => {
    const f = fakeFetch({ status: 200, body: state({ c: [0] }) }, "offline");
    const r = createRedeemer({ fetch: f.fetch, giftId: "g", objectId: "c", confirmed: [] });
    await Promise.all([r.redeem(0), r.redeem(1)]);
    expect(r.get().redeemed).toEqual([0]);
    expect(r.get().failed).toEqual({ index: 1, reason: "offline" });
  });

  it("takes in newer state from elsewhere, and never un-redeems", () => {
    const r = createRedeemer({ fetch: fakeFetch().fetch, giftId: "g", objectId: "c", confirmed: [0] });
    const before = r.get();
    r.sync([0]);
    expect(r.get()).toBe(before);
    r.sync([3]);
    expect(r.get().redeemed).toEqual([0, 3]);
  });
});
