import { describe, expect, it } from "vitest";
import type { RoomEvent } from "../../shared/protocol";
import {
  applyLive,
  applySync,
  describeEntry,
  initialActivity,
  isOpened,
  repliesToPlay,
  type Activity,
  type LiveEvent,
} from "../../src/views/activity";
import { GIFT } from "./fixtures";

const keys = (a: Activity) => a.entries.map((e) => e.key);
const live = (a: Activity, ...events: LiveEvent[]) => events.reduce(applyLive, a);

const LOG: RoomEvent[] = [
  { k: "phase", at: 1, phase: "tearing" },
  { k: "tear", at: 2, s: 0, pts: [0.1, 0.1] },
  { k: "phase", at: 3, phase: "open" },
  { k: "redeem", at: 4, objectId: "coupons1", index: 1 },
  { k: "react", at: 5, by: "p1", kind: "heart" },
  { k: "react", at: 6, by: "p1", kind: "heart" },
  { k: "note", at: 7, by: "p1", text: "Thank you!" },
  { k: "unlock", at: 8, objectId: "ticket1" },
];

describe("sender activity", () => {
  it("starts from the stored state, already counting the box as opened", () => {
    const a = initialActivity({ redeemed: { coupons1: [2, 0] }, unlocked: [] });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:0", "redeem:coupons1:2"]);
    expect(isOpened(a)).toBe(true);
    expect(initialActivity(null).entries).toEqual([]);
  });

  it("builds everything from the room log, in order", () => {
    const a = applySync(null, LOG, "open");
    // The same reaction twice from one person is one reaction.
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "react:p1:0", "note:0", "unlock:ticket1"]);
    expect(a.phase).toBe("open");
  });

  it("does not count what both the state and the log report twice", () => {
    const state = { redeemed: { coupons1: [1, 2] }, unlocked: ["ticket1"] };
    const a = applySync(state, LOG, "open");
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "react:p1:0", "note:0", "unlock:ticket1", "redeem:coupons1:2"]);
  });

  it("ignores live events it already knows, and adds new ones", () => {
    let a = applySync(null, LOG, "open");
    a = live(a, { k: "redeem", objectId: "coupons1", index: 1 }, { k: "unlock", objectId: "ticket1" });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "react:p1:0", "note:0", "unlock:ticket1"]);
    a = live(a, { k: "redeem", objectId: "coupons1", index: 0 }, { k: "note", text: "Again" }, { k: "react", kind: "wow", by: "p1" });
    expect(keys(a)).toEqual(["opened", "redeem:coupons1:1", "note:0", "unlock:ticket1", "redeem:coupons1:0", "note:1", "react:p1:1"]);
    expect(a.entries.at(-1)).toEqual({ key: "react:p1:1", kind: "reacted", reaction: "wow", by: "p1" });
  });

  it("a reconnect's full log replaces what came live, under the same keys", () => {
    let a = applySync(null, LOG.slice(0, 5), "open");
    a = live(a, { k: "react", kind: "heart", by: "p1" }, { k: "note", text: "Thank you!" });
    const again = applySync(null, LOG, "open");
    const replies = (x: Activity) => x.entries.filter((e) => e.kind === "reacted" || e.kind === "note");
    expect(replies(again)).toEqual(replies(a));
    expect(again.entries.filter((e) => e.kind === "reacted")).toHaveLength(1);
  });

  it("keeps one reaction per person, the one chosen last, where it was chosen", () => {
    const a = applySync(
      null,
      [
        { k: "phase", at: 1, phase: "open" },
        { k: "react", at: 2, by: "p1", kind: "confetti" },
        { k: "note", at: 3, by: "p1", text: "Oh" },
        { k: "react", at: 4, by: "p2", kind: "wow" },
        { k: "react", at: 5, by: "p1", kind: "confetti" },
        { k: "react", at: 6, by: "p1", kind: "clap" },
      ],
      "open",
    );
    expect(a.entries.map((e) => describeEntry(e, GIFT).line)).toEqual([
      "Opened the box",
      "Sent you a note",
      "Sent you a wow",
      "Sent you a bravo",
    ]);
    expect(keys(a)).toEqual(["opened", "note:0", "react:p2:0", "react:p1:1"]);
  });

  it("changes nothing when the same reaction comes again live", () => {
    const a = applySync(null, LOG, "open");
    expect(live(a, { k: "react", kind: "heart", by: "p1" })).toBe(a);
  });

  it("keeps two notes with the same words as two notes", () => {
    const a = applySync(null, [
      { k: "note", at: 1, by: "p1", text: "Thanks" },
      { k: "note", at: 2, by: "p1", text: "Thanks" },
    ], "open");
    expect(a.entries.filter((e) => e.kind === "note")).toHaveLength(2);
  });

  it("follows the phase, and marks the box opened once", () => {
    let a = applySync(null, [], "wrapped");
    expect(isOpened(a)).toBe(false);
    a = live(a, { k: "phase", phase: "tearing" });
    expect(isOpened(a)).toBe(false);
    a = live(a, { k: "phase", phase: "open" }, { k: "phase", phase: "open" });
    expect(keys(a)).toEqual(["opened"]);
  });

  it("describes entries with the gift's own words", () => {
    const a = applySync(null, LOG, "open");
    expect(a.entries.map((e) => describeEntry(e, GIFT))).toEqual([
      { line: "Opened the box" },
      { line: "Redeemed a promise", quote: "A long walk" },
      { line: "Sent you love" },
      { line: "Sent you a note", quote: "Thank you!" },
      { line: "Revealed the ticket", quote: "Two seats at the Tron" },
    ]);
    const unknown = { key: "redeem:gone:9", kind: "redeemed" as const, objectId: "gone", index: 9 };
    expect(describeEntry(unknown, GIFT)).toEqual({ line: "Redeemed a promise" });
  });
});

describe("repliesToPlay", () => {
  const a = applySync(
    null,
    [
      { k: "phase", at: 1, phase: "open" },
      { k: "redeem", at: 2, objectId: "coupons1", index: 0 },
      { k: "react", at: 3, by: "p1", kind: "heart" },
      { k: "note", at: 4, by: "p1", text: "One" },
      { k: "react", at: 5, by: "p2", kind: "wow" },
      { k: "react", at: 6, by: "p3", kind: "clap" },
      { k: "note", at: 7, by: "p1", text: "Two" },
    ],
    "open",
  );

  it("plays only replies, oldest first, and none already seen", () => {
    const { play, skip } = repliesToPlay(a.entries, new Set(["react:p1:0"]), 10);
    expect(play.map((e) => e.key)).toEqual(["note:0", "react:p2:0", "react:p3:0", "note:1"]);
    expect(skip).toEqual([]);
  });

  it("with many waiting, plays the newest few and passes over the rest", () => {
    const { play, skip } = repliesToPlay(a.entries, new Set(), 2);
    expect(play.map((e) => e.key)).toEqual(["react:p3:0", "note:1"]);
    expect(skip.map((e) => e.key)).toEqual(["react:p1:0", "note:0", "react:p2:0"]);
  });

  it("has nothing to play once everything has been seen", () => {
    const all = new Set(a.entries.map((e) => e.key));
    expect(repliesToPlay(a.entries, all, 5)).toEqual({ play: [], skip: [] });
  });
});
