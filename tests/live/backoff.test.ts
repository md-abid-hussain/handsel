import { describe, expect, it } from "vitest";
import { BACKOFF_MAX_MS, backoffDelay, reconnectDelay } from "../../src/live/backoff.ts";
import { CLOSE_CODES } from "../../netlify/server/close-codes.ts";

describe("backoffDelay", () => {
  it("starts around 400 ms with jitter", () => {
    expect(backoffDelay(0, () => 0)).toBe(200);
    expect(backoffDelay(0, () => 1)).toBe(400);
  });

  it("doubles per attempt", () => {
    expect(backoffDelay(1, () => 1)).toBe(800);
    expect(backoffDelay(3, () => 1)).toBe(3200);
  });

  it("is capped", () => {
    for (const attempt of [5, 10, 50, 1000]) {
      const d = backoffDelay(attempt, Math.random);
      expect(d).toBeGreaterThanOrEqual(BACKOFF_MAX_MS / 2);
      expect(d).toBeLessThanOrEqual(BACKOFF_MAX_MS);
    }
  });
});

describe("reconnectDelay", () => {
  it("reconnects at once after a server restart", () => {
    expect(reconnectDelay(CLOSE_CODES.restarting, 0)).toBe(0);
  });

  it("backs off when a restart close repeats without a welcome in between", () => {
    expect(reconnectDelay(CLOSE_CODES.restarting, 1, () => 0)).toBe(400);
  });

  it("does not reconnect a replaced connection", () => {
    expect(reconnectDelay(CLOSE_CODES.replaced, 0)).toBeNull();
  });

  it("does not reconnect to a gift its sender deleted", () => {
    expect(reconnectDelay(CLOSE_CODES.gone, 0)).toBeNull();
    expect(reconnectDelay(CLOSE_CODES.gone, 5)).toBeNull();
  });

  it("backs off for anything else", () => {
    expect(reconnectDelay(1006, 0, () => 0.5)).toBe(300);
    expect(reconnectDelay(CLOSE_CODES.roomFull, 4, () => 1)).toBe(6400);
  });
});
