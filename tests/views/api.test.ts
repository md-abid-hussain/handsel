import { describe, expect, it } from "vitest";
import { GIFT_API, GIFT_HEADERS } from "../../shared/gift";
import { EMPTY_STATE, askerHeaders, deleteGift, loadGift, type FetchLike } from "../../src/gift/api";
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

describe("who is asking", () => {
  function capture(status: number, body: unknown) {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetch: FetchLike = async (url, init) => {
      seen.push({ url, init });
      return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    };
    return { seen, fetch };
  }
  const headersOf = (init?: RequestInit) => new Headers(init?.headers);

  it("sends this browser's id on every load, and the owner key when it has one", async () => {
    const { seen, fetch } = capture(200, { id: "abcdefghjk", gift: GIFT, createdAt: 5 });
    await loadGift("abcdefghjk", { fetch, clientId: "client-0123456789abcdef", ownerKey: null });
    await loadGift("abcdefghjk", { fetch, clientId: "client-0123456789abcdef", ownerKey: "k".repeat(32) });
    expect(headersOf(seen[0]!.init).get(GIFT_HEADERS.clientId)).toBe("client-0123456789abcdef");
    expect(headersOf(seen[0]!.init).get(GIFT_HEADERS.authorization)).toBeNull();
    expect(headersOf(seen[1]!.init).get(GIFT_HEADERS.authorization)).toBe(`Bearer ${"k".repeat(32)}`);
  });

  it("uses the live room's id for this browser by default", () => {
    const headers = askerHeaders("abcdefghjk", { ownerKey: null });
    expect(headers[GIFT_HEADERS.clientId]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it("reads a gift past its open limit as the wrapped parcel only", async () => {
    const body = { id: "abcdefghjk", limitReached: true, openLimit: 3, to: "Noor", from: "Sam", wrapping: GIFT.wrapping };
    const { fetch } = capture(200, body);
    expect(await loadGift("abcdefghjk", { fetch })).toEqual({
      kind: "limitReached",
      id: "abcdefghjk",
      openLimit: 3,
      to: "Noor",
      from: "Sam",
      wrapping: GIFT.wrapping,
    });
  });
});

describe("deleteGift", () => {
  const answer = (status: number, seen: Array<{ url: string; init?: RequestInit }> = []): FetchLike => async (url, init) => {
    seen.push({ url, init });
    return new Response(status === 204 ? null : JSON.stringify({ error: "x" }), { status });
  };

  it("sends DELETE with the owner key", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    expect(await deleteGift("abcdefghjk", { fetch: answer(204, seen), ownerKey: "k".repeat(32) })).toBe("deleted");
    expect(seen[0]!.url).toBe(GIFT_API.gift("abcdefghjk"));
    expect(seen[0]!.init?.method).toBe("DELETE");
    expect(new Headers(seen[0]!.init?.headers).get(GIFT_HEADERS.authorization)).toBe(`Bearer ${"k".repeat(32)}`);
  });

  it("says plainly how it ended", async () => {
    const key = { ownerKey: "k".repeat(32) };
    expect(await deleteGift("abcdefghjk", { ...key, fetch: answer(404) })).toBe("deleted");
    expect(await deleteGift("abcdefghjk", { ...key, fetch: answer(403) })).toBe("wrong_key");
    expect(await deleteGift("abcdefghjk", { ...key, fetch: answer(429) })).toBe("too_many_tries");
    expect(await deleteGift("abcdefghjk", { ...key, fetch: answer(500) })).toBe("failed");
    const offline: FetchLike = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await deleteGift("abcdefghjk", { ...key, fetch: offline })).toBe("failed");
  });

  it("asks nothing of the server without a key", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    expect(await deleteGift("abcdefghjk", { fetch: answer(204, seen), ownerKey: null })).toBe("wrong_key");
    expect(seen).toEqual([]);
  });
});
