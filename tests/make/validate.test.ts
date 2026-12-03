import { describe, expect, it } from "vitest";
import { GIFT_LIMITS } from "../../shared/gift";
import { cleanGift, giftErrors, inputErrors } from "../../src/make/validate";
import { COUPONS, LETTER, MUSICBOX, gift, ticket } from "./fixtures";

describe("inputErrors", () => {
  it("is empty when everything is filled in", () => {
    expect(inputErrors({ to: "Noor", from: "Sam", about: "My sister" })).toEqual({});
  });

  it("says what to write in each empty field", () => {
    expect(inputErrors({ to: "", from: " ", about: "" })).toEqual({
      to: "Write who it's for",
      from: "Write who it's from",
      about: "Write a few words about them",
    });
  });

  it("asks for more than a couple of letters about them", () => {
    expect(inputErrors({ to: "Noor", from: "Sam", about: "hi" }).about).toBe("Write a few words about them");
  });

  it("says how long things may be", () => {
    const errors = inputErrors({ to: "n".repeat(GIFT_LIMITS.name + 1), from: "Sam", about: "a".repeat(GIFT_LIMITS.about + 1) });
    expect(errors.to).toBe(`Keep the name to ${GIFT_LIMITS.name} characters`);
    expect(errors.about).toBe(`Keep it to ${GIFT_LIMITS.about} characters`);
  });
});

describe("giftErrors", () => {
  it("is empty for a valid box", () => {
    expect(giftErrors(gift())).toEqual({});
  });

  it("puts each problem next to the field that caused it", () => {
    const box = gift({
      to: "",
      objects: [
        { ...LETTER, body: "  " },
        { ...COUPONS, title: "", promises: ["Tea", ""] },
        { ...MUSICBOX, title: "" },
        ticket("t0000001", { title: "", url: "www.example.com" }),
      ],
    });
    expect(giftErrors(box)).toEqual({
      to: "Write who it's for",
      "letter1.body": "The letter needs a few words",
      "coupons1.title": "Give the promises a heading",
      "coupons1.promises.1": "Write a promise here, or remove this one",
      "musicbox1.title": "Give the music box a name",
      "t0000001.title": "Give the ticket a title",
      "t0000001.url": "Links need to start with https://",
    });
  });

  it("accepts an empty link or an https one, and refuses plain http", () => {
    expect(giftErrors(gift({ objects: [ticket("t0000001", { url: "https://example.com/x" })] }))).toEqual({});
    expect(giftErrors(gift({ objects: [ticket("t0000001", { url: "" })] }))).toEqual({});
    expect(giftErrors(gift({ objects: [ticket("t0000001", { url: "http://example.com" })] }))["t0000001.url"]).toBe(
      "Links need to start with https://",
    );
  });

  it("asks for something in the box", () => {
    expect(giftErrors(gift({ objects: [] }))).toEqual({ objects: "Put at least one thing in the box" });
  });

  it("explains too many of one kind", () => {
    expect(giftErrors(gift({ objects: [LETTER, { ...LETTER, id: "letter2" }] })).objects).toBe(
      "There are too many of one kind of thing in the box",
    );
  });
});

describe("cleanGift", () => {
  it("trims text for sending, and refuses an invalid box", () => {
    const clean = cleanGift(gift({ to: "  Noor ", objects: [{ ...LETTER, signoff: " Love " }] }));
    expect(clean?.to).toBe("Noor");
    expect(clean?.objects[0]).toMatchObject({ signoff: "Love" });
    expect(cleanGift(gift({ objects: [] }))).toBeNull();
  });
});
