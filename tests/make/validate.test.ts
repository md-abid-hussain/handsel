import { describe, expect, it } from "vitest";
import { GIFT_LIMITS } from "../../shared/gift";
import { STEPS, toLocalTime } from "../../src/make/draft";
import { aboutError, firstProblemStep, pickedPhrase, readyGift, stepErrors } from "../../src/make/validate";
import { full, named, ticket } from "./fixtures";

const NOW = new Date(2026, 11, 3, 12, 0);
const later = (hours: number) => toLocalTime(new Date(NOW.getTime() + hours * 3600_000));

describe("stepErrors", () => {
  it("asks for both names on the first step", () => {
    expect(stepErrors(named({ to: "", from: " " }), "who")).toEqual({ to: "Write who it's for", from: "Write who it's from" });
    expect(stepErrors(named(), "who")).toEqual({});
  });

  it("lets every optional step be left empty", () => {
    for (const step of ["letter", "photos", "voice", "promises", "present", "wrapping"] as const) {
      expect(stepErrors(named(), step, NOW)).toEqual({});
    }
  });

  it("wants two promises or none, and a heading when there are some", () => {
    expect(stepErrors(named({ promises: ["Just one", ""] }), "promises")).toHaveProperty("promises");
    expect(stepErrors(named({ promises: ["One", "Two"] }), "promises")).toEqual({ promisesTitle: "Give the promises a heading" });
    expect(stepErrors(named({ promises: ["One", "", "Two"], promisesTitle: "Mine" }), "promises")).toEqual({});
  });

  it("checks tickets that have been started and ignores blank ones", () => {
    const blank = ticket("tick0", { title: "", code: "" });
    const draft = named({
      tickets: [blank, ticket("tick1", { title: "", url: "example.com/x", lock: "question", question: "", answer: " ?! " })],
    });
    expect(stepErrors(draft, "present")).toEqual({
      "tick1.title": "Say what it is",
      "tick1.url": "Links need to start with https://",
      "tick1.question": "Write the question they'll be asked",
      "tick1.answer": "Write the answer that opens it",
    });
    const fine = named({ tickets: [ticket("tick1", { url: "https://example.com/x", lock: "question", question: "Where?", answer: "Rosa's" })] });
    expect(stepErrors(fine, "present")).toEqual({});
  });

  it("wants an open-on time that is ahead, and within a year", () => {
    expect(stepErrors(named({ openAt: later(-1) }), "wrapping", NOW)).toHaveProperty("openAt");
    expect(stepErrors(named({ openAt: later(24 * 400) }), "wrapping", NOW)).toHaveProperty("openAt");
    expect(stepErrors(named({ openAt: "soon" }), "wrapping", NOW)).toHaveProperty("openAt");
    expect(stepErrors(named({ openAt: later(48) }), "wrapping", NOW)).toEqual({});
  });

  it("will not send an empty box", () => {
    expect(stepErrors(named(), "send")).toHaveProperty("box");
    expect(stepErrors(full(), "send")).toEqual({});
  });
});

describe("firstProblemStep", () => {
  it("finds the earliest step that needs fixing", () => {
    expect(firstProblemStep(full(), NOW)).toBeNull();
    expect(firstProblemStep(full({ to: "" }), NOW)).toBe("who");
    expect(firstProblemStep(full({ promises: ["One", ""] }), NOW)).toBe("promises");
    expect(firstProblemStep(named(), NOW)).toBe("send");
    expect(STEPS).toContain(firstProblemStep(named(), NOW));
  });
});

describe("readyGift", () => {
  it("gives the box and its answers when everything is in order", () => {
    const ready = readyGift(full());
    expect(ready?.gift.objects).toHaveLength(6);
    expect(ready?.answers).toEqual({ tick2: "Rosa's" });
  });

  it("gives nothing for a box the server would refuse", () => {
    expect(readyGift(named())).toBeNull();
    expect(readyGift(full({ to: "" }))).toBeNull();
    expect(readyGift(full({ promises: ["Only one", ""] }))).toBeNull();
  });
});

describe("aboutError", () => {
  it("wants a few words before a draft is asked for", () => {
    expect(aboutError("")).toBeTruthy();
    expect(aboutError(" a ")).toBeTruthy();
    expect(aboutError("My sister, loves bread")).toBeUndefined();
    expect(aboutError("x".repeat(GIFT_LIMITS.about + 1))).toBeTruthy();
  });
});

describe("pickedPhrase", () => {
  it("reads a selection as words that could be underlined", () => {
    const body = "Dear Noor,\n\nThank you for everything, and I mean absolutely every single last bit of it.";
    expect(pickedPhrase(body, 12, 21)).toEqual({ ok: true, phrase: "Thank you" });
    expect(pickedPhrase(body, 21, 12)).toEqual({ ok: true, phrase: "Thank you" });
    expect(pickedPhrase(body, 5, 5)).toEqual({ ok: false, why: "none" });
    expect(pickedPhrase(body, 0, 20)).toEqual({ ok: false, why: "lines" });
    expect(pickedPhrase(body, 12, body.length)).toEqual({ ok: false, why: "long" });
  });
});
