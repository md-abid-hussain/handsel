import { describe, expect, it } from "vitest";
import { SENT_KEY, SENT_MAX, clearSent, forgetSent, parseSent, readSent, rememberSent, type SentStorage } from "../../src/make/sent";

function fakeStorage(): SentStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const blocked: SentStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("gifts you've sent", () => {
  it("remembers a gift with only its id, who it was for and when", () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "abcdefghjk", to: "  Sam  ", at: 1000 });
    expect(readSent(storage)).toEqual([{ id: "abcdefghjk", to: "Sam", at: 1000 }]);
    expect(JSON.parse(storage.data.get(SENT_KEY) ?? "")).toEqual([{ id: "abcdefghjk", to: "Sam", at: 1000 }]);
  });

  it("lists the newest first, and moves a gift saved again to the top without doubling it", () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "aaaaaaaaaa", to: "A", at: 1 });
    rememberSent(storage, { id: "bbbbbbbbbb", to: "B", at: 2 });
    rememberSent(storage, { id: "aaaaaaaaaa", to: "A", at: 3 });
    expect(readSent(storage).map((g) => g.id)).toEqual(["aaaaaaaaaa", "bbbbbbbbbb"]);
  });

  it("keeps at most SENT_MAX, dropping the oldest", () => {
    const storage = fakeStorage();
    const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
    for (let i = 0; i < SENT_MAX + 5; i++) {
      const id = (alphabet[i % alphabet.length] ?? "a").repeat(9) + (alphabet[Math.floor(i / alphabet.length)] ?? "a");
      rememberSent(storage, { id, to: `n${i}`, at: i });
    }
    const list = readSent(storage);
    expect(list).toHaveLength(SENT_MAX);
    expect(list[0]?.to).toBe(`n${SENT_MAX + 4}`);
    expect(list.some((g) => g.to === "n0")).toBe(false);
  });

  it("keeps the sender's key with the gift, and drops one that isn't a key", () => {
    const storage = fakeStorage();
    const key = "k".repeat(43);
    rememberSent(storage, { id: "aaaaaaaaaa", to: "A", at: 1, key });
    rememberSent(storage, { id: "bbbbbbbbbb", to: "B", at: 2, key: "not a key!" });
    expect(readSent(storage)).toEqual([
      { id: "bbbbbbbbbb", to: "B", at: 2 },
      { id: "aaaaaaaaaa", to: "A", at: 1, key },
    ]);
  });

  it("refuses ids that are not gift ids", () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "../../etc", to: "x", at: 1 });
    expect(storage.data.size).toBe(0);
  });

  it("removes one gift, and clears the whole list", () => {
    const storage = fakeStorage();
    rememberSent(storage, { id: "aaaaaaaaaa", to: "A", at: 1 });
    rememberSent(storage, { id: "bbbbbbbbbb", to: "B", at: 2 });
    forgetSent(storage, "aaaaaaaaaa");
    expect(readSent(storage).map((g) => g.id)).toEqual(["bbbbbbbbbb"]);
    clearSent(storage);
    expect(storage.data.has(SENT_KEY)).toBe(false);
    expect(readSent(storage)).toEqual([]);
  });

  it("skips anything unreadable rather than failing", () => {
    expect(parseSent("not json")).toEqual([]);
    expect(parseSent(JSON.stringify({ id: "aaaaaaaaaa" }))).toEqual([]);
    expect(
      parseSent(
        JSON.stringify([
          { id: "aaaaaaaaaa", to: "A", at: 1 },
          { id: "short", to: "B", at: 2 },
          { id: "bbbbbbbbbb", to: 7, at: 3 },
          { id: "cccccccccc", to: "C", at: "soon" },
          { id: "aaaaaaaaaa", to: "A again", at: 4 },
        ]),
      ),
    ).toEqual([{ id: "aaaaaaaaaa", to: "A", at: 1 }]);
  });

  it("does nothing, and throws nothing, where storage is blocked or missing", () => {
    expect(() => rememberSent(blocked, { id: "aaaaaaaaaa", to: "A", at: 1 })).not.toThrow();
    expect(readSent(blocked)).toEqual([]);
    expect(readSent(null)).toEqual([]);
    expect(() => clearSent(null)).not.toThrow();
  });
});
