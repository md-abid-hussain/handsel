import { describe, expect, it } from "vitest";
import { GIFT_API } from "../../shared/gift";
import { describeContents } from "../../src/make/copy";
import { buildGift } from "../../src/make/draft";
import { PHOTO_EDGE, baseType, clock, encodePlan, fitWithin, mediaUrl, pickRecordingType, rememberLocal, uploadProblem } from "../../src/make/media";
import { full } from "./fixtures";

describe("fitWithin", () => {
  it("shrinks to the longest edge and keeps the shape", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("never enlarges, and copes with nothing", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 600, 1600)).toEqual({ width: 0, height: 0 });
    expect(fitWithin(5000, 1, 1600)).toEqual({ width: 1600, height: 1 });
  });
});

describe("encodePlan", () => {
  it("starts at full size and best quality and only ever goes down", () => {
    const plan = encodePlan();
    expect(plan[0]).toEqual({ edge: PHOTO_EDGE, quality: 0.86 });
    for (let i = 1; i < plan.length; i++) {
      const before = plan[i - 1]!;
      const here = plan[i]!;
      expect(here.edge <= before.edge).toBe(true);
      if (here.edge === before.edge) expect(here.quality).toBeLessThan(before.quality);
    }
    expect(plan[plan.length - 1]!.edge).toBeLessThan(PHOTO_EDGE / 2);
  });
});

describe("uploads", () => {
  it("reads the server's refusals", () => {
    expect(uploadProblem(413)).toBe("too_large");
    expect(uploadProblem(415)).toBe("unsupported");
    expect(uploadProblem(400)).toBe("unsupported");
    expect(uploadProblem(429)).toBe("busy");
    expect(uploadProblem(500)).toBe("server");
  });

  it("sends the plain type the server checks", () => {
    expect(baseType("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(baseType("Audio/MP4; codecs=mp4a.40.2")).toBe("audio/mp4");
    expect(baseType("")).toBe("");
  });

  it("shows a file from this device when it has one, else from the server", () => {
    expect(mediaUrl("k".repeat(20))).toBe(GIFT_API.media("k".repeat(20)));
    rememberLocal("j".repeat(20), "blob:here");
    expect(mediaUrl("j".repeat(20))).toBe("blob:here");
  });
});

describe("pickRecordingType", () => {
  it("prefers Opus in WebM, falls back to MP4, and says when nothing works", () => {
    expect(pickRecordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingType((type) => type.startsWith("audio/mp4"))).toBe("audio/mp4;codecs=mp4a.40.2");
    expect(pickRecordingType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(pickRecordingType(() => false)).toBeNull();
  });
});

describe("words", () => {
  it("writes seconds as a clock", () => {
    expect(clock(45)).toBe("0:45");
    expect(clock(7.4)).toBe("0:07");
    expect(clock(61)).toBe("1:01");
    expect(clock(-3)).toBe("0:00");
  });

  it("says what is in the box", () => {
    expect(describeContents(buildGift(full()).gift.objects)).toBe("a letter, two photos, a voice note, two promises and two tickets");
    expect(describeContents([])).toBe("nothing yet");
  });
});
