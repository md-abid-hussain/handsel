import { describe, expect, it } from "vitest";
import {
  SENDER_API,
  SENDER_CODE_KEY,
  SENDER_HEADER,
  fetchSentList,
  getSenderCode,
  mergeSent,
  pullSentList,
  readCode,
  syncAfterSave,
} from "../../src/make/senders";
import { readSent, rememberSent, type SentStorage } from "../../src/make/sent";

function fakeStorage(): SentStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

type Call = { url: string; method: string; headers: Headers; body: unknown };

function server(answer: (call: Call) => Response): { fetch: (url: string, init?: RequestInit) => Promise<Response>; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      const call = {
        url,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return answer(call);
    },
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const KEY = "k".repeat(43);

describe("sender codes", () => {
  it("reads a code however it is typed", () => {
    expect(readCode("Maple Otter  lantern-QUIET ")).toBe("maple-otter-lantern-quiet");
    expect(readCode("maple-otter-lantern")).toBeNull();
    expect(readCode("")).toBeNull();
  });

  it("merges two lists: each gift once, keeping a key from either", () => {
    const merged = mergeSent([{ id: "aaaaaaaaaa", to: "A", at: 1 }], [
      { id: "aaaaaaaaaa", to: "A", at: 1, key: KEY },
      { id: "bbbbbbbbbb", to: "B", at: 2 },
    ]);
    expect(merged).toEqual([
      { id: "aaaaaaaaaa", to: "A", at: 1, key: KEY },
      { id: "bbbbbbbbbb", to: "B", at: 2 },
    ]);
  });

  it("gets a code with the first save, keeps it, and sends the whole list under it", async () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "aaaaaaaaaa", to: "Sam", at: 5, key: KEY });
    const s = server((call) => (call.method === "POST" ? json(201, { code: "maple-otter-lantern-quiet" }) : json(200, { count: 1 })));
    await syncAfterSave(storage, s.fetch);
    expect(storage.data.get(SENDER_CODE_KEY)).toBe("maple-otter-lantern-quiet");
    expect(s.calls.map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${SENDER_API.senders}`, `PUT ${SENDER_API.gifts}`]);
    expect(s.calls[1]?.headers.get(SENDER_HEADER)).toBe("maple-otter-lantern-quiet");
    expect(s.calls[1]?.body).toEqual({ gifts: [{ id: "aaaaaaaaaa", to: "Sam", createdAt: 5, ownerKey: KEY }] });

    // A later save reuses the code.
    await syncAfterSave(storage, s.fetch);
    expect(s.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("keeps quiet when the server doesn't know about codes yet", async () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "aaaaaaaaaa", to: "Sam", at: 5 });
    await syncAfterSave(storage, server(() => new Response("", { status: 404 })).fetch);
    expect(getSenderCode(storage)).toBeNull();
    expect(readSent(storage)).toHaveLength(1);
    expect(await fetchSentList("maple-otter-lantern-quiet", server(() => new Response("", { status: 404 })).fetch)).toEqual({ kind: "unavailable" });
  });

  it("brings a list in from a code and merges it with this browser's", async () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "aaaaaaaaaa", to: "Here", at: 1 });
    const s = server((call) =>
      call.method === "GET" ? json(200, { gifts: [{ id: "bbbbbbbbbb", to: "There", createdAt: 9, ownerKey: KEY }] }) : json(200, { count: 2 }),
    );
    const result = await pullSentList(storage, "maple-otter-lantern-quiet", s.fetch);
    expect(result.kind).toBe("ok");
    expect(readSent(storage).map((g) => [g.id, g.key ?? null])).toEqual([
      ["bbbbbbbbbb", KEY],
      ["aaaaaaaaaa", null],
    ]);
    // The merged list goes back, so both places hold it all.
    expect(s.calls.at(-1)?.method).toBe("PUT");
  });

  it("tells an unknown code and too many tries apart", async () => {
    expect(await fetchSentList("maple-otter-lantern-quiet", server(() => json(401, {})).fetch)).toEqual({ kind: "unknown" });
    expect(await fetchSentList("maple-otter-lantern-quiet", server(() => json(429, {})).fetch)).toEqual({ kind: "busy" });
  });
});
