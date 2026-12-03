import { describe, expect, it } from "vitest";
import { DailyCap, describeWait, envInt, WindowLimiter } from "../../netlify/server/gifts/limits.ts";
import { doneGift, readSse, REQUEST, setup } from "./helpers.ts";

const MINUTE = 60_000;

describe("WindowLimiter", () => {
  it("allows `limit` hits per window and says when the next one frees up", () => {
    const limiter = new WindowLimiter(2, 10 * MINUTE);
    expect(limiter.take("a", 0)).toEqual({ ok: true });
    expect(limiter.take("a", 2 * MINUTE)).toEqual({ ok: true });
    expect(limiter.take("a", 3 * MINUTE)).toEqual({ ok: false, retryAfterMs: 7 * MINUTE });
    expect(limiter.take("b", 3 * MINUTE)).toEqual({ ok: true });
    expect(limiter.take("a", 10 * MINUTE + 1)).toEqual({ ok: true });
  });

  it("forgets old keys instead of growing without bound", () => {
    const limiter = new WindowLimiter(1, MINUTE, 100);
    for (let i = 0; i < 1000; i++) limiter.take(`ip${i}`, i * 1000);
    expect(limiter.size()).toBeLessThanOrEqual(101);
  });
});

describe("DailyCap", () => {
  it("resets at midnight UTC", () => {
    const cap = new DailyCap(2);
    const day = Date.UTC(2026, 11, 3, 23, 0);
    expect(cap.take(day)).toBe(true);
    expect(cap.take(day)).toBe(true);
    expect(cap.take(day)).toBe(false);
    expect(cap.remaining(day)).toBe(0);
    expect(cap.take(Date.UTC(2026, 11, 4, 0, 1))).toBe(true);
  });
});

describe("helpers", () => {
  it("describes waits and reads integers from the environment", () => {
    expect(describeWait(20_000)).toBe("in about a minute");
    expect(describeWait(7 * MINUTE + 1)).toBe("in 8 minutes");
    expect(envInt(undefined, 300)).toBe(300);
    expect(envInt("", 300)).toBe(300);
    expect(envInt("25", 300)).toBe(25);
    expect(envInt("lots", 300)).toBe(300);
  });
});

describe("per-visitor limits on the routes", () => {
  it("allows 5 generations per 10 minutes per IP, then says when to try again", async () => {
    const { post, clock, fake } = setup();
    for (let i = 0; i < 5; i++) {
      const { events } = await readSse(await post("/generate", REQUEST));
      expect(events.at(-1)?.type).toBe("done");
      clock.advance(MINUTE);
    }
    const res = await post("/generate", REQUEST);
    expect(res.status).toBe(200);
    expect(res.headers.get("retry-after")).toBe("300");
    const { events } = await readSse(res);
    expect(events).toEqual([
      { type: "error", code: "rate_limited", message: "You've made a lot of gifts in a short time. Please try again in 5 minutes." },
    ]);
    expect(fake!.calls).toHaveLength(20);

    // Another visitor is not affected.
    expect((await readSse(await post("/generate", REQUEST, { ip: "198.51.100.9" }))).events.at(-1)?.type).toBe("done");

    // Once the oldest falls out of the window, one more is allowed.
    clock.advance(5 * MINUTE);
    expect((await readSse(await post("/generate", REQUEST))).events.at(-1)?.type).toBe("done");
  });

  it("allows 12 re-rolls per 10 minutes per IP", async () => {
    const { post } = setup({ fake: null });
    const { gift } = doneGift((await readSse(await post("/generate", REQUEST))).events);
    for (let i = 0; i < 12; i++) {
      const { events } = await readSse(await post("/reroll", { gift, about: REQUEST.about, target: "letter" }));
      expect(events.at(-1)?.type).toBe("done");
    }
    const { events } = await readSse(await post("/reroll", { gift, about: REQUEST.about, target: "letter" }));
    expect(events.at(-1)).toMatchObject({ type: "error", code: "rate_limited" });
    // Re-rolls and generations are counted apart.
    expect((await readSse(await post("/generate", REQUEST))).events.at(-1)?.type).toBe("done");
  });

  it("checks the body before counting a request", async () => {
    const { post } = setup({ generateLimit: { limit: 1, windowMs: 10 * MINUTE } });
    expect((await post("/generate", "{")).status).toBe(400);
    expect((await readSse(await post("/generate", REQUEST))).events.at(-1)?.type).toBe("done");
  });
});

describe("daily cap on model-backed jobs", () => {
  it("switches to templates once the day's cap is used, and back the next day", async () => {
    const { post, clock, fake } = setup({ dailyCap: 2, generateLimit: { limit: 100, windowMs: MINUTE } });
    for (let i = 0; i < 2; i++) {
      expect(doneGift((await readSse(await post("/generate", REQUEST))).events).source).toBe("model");
    }
    const calls = fake!.calls.length;
    const capped = doneGift((await readSse(await post("/generate", REQUEST))).events);
    expect(capped.source).toBe("template");
    expect(fake!.calls.length).toBe(calls);

    clock.advance(24 * 60 * MINUTE);
    expect(doneGift((await readSse(await post("/generate", REQUEST))).events).source).toBe("model");
  });

  it("counts re-rolls against the same cap", async () => {
    const { post, fake } = setup({ dailyCap: 1 });
    const { gift } = doneGift((await readSse(await post("/generate", REQUEST))).events);
    const calls = fake!.calls.length;
    const { source } = doneGift((await readSse(await post("/reroll", { gift, about: REQUEST.about, target: "coupons" }))).events);
    expect(source).toBe("template");
    expect(fake!.calls.length).toBe(calls);
  });

  it("reads TEAR_HERE_DAILY_CAP when not given", async () => {
    const previous = process.env.TEAR_HERE_DAILY_CAP;
    process.env.TEAR_HERE_DAILY_CAP = "0";
    try {
      const { post, fake } = setup({ dailyCap: undefined });
      expect(doneGift((await readSse(await post("/generate", REQUEST))).events).source).toBe("template");
      expect(fake!.calls).toHaveLength(0);
    } finally {
      if (previous === undefined) delete process.env.TEAR_HERE_DAILY_CAP;
      else process.env.TEAR_HERE_DAILY_CAP = previous;
    }
  });
});
