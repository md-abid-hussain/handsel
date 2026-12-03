import { describe, expect, it, vi } from "vitest";
import { ClientMessage } from "../../shared/protocol.ts";
import { getClientId, loadClientId, newClientId, type IdStorage } from "../../src/live/client-id.ts";

function memoryStorage(): IdStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

describe("client id", () => {
  it("is random and accepted by the hello schema", () => {
    const id = newClientId();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(newClientId()).not.toBe(id);
    expect(ClientMessage.safeParse({ t: "hello", clientId: id, role: "watcher", name: "A" }).success).toBe(true);
  });

  it("is created once and then read back from storage", () => {
    const storage = memoryStorage();
    const id = loadClientId(storage);
    expect(storage.data.size).toBe(1);
    expect(loadClientId(storage)).toBe(id);
  });

  it("replaces a malformed stored value", () => {
    const storage = memoryStorage();
    storage.setItem("tear-here:client-id", "short");
    const id = loadClientId(storage, () => "f".repeat(32));
    expect(id).toBe("f".repeat(32));
  });

  it("works when storage is missing or throws", () => {
    expect(loadClientId(null, () => "a".repeat(32))).toBe("a".repeat(32));
    const broken: IdStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadClientId(broken, () => "b".repeat(32))).toBe("b".repeat(32));
  });

  it("stays the same for the page when there is no localStorage", () => {
    vi.stubGlobal("localStorage", undefined);
    try {
      expect(getClientId()).toBe(getClientId());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
