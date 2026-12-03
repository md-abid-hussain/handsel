import { describe, expect, it } from "vitest";
import { ROOM_ID_ALPHABET, ROOM_ID_PATTERN } from "../../shared/protocol.ts";
import { hueFor, isRoomId, newRoomId, peerIdFor } from "../../netlify/server/ids.ts";
import { TokenBucket } from "../../netlify/server/rate-limit.ts";

describe("room ids", () => {
  it("are 10 characters from the protocol alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const id = newRoomId();
      expect(id).toMatch(ROOM_ID_PATTERN);
      expect(isRoomId(id)).toBe(true);
    }
  });

  it("skip bytes that would bias the alphabet", () => {
    // 248 and up would map unevenly onto 31 letters, so they are skipped.
    let call = 0;
    const id = newRoomId((n) => {
      call++;
      return new Uint8Array(n).fill(call === 1 ? 250 : 0);
    });
    expect(id).toBe(ROOM_ID_ALPHABET[0]?.repeat(10));
  });

  it("validates", () => {
    expect(isRoomId("abcdefghjk")).toBe(true);
    expect(isRoomId("abcdefghik")).toBe(false); // i is excluded
    expect(isRoomId("abc")).toBe(false);
  });
});

describe("peer ids", () => {
  it("are stable, room-scoped and do not contain the client id", () => {
    const a = peerIdFor("abcdefghjk", "secret-client");
    expect(peerIdFor("abcdefghjk", "secret-client")).toBe(a);
    expect(peerIdFor("bcdefghjkm", "secret-client")).not.toBe(a);
    expect(a).not.toContain("secret");
    expect(a).toHaveLength(12);
  });

  it("map to a hue in range", () => {
    const hue = hueFor("anything");
    expect(Number.isInteger(hue)).toBe(true);
    expect(hue).toBeGreaterThanOrEqual(0);
    expect(hue).toBeLessThan(360);
  });
});

describe("TokenBucket", () => {
  it("allows a burst, then refills at its rate", () => {
    const bucket = new TokenBucket(10, 3, 0);
    expect([bucket.take(0), bucket.take(0), bucket.take(0), bucket.take(0)]).toEqual([true, true, true, false]);
    expect(bucket.take(50)).toBe(false);
    expect(bucket.take(100)).toBe(true);
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(false);
  });
});
