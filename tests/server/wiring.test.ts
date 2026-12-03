/**
 * The real server entry, outside the Netlify runtime: Blobs is missing, so
 * rooms and gifts live in memory. Checks that a coupon redeemed through the
 * gift API lands in the gift's room log (same id).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Gift } from "../../shared/gift.ts";
import type { RoomEventsResponse } from "../../shared/protocol.ts";

const GIFT: Gift = {
  v: 1,
  to: "Ammi",
  from: "Sam",
  wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
  objects: [
    { type: "coupons", id: "coup0001", title: "Promises", promises: ["A walk", "A talk"] },
    { type: "ticket", id: "tick0001", title: "Spa", detail: "", code: "SPA-1", url: "", when: "", lock: { kind: "scratch" } },
  ],
};

let app: { request: (path: string, init?: RequestInit) => Response | Promise<Response> };
const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

// Loads the whole server (SDKs included) on first import, which can take more
// than the default 10 s when the full suite runs in parallel.
beforeAll(async () => {
  app = (await import("../../netlify/server/index.ts")).default;
}, 30_000);

afterAll(() => {
  warn.mockRestore();
});

const post = (path: string, body: unknown) => app.request(path, { method: "POST", body: JSON.stringify(body) });

describe("server entry wiring", () => {
  it("logs redeems and unlocks in the gift's live room", async () => {
    const saved = await post("/api/gifts", { gift: GIFT });
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };

    expect((await post(`/api/gifts/${id}/redeem`, { objectId: "coup0001", index: 1 })).status).toBe(200);
    expect(await (await post(`/api/gifts/${id}/unlock`, { objectId: "tick0001" })).json()).toEqual({ code: "SPA-1", url: "" });

    const log = (await (await app.request(`/api/rooms/${id}/events`)).json()) as RoomEventsResponse;
    expect(log.events).toEqual([
      { k: "redeem", at: expect.any(Number), objectId: "coup0001", index: 1 },
      { k: "unlock", at: expect.any(Number), objectId: "tick0001" },
    ]);
  });

  it("still serves health and the gift routes side by side", async () => {
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/gifts/media/" + "a".repeat(24))).status).toBe(404);
    expect((await app.request("/api/gifts/uploads?kind=photo", { method: "POST", body: "<svg onload=alert(1)>" })).status).toBe(415);
    expect((await app.request("/api/gifts/uploads?kind=gif", { method: "POST", body: "x" })).status).toBe(400);
  });
});
