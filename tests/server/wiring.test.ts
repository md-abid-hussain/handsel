/**
 * The real server entry, outside the Netlify runtime: Blobs is missing, so
 * rooms and gifts live in memory. Checks that a coupon redeemed through the
 * gift API lands in the gift's room log (same id).
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import server from "../../netlify/server/index.ts";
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

const app: { request: (path: string, init?: RequestInit) => Response | Promise<Response> } = server;
const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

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

describe("sender codes through the server entry", () => {
  it("bring back a gift saved through the gift API, and stop when it is deleted", async () => {
    const made = await app.request("/api/senders", { method: "POST" });
    expect(made.status).toBe(201);
    const { code } = (await made.json()) as { code: string };
    const saved = await post("/api/gifts", { gift: GIFT });
    const { id, ownerKey } = (await saved.json()) as { id: string; ownerKey: string };

    const headers = { "X-Tear-Here-Sender": code };
    const put = await app.request("/api/senders/gifts", { method: "PUT", headers, body: JSON.stringify({ gifts: [{ id, to: "", createdAt: 0, ownerKey }] }) });
    expect(await put.json()).toEqual({ count: 1 });
    expect(await (await app.request("/api/senders/gifts", { headers })).json()).toEqual({
      gifts: [{ id, to: "Ammi", createdAt: expect.any(Number), ownerKey }],
    });

    await app.request(`/api/gifts/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ownerKey}` } });
    expect(await (await app.request("/api/senders/gifts", { headers })).json()).toEqual({ gifts: [] });
    expect((await app.request("/api/senders", { method: "DELETE", headers })).status).toBe(204);
    expect((await app.request("/api/senders/gifts", { headers })).status).toBe(401);
  });
});

describe("deleting through the server entry", () => {
  it("removes the gift and the room's log with it", async () => {
    const saved = await post("/api/gifts", { gift: GIFT });
    const { id, ownerKey } = (await saved.json()) as { id: string; ownerKey: string };
    expect(ownerKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await post(`/api/gifts/${id}/redeem`, { objectId: "coup0001", index: 0 });
    expect(((await (await app.request(`/api/rooms/${id}/events`)).json()) as RoomEventsResponse).events).toHaveLength(1);

    const res = await app.request(`/api/gifts/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ownerKey}` } });
    expect(res.status).toBe(204);
    expect((await app.request(`/api/gifts/${id}`)).status).toBe(404);
    expect(await (await app.request(`/api/rooms/${id}/events`)).json()).toMatchObject({ events: [] });
    expect(await (await app.request(`/api/rooms/${id}`)).json()).toMatchObject({ exists: false });
  });
});
