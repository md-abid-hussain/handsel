import { describe, expect, it } from "vitest";
import { type KeyValueStorage, createMarkStore, redeemKey, revealKey } from "../../src/gift/objects/logic/marks";

class FakeStorage implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

class BrokenStorage implements KeyValueStorage {
  getItem(): string | null {
    throw new Error("SecurityError");
  }
  setItem(): void {
    throw new Error("QuotaExceededError");
  }
}

describe("redeem and reveal marks", () => {
  it("keys each coupon by object and promise, and each ticket by object", () => {
    expect(redeemKey("abcd", 0)).not.toBe(redeemKey("abcd", 1));
    expect(redeemKey("abcd", 0)).not.toBe(redeemKey("wxyz", 0));
    expect(revealKey("abcd")).not.toBe(redeemKey("abcd", 0));
  });

  it("persists across stores sharing the same storage, like a second visit", () => {
    const storage = new FakeStorage();
    const first = createMarkStore(() => storage);
    first.mark(redeemKey("abcd", 1));
    first.mark(revealKey("tick1"));

    const second = createMarkStore(() => storage);
    expect(second.has(redeemKey("abcd", 1))).toBe(true);
    expect(second.has(redeemKey("abcd", 0))).toBe(false);
    expect(second.has(revealKey("tick1"))).toBe(true);
    expect(second.has(revealKey("tick2"))).toBe(false);
  });

  it("falls back to memory when there is no storage", () => {
    const store = createMarkStore(() => null);
    expect(store.has(redeemKey("abcd", 0))).toBe(false);
    store.mark(redeemKey("abcd", 0));
    expect(store.has(redeemKey("abcd", 0))).toBe(true);
  });

  it("falls back to memory when storage throws", () => {
    const store = createMarkStore(() => new BrokenStorage());
    expect(store.has(revealKey("tick1"))).toBe(false);
    expect(() => store.mark(revealKey("tick1"))).not.toThrow();
    expect(store.has(revealKey("tick1"))).toBe(true);
  });

  it("falls back to memory when even reaching storage throws", () => {
    const store = createMarkStore(() => {
      throw new Error("no window");
    });
    store.mark(redeemKey("abcd", 2));
    expect(store.has(redeemKey("abcd", 2))).toBe(true);
  });

  it("only counts what it wrote", () => {
    const storage = new FakeStorage();
    storage.setItem(redeemKey("abcd", 0), "yes please");
    const store = createMarkStore(() => storage);
    expect(store.has(redeemKey("abcd", 0))).toBe(false);
  });
});
