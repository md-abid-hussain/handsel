import { describe, expect, it } from "vitest";
import type { KeyValueStorage } from "../../src/gift/objects/logic/marks";
import {
  clockTime,
  initialOrder,
  nextOrder,
  photoAlt,
  pixelSteps,
  previousOrder,
  printPose,
} from "../../src/gift/objects/logic/photos";
import { createRevealMemory, revealedKey } from "../../src/gift/objects/logic/reveals";

class FakeStorage implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

describe("session memory of revealed tickets", () => {
  it("survives a refresh: a second memory on the same storage remembers", () => {
    const storage = new FakeStorage();
    createRevealMemory(() => storage).set("gift1", "tick1", { code: "AB-1", url: "https://example.com/r" });
    const after = createRevealMemory(() => storage);
    expect(after.get("gift1", "tick1")).toEqual({ code: "AB-1", url: "https://example.com/r" });
    expect(after.get("gift1", "tick2")).toBeNull();
    expect(after.get("gift2", "tick1")).toBeNull();
  });

  it("works from memory when storage is missing or broken", () => {
    const broken = createRevealMemory(() => {
      throw new Error("no sessionStorage");
    });
    broken.set("g", "t", { code: "X", url: "" });
    expect(broken.get("g", "t")).toEqual({ code: "X", url: "" });
  });

  it("ignores rubbish and drops a link that is not https", () => {
    const storage = new FakeStorage();
    storage.setItem(revealedKey("g", "a"), "not json");
    storage.setItem(revealedKey("g", "b"), JSON.stringify({ code: 5 }));
    storage.setItem(revealedKey("g", "c"), JSON.stringify({ code: "C", url: "javascript:alert(1)" }));
    const mem = createRevealMemory(() => storage);
    expect(mem.get("g", "a")).toBeNull();
    expect(mem.get("g", "b")).toBeNull();
    expect(mem.get("g", "c")).toEqual({ code: "C", url: "" });
  });
});

describe("photo stack", () => {
  it("starts with the first photo on top", () => {
    expect(initialOrder(3)).toEqual([0, 1, 2]);
    expect(initialOrder(0)).toEqual([]);
  });

  it("sends the top print to the bottom, and brings it back", () => {
    expect(nextOrder([0, 1, 2])).toEqual([1, 2, 0]);
    expect(previousOrder([1, 2, 0])).toEqual([0, 1, 2]);
    expect(previousOrder([0, 1, 2])).toEqual([2, 0, 1]);
  });

  it("comes round to the start after one pass, and keeps every photo", () => {
    let order = initialOrder(4);
    for (let i = 0; i < 4; i++) {
      order = nextOrder(order);
      expect([...order].sort()).toEqual([0, 1, 2, 3]);
    }
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it("leaves a single print alone", () => {
    expect(nextOrder([0])).toEqual([0]);
    expect(previousOrder([0])).toEqual([0]);
  });

  it("lays the top print nearly straight and fans the rest out more", () => {
    const top = printPose(2, 0);
    expect(Math.abs(top.rotate)).toBeLessThan(2.5);
    expect(top.x).toBe(0);
    for (let p = 0; p < 4; p++) {
      expect(Math.abs(printPose(p, 2).rotate)).toBeGreaterThan(Math.abs(printPose(p, 1).rotate));
    }
    expect(printPose(1, 1)).toEqual(printPose(1, 1));
  });

  it("uses the caption as alt text, or a plain word", () => {
    expect(photoAlt("  Us at the lake ")).toBe("Us at the lake");
    expect(photoAlt("")).toBe("Photo");
  });
});

describe("clockTime", () => {
  it("shows minutes and seconds", () => {
    expect(clockTime(0)).toBe("0:00");
    expect(clockTime(7.9)).toBe("0:07");
    expect(clockTime(65)).toBe("1:05");
    expect(clockTime(Number.POSITIVE_INFINITY)).toBe("0:00");
    expect(clockTime(Number.NaN)).toBe("0:00");
  });
});

describe("pixelSteps", () => {
  it("goes from coarse blocks to fine, quickly", () => {
    const steps = pixelSteps(320, 240);
    expect(steps.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.cols).toBeGreaterThan(steps[i - 1]!.cols);
    expect(steps.reduce((t, s) => t + s.ms, 0)).toBeLessThanOrEqual(450);
  });

  it("keeps the blocks square whatever the picture's shape", () => {
    for (const [w, h] of [
      [300, 400],
      [400, 225],
      [300, 300],
    ] as const) {
      for (const step of pixelSteps(w, h)) expect(Math.abs(w / step.cols - h / step.rows)).toBeLessThan(w / step.cols / 2 + 1);
    }
  });

  it("gives nothing to draw for an empty picture", () => {
    expect(pixelSteps(0, 200)).toEqual([]);
  });
});
