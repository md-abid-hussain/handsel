import { describe, expect, it } from "vitest";
import type { GiftObject } from "../../shared/gift";
import { readerOfPath } from "../../src/views/GiftNotice";
import { describeInside } from "../../src/views/inside";
import { GIFT } from "./fixtures";

const ticket = (id: string): GiftObject => ({ type: "ticket", id, title: "A ticket", detail: "", code: "", url: "", when: "" });

describe("describeInside", () => {
  it("lists what is in the box in plain words", () => {
    expect(describeInside(GIFT)).toBe("a letter, three promises and a ticket");
  });

  it("counts photos and tickets, and handles one thing or none", () => {
    const photos: GiftObject = {
      type: "photos",
      id: "photos1",
      title: "",
      photos: [{ key: "a".repeat(24), caption: "" }, { key: "b".repeat(24), caption: "" }],
    };
    const voice: GiftObject = { type: "voice", id: "voice1", title: "", key: "c".repeat(24), seconds: 12 };
    expect(describeInside({ objects: [photos, voice, ticket("t0000001"), ticket("t0000002")] })).toBe(
      "two photos, a voice note and two tickets",
    );
    expect(describeInside({ objects: [voice] })).toBe("a voice note");
    expect(describeInside({ objects: [] })).toBe("nothing yet");
  });
});

describe("readerOfPath", () => {
  it("treats the sender's page addresses as the sender's, and the rest as a recipient's", () => {
    expect(readerOfPath("/w/abc")).toBe("sender");
    expect(readerOfPath("/w")).toBe("sender");
    expect(readerOfPath("/g/abc")).toBe("recipient");
    expect(readerOfPath("/wrapped")).toBe("recipient");
    expect(readerOfPath("/nowhere")).toBe("recipient");
  });
});
