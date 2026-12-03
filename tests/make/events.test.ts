import { describe, expect, it } from "vitest";
import { parseEventData, toGenerateEvent } from "../../src/make/events";
import type { LetterObject } from "../../shared/gift";
import { drafted as gift } from "./fixtures";

const LETTER: LetterObject = { type: "letter", id: "letter1", body: "Dear Noor. Thank you.", signoff: "Love, Sam" };

describe("toGenerateEvent", () => {
  it("accepts every event type in the contract", () => {
    const events = [
      { type: "step", step: "wrapping", status: "started" },
      { type: "letter-delta", text: "Dear" },
      { type: "wrapping", wrapping: gift().wrapping },
      { type: "object", object: LETTER },
      { type: "done", gift: gift(), source: "model" },
      { type: "error", code: "declined", message: "No" },
    ];
    for (const event of events) expect(toGenerateEvent(event)).toEqual(event);
  });

  it("rejects events that break the schema", () => {
    expect(toGenerateEvent({ type: "step", step: "photos", status: "started" })).toBeNull();
    expect(toGenerateEvent({ type: "object", object: { ...LETTER, body: "" } })).toBeNull();
    expect(toGenerateEvent({ type: "done", gift: gift({ objects: [] }), source: "model" })).toBeNull();
    expect(toGenerateEvent({ type: "surprise" })).toBeNull();
    expect(toGenerateEvent(null)).toBeNull();
    expect(toGenerateEvent("data")).toBeNull();
  });

  it("still shows an error with a code it does not know", () => {
    expect(toGenerateEvent({ type: "error", code: "melted" })).toEqual({ type: "error", code: "unavailable", message: "" });
  });
});

describe("parseEventData", () => {
  it("parses JSON and returns null for anything else", () => {
    expect(parseEventData('{"type":"letter-delta","text":"Hi"}')).toEqual({ type: "letter-delta", text: "Hi" });
    expect(parseEventData('{"type":"letter-de')).toBeNull();
    expect(parseEventData("")).toBeNull();
  });
});
