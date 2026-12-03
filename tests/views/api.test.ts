import { describe, expect, it } from "vitest";
import { GIFT_API } from "../../shared/gift";
import { EMPTY_STATE, loadGift, type FetchLike } from "../../src/gift/api";
import { GIFT } from "./fixtures";

function respond(status: number, body: unknown, seen: string[] = []): FetchLike {
  return async (url) => {
    seen.push(url);
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
}

describe("loadGift", () => {
  it("asks for the gift by id and returns it with its state", async () => {
    const seen: string[] = [];
    const state = { redeemed: { coupons1: [0, 2] }, unlocked: ["ticket1"] };
    const result = await loadGift("abcdefghjk", {
      fetch: respond(200, { id: "abcdefghjk", gift: GIFT, createdAt: 5, state }, seen),
    });
    expect(seen).toEqual([GIFT_API.gift("abcdefghjk")]);
    expect(result).toEqual({ kind: "gift", id: "abcdefghjk", gift: GIFT, createdAt: 5, state });
  });

  it("fills in an empty state when the server sends none", async () => {
    const result = await loadGift("abcdefghjk", { fetch: respond(200, { id: "abcdefghjk", gift: GIFT, createdAt: 5 }) });
    expect(result.kind === "gift" && result.state).toEqual(EMPTY_STATE);
  });

  it("returns the wrapped-parcel details of a time-locked gift", async () => {
    const locked = { id: "abcdefghjk", locked: true, openAt: "2026-12-25T09:00:00.000Z", to: "Noor", from: "Sam", wrapping: GIFT.wrapping };
    const result = await loadGift("abcdefghjk", { fetch: respond(200, locked) });
    expect(result).toEqual({
      kind: "locked",
      id: "abcdefghjk",
      openAt: "2026-12-25T09:00:00.000Z",
      to: "Noor",
      from: "Sam",
      wrapping: GIFT.wrapping,
    });
  });

  it("says missing for a 404, whatever the body", async () => {
    expect(await loadGift("abcdefghjk", { fetch: respond(404, { error: "not_found" }) })).toEqual({ kind: "missing" });
    expect(await loadGift("abcdefghjk", { fetch: respond(404, "<html>") })).toEqual({ kind: "missing" });
  });

  it("says failed for server errors, bad bodies and network errors", async () => {
    expect(await loadGift("abcdefghjk", { fetch: respond(500, { error: "oops" }) })).toEqual({ kind: "failed" });
    expect(await loadGift("abcdefghjk", { fetch: respond(200, "not json") })).toEqual({ kind: "failed" });
    expect(await loadGift("abcdefghjk", { fetch: respond(200, { id: "abcdefghjk", gift: { v: 1 }, createdAt: 1 }) })).toEqual({
      kind: "failed",
    });
    const offline: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await loadGift("abcdefghjk", { fetch: offline })).toEqual({ kind: "failed" });
  });
});
