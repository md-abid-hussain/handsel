import { describe, expect, it } from "vitest";
import { API } from "../../shared/protocol";
import { GIFT_API } from "../../shared/gift";
import type { FetchLike } from "../../src/gift/api";
import { checkSent, deleteSent } from "../../src/views/sentStatus";
import { GIFT } from "./fixtures";

const ID = "abcdefghjk";

function server(routes: Record<string, { status: number; body?: unknown }>): FetchLike {
  return async (url) => {
    const route = routes[url];
    if (!route) throw new Error(`offline: ${url}`);
    return new Response(route.body === undefined ? "" : JSON.stringify(route.body), {
      status: route.status,
      headers: { "content-type": "application/json" },
    });
  };
}

const loaded = (state = { redeemed: {}, unlocked: [] as string[] }) => ({ status: 200, body: { id: ID, gift: GIFT, createdAt: 1, state } });

describe("checkSent", () => {
  it("says a gift the server no longer has was cleared away", async () => {
    expect(await checkSent(ID, { fetch: server({ [GIFT_API.gift(ID)]: { status: 404 } }) })).toEqual({ kind: "cleared" });
  });

  it("says a time-locked gift is waiting for its time", async () => {
    const locked = { id: ID, locked: true, openAt: "2026-12-25T09:00:00.000Z", to: "Noor", from: "Sam", wrapping: GIFT.wrapping };
    expect(await checkSent(ID, { fetch: server({ [GIFT_API.gift(ID)]: { status: 200, body: locked } }) })).toEqual({
      kind: "locked",
      openAt: "2026-12-25T09:00:00.000Z",
    });
  });

  it("is waiting while the room is still wrapped", async () => {
    const fetch = server({ [GIFT_API.gift(ID)]: loaded(), [API.roomEvents(ID)]: { status: 200, body: { id: ID, phase: "wrapped", events: [] } } });
    expect(await checkSent(ID, { fetch })).toEqual({ kind: "waiting" });
  });

  it("counts notes and reactions once the box is open", async () => {
    const events = [
      { k: "phase", at: 1, phase: "tearing" },
      { k: "phase", at: 2, phase: "open" },
      { k: "react", at: 3, by: "x", kind: "heart" },
      { k: "react", at: 4, by: "x", kind: "heart" },
      { k: "note", at: 5, by: "x", text: "Thank you" },
    ];
    const fetch = server({ [GIFT_API.gift(ID)]: loaded(), [API.roomEvents(ID)]: { status: 200, body: { id: ID, phase: "open", events } } });
    // One person's reaction is one reaction, however often it was pressed.
    expect(await checkSent(ID, { fetch })).toEqual({ kind: "opened", notes: 1, reactions: 1 });
  });

  it("knows it was opened from the stored state when the room's log can't be read", async () => {
    const fetch = server({ [GIFT_API.gift(ID)]: loaded({ redeemed: { coupons1: [0] }, unlocked: [] }) });
    expect(await checkSent(ID, { fetch })).toEqual({ kind: "opened", notes: 0, reactions: 0 });
  });

  it("can't say when the server is away", async () => {
    expect(await checkSent(ID, { fetch: server({}) })).toEqual({ kind: "unknown" });
    expect(await checkSent(ID, { fetch: server({ [GIFT_API.gift(ID)]: loaded() }) })).toEqual({ kind: "unknown" });
  });

  it("asks as the gift's sender when this browser has the key, so no place is taken", async () => {
    const seen: (string | null)[] = [];
    const fetch: FetchLike = async (url, init) => {
      if (url === GIFT_API.gift(ID)) {
        seen.push(new Headers(init?.headers).get("authorization"));
        return new Response(JSON.stringify(loaded().body), { status: 200 });
      }
      return new Response(JSON.stringify({ id: ID, phase: "wrapped", events: [] }), { status: 200 });
    };
    await checkSent(ID, { fetch, ownerKey: "k".repeat(43) });
    await checkSent(ID, { fetch });
    expect(seen).toEqual([`Bearer ${"k".repeat(43)}`, null]);
  });

  it("calls a time-locked gift shut when its sender is shown the whole of it", async () => {
    const gift = { ...GIFT, openAt: "2030-01-01T00:00:00.000Z" };
    const fetch = server({ [GIFT_API.gift(ID)]: { status: 200, body: { id: ID, gift, createdAt: 1, state: { redeemed: {}, unlocked: [] } } } });
    expect(await checkSent(ID, { fetch, ownerKey: "k".repeat(43), now: Date.parse("2029-01-01") })).toEqual({
      kind: "locked",
      openAt: "2030-01-01T00:00:00.000Z",
    });
  });
});

describe("deleteSent", () => {
  function answering(status: number, seen: RequestInit[] = []): FetchLike {
    return async (_url, init) => {
      if (init) seen.push(init);
      return new Response(status === 204 ? null : "{}", { status });
    };
  }

  it("sends the key as the sender's proof and calls 204 deleted", async () => {
    const seen: RequestInit[] = [];
    expect(await deleteSent(ID, "k".repeat(43), { fetch: answering(204, seen) })).toBe("deleted");
    expect(seen[0]?.method).toBe("DELETE");
    expect(new Headers(seen[0]?.headers).get("authorization")).toBe(`Bearer ${"k".repeat(43)}`);
  });

  it("tells a wrong key, too many tries and a failure apart", async () => {
    expect(await deleteSent(ID, "k".repeat(43), { fetch: answering(403) })).toBe("wrong_key");
    expect(await deleteSent(ID, "k".repeat(43), { fetch: answering(429) })).toBe("busy");
    expect(await deleteSent(ID, "k".repeat(43), { fetch: answering(500) })).toBe("failed");
    expect(await deleteSent(ID, "k".repeat(43), { fetch: async () => Promise.reject(new Error("offline")) })).toBe("failed");
  });
});
