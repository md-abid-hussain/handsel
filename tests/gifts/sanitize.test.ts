import { describe, expect, it } from "vitest";
import { GIFT_LIMITS, Tune } from "../../shared/gift.ts";
import {
  checkCoupons,
  checkTune,
  checkWrapping,
  clampWords,
  countWords,
  fixSignoff,
  LETTER_WORD_LIMIT,
  LetterStream,
  tuneProblem,
} from "../../netlify/server/gifts/sanitize.ts";
import {
  chunkText,
  templateCoupons,
  templateLetter,
  templatesFitLimits,
  templateWrapping,
} from "../../netlify/server/gifts/templates.ts";
import { LETTER_LENGTH } from "../../netlify/server/gifts/prompts.ts";
import { GOOD_TUNE, GOOD_TUNE_NOTES, REQUEST } from "./helpers.ts";

function feed(stream: LetterStream, chunks: string[]): string {
  return chunks.map((c) => stream.push(c)).join("");
}

/** Splits text at every position in turn, and into single characters. */
function splits(text: string): string[][] {
  const out: string[][] = [[...text]];
  for (let i = 1; i < text.length; i += 3) out.push([text.slice(0, i), text.slice(i)]);
  return out;
}

describe("LetterStream", () => {
  const letter = "  \nDear Ammi,\n\nYour roses <3 are the best on the street.\n\nThank you for every song.  \n<signoff>Love, Sam</signoff>\n";
  const body = "Dear Ammi,\n\nYour roses <3 are the best on the street.\n\nThank you for every song.";

  it("emits deltas that concatenate to the body however the text is split", () => {
    for (const chunks of splits(letter)) {
      const stream = new LetterStream();
      const sent = feed(stream, chunks);
      expect(sent).toBe(body);
      expect(stream.finish("Sam")).toEqual({ body, signoff: "Love, Sam" });
    }
  });

  it("never emits a marker, even split across pieces", () => {
    const stream = new LetterStream();
    const sent = feed(stream, ["Dear Ammi, a long enough letter to count as one.", "<", "sig", "noff>", "Hugs</signoff>"]);
    expect(sent).toBe("Dear Ammi, a long enough letter to count as one.");
    expect(sent).not.toContain("<");
  });

  it("declines on the decline marker and emits nothing", () => {
    for (const chunks of splits("<decline/>")) {
      const stream = new LetterStream();
      expect(feed(stream, chunks)).toBe("");
      expect(stream.declined).toBe(true);
      expect(stream.finish("Sam")).toBeNull();
    }
    const spaced = new LetterStream();
    feed(spaced, ["  <decline />"]);
    expect(spaced.declined).toBe(true);
  });

  it("uses the fallback sign-off when the model's is missing or too long", () => {
    const text = "Dear Ammi, this letter is long enough to keep around.";
    const noSignoff = new LetterStream();
    feed(noSignoff, [text]);
    expect(noSignoff.finish("Sam")).toEqual({ body: text, signoff: "Sam" });
    const long = new LetterStream();
    feed(long, [text, `<signoff>${"x".repeat(GIFT_LIMITS.letterSignoff + 1)}</signoff>`]);
    expect(long.finish("Sam")?.signoff).toBe("Sam");
    const unclosed = new LetterStream();
    feed(unclosed, [text, "<signoff>Warmly, Sam"]);
    expect(unclosed.finish("Sam")?.signoff).toBe("Warmly, Sam");
  });

  it("rejects letters that are too short", () => {
    const stream = new LetterStream();
    feed(stream, ["Hi Ammi.<signoff>Sam</signoff>"]);
    expect(stream.finish("Sam")).toBeNull();
  });

  it("never trims a letter that runs past the limit: it reports it as too long", () => {
    const sentence = "You make every ordinary day feel a little brighter. ";
    const stream = new LetterStream();
    const sent = feed(stream, chunkText(sentence.repeat(20)));
    expect(stream.tooLong).toBe(true);
    expect(sent.length).toBeLessThanOrEqual(GIFT_LIMITS.letterBody);
    expect(stream.finish("Sam")).toBeNull();
    // More text after that sends nothing.
    expect(stream.push("More.")).toBe("");
  });

  it("accepts a letter of exactly the limit", () => {
    const body = `Dear Ammi, ${"x".repeat(GIFT_LIMITS.letterBody - 12)}.`;
    expect(body).toHaveLength(GIFT_LIMITS.letterBody);
    const stream = new LetterStream();
    expect(feed(stream, [body, "\n<signoff>Love,</signoff>"])).toBe(body);
    expect(stream.tooLong).toBe(false);
    expect(stream.finish("Sam")).toEqual({ body, signoff: "Love," });
  });

  it("drops a letter over the limit even when the signoff closes it in one piece", () => {
    const stream = new LetterStream();
    feed(stream, ["word ".repeat(200), "<signoff>Love,</signoff>"]);
    expect(stream.tooLong).toBe(true);
    expect(stream.finish("Sam")).toBeNull();
  });
});

describe("clamping helpers", () => {
  it("clamps at word boundaries", () => {
    expect(clampWords("short", 10)).toBe("short");
    expect(clampWords("one two three four", 12)).toBe("one two");
    expect(clampWords("onelongwordwithoutspaces", 10)).toBeNull();
  });

  it("counts words for length reports", () => {
    expect(countWords("  Dear Ammi,\n\nThank you.  ")).toBe(4);
    expect(countWords("")).toBe(0);
  });
});

describe("checkWrapping", () => {
  it("accepts a choice from the sets", () => {
    expect(checkWrapping({ suitable: true, paper: "dots", ribbon: "blush", melody: "bouncy" })).toEqual({
      kind: "ok",
      value: { paper: "dots", ribbon: "blush", melody: "bouncy" },
    });
  });

  it("rejects anything outside the sets and declines when unsuitable", () => {
    expect(checkWrapping({ suitable: true, paper: "plaid", ribbon: "blush", melody: "bouncy" }).kind).toBe("invalid");
    expect(checkWrapping({ paper: "dots" }).kind).toBe("invalid");
    expect(checkWrapping({ suitable: false, paper: "dots", ribbon: "blush", melody: "bouncy" }).kind).toBe("declined");
  });
});

describe("checkCoupons", () => {
  it("keeps 2 to 4 clean promises", () => {
    const five = ["a walk", "a talk", "a song", "a meal", "a nap"];
    const result = checkCoupons({ suitable: true, title: "Yours", promises: five });
    expect(result).toEqual({ kind: "ok", value: { title: "Yours", promises: five.slice(0, 4) } });
  });

  it("drops promises about money, purchases or medicine", () => {
    const result = checkCoupons({
      suitable: true,
      title: "Yours",
      promises: ["$20 for coffee", "I'll pay for dinner", "A gift card", "Driving you to the doctor", "A long walk", "A slow breakfast"],
    });
    expect(result).toEqual({ kind: "ok", value: { title: "Yours", promises: ["A long walk", "A slow breakfast"] } });
  });

  it("is invalid with fewer than two usable promises or an empty title", () => {
    expect(checkCoupons({ suitable: true, title: "Yours", promises: ["A walk", "buy a car"] }).kind).toBe("invalid");
    expect(checkCoupons({ suitable: true, title: "   ", promises: ["A walk", "A talk"] }).kind).toBe("invalid");
  });

  it("strips quotes and list markers", () => {
    const result = checkCoupons({ suitable: true, title: '"Yours"', promises: ["1. A walk", "• A talk", "'A song'"] });
    expect(result).toEqual({ kind: "ok", value: { title: "Yours", promises: ["A walk", "A talk", "A song"] } });
  });
});

describe("tune checks", () => {
  it("accepts a good tune and converts it to the Tune schema", () => {
    const result = checkTune(GOOD_TUNE);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(Tune.safeParse(result.value).success).toBe(true);
    expect(result.value.notes).toEqual(GOOD_TUNE_NOTES);
  });

  const withNotes = (notes: Array<[number | null, number]>) => ({ ...GOOD_TUNE, notes: notes.map(([degree, beats]) => ({ degree, beats })) });

  it("requires the last note to be the tonic", () => {
    const notes = [...GOOD_TUNE_NOTES.slice(0, -1), [4, 3]] as Array<[number | null, number]>;
    expect(checkTune(withNotes(notes))).toEqual({ kind: "invalid", reason: "does not end on the tonic" });
    expect(checkTune(withNotes([...GOOD_TUNE_NOTES.slice(0, -1), [7, 3]])).kind).toBe("ok");
    expect(checkTune(withNotes([...GOOD_TUNE_NOTES, [null, 1]])).kind).toBe("ok");
    const penta = { ...withNotes([...GOOD_TUNE_NOTES.slice(0, -1), [5, 3]]), scale: "pentatonic" };
    expect(checkTune(penta).kind).toBe("ok");
  });

  it("rejects wild leaps, wide ranges, too many rests and too few notes", () => {
    const leap = GOOD_TUNE_NOTES.map(([d, b], i): [number | null, number] => (i === 3 ? [10, b] : [d, b]));
    expect(checkTune(withNotes(leap))).toMatchObject({ kind: "invalid" });
    const rests = GOOD_TUNE_NOTES.map(([d, b], i): [number | null, number] => (i % 2 === 1 ? [null, b] : [d, b]));
    expect(checkTune(withNotes(rests))).toEqual({ kind: "invalid", reason: "too many rests" });
    expect(checkTune(withNotes(GOOD_TUNE_NOTES.slice(0, 10))).kind).toBe("invalid");
    const wide: Array<[number | null, number]> = [
      [-4, 1], [0, 1], [4, 1], [8, 1], [11, 1], [7, 1], [4, 1], [0, 1], [-3, 1], [0, 1], [3, 1], [0, 2],
    ];
    expect(tuneProblem({ scale: "major", root: 60, bpm: 90, notes: wide } as Tune)).toBe("range too wide");
  });

  it("rejects degrees and lengths outside the schema", () => {
    expect(checkTune(withNotes([...GOOD_TUNE_NOTES.slice(0, -1), [12, 3]])).kind).toBe("invalid");
    expect(checkTune(withNotes([...GOOD_TUNE_NOTES.slice(0, -1), [0, 4]])).kind).toBe("invalid");
    expect(checkTune({ ...GOOD_TUNE, notes: [...GOOD_TUNE.notes.slice(0, -1), { degree: 0.5, beats: 3 }] }).kind).toBe("invalid");
    const tooLong = Array.from({ length: 41 }, (_, i): [number | null, number] => [i % 3, 1]);
    expect(checkTune(withNotes([...tooLong.slice(0, -1), [0, 2]])).kind).toBe("invalid");
    expect(checkTune({ ...GOOD_TUNE, scale: "blues" }).kind).toBe("invalid");
  });

  it("clamps the key and speed, which is always safe", () => {
    const result = checkTune({ ...GOOD_TUNE, root: 90, bpm: 300 });
    expect(result.kind === "ok" && [result.value.root, result.value.bpm]).toEqual([72, 132]);
  });
});

describe("templates", () => {
  it("has enough parts, all within the limits at the longest names", () => {
    expect(templatesFitLimits()).toBe(true);
  });

  it("is deterministic per request and different for another", () => {
    expect(templateLetter(REQUEST)).toEqual(templateLetter(REQUEST));
    expect(templateCoupons(REQUEST)).toEqual(templateCoupons({ ...REQUEST, about: `  ${REQUEST.about.toUpperCase()} ` }));
    const others = ["walks", "crosswords", "baking bread", "old maps", "the sea"].map((about) => templateLetter({ ...REQUEST, about }).body);
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it("avoids the current choice on a re-roll", () => {
    const current = templateWrapping(REQUEST);
    const next = templateWrapping(REQUEST, current);
    expect(next.paper).not.toBe(current.paper);
    expect(next.ribbon).not.toBe(current.ribbon);
    expect(next.melody).not.toBe(current.melody);
    const letter = templateLetter(REQUEST);
    expect(templateLetter(REQUEST, letter.body).body).not.toBe(letter.body);
    const coupons = templateCoupons(REQUEST);
    expect(templateCoupons(REQUEST, coupons.promises).promises.some((p) => coupons.promises.includes(p))).toBe(false);
  });

  it("chunks text losslessly", () => {
    const text = "Dear Ammi,\n\nYour roses.  Thank you.";
    expect(chunkText(text).join("")).toBe(text);
  });
});

describe("fixSignoff", () => {
  const names = { to: "Ammi", from: "Priya" };

  it("keeps closing words, or closing words with the sender's own name", () => {
    expect(fixSignoff("With love,", names, "Warmly,")).toBe("With love,");
    expect(fixSignoff("All my love, Priya", names, "Warmly,")).toBe("All my love, Priya");
    expect(fixSignoff("Con cariño,", names, "Warmly,")).toBe("Con cariño,");
    expect(fixSignoff("Love, your big sister", names, "Warmly,")).toBe("Love, your big sister");
  });

  it("drops a name that is not the sender's, such as one copied from an example", () => {
    expect(fixSignoff("With love, Sam", names, "Warmly,")).toBe("With love,");
    expect(fixSignoff("Hugs, Mary Jane.", names, "Warmly,")).toBe("Hugs,");
  });

  it("replaces a sign-off that names the recipient, is empty, too long or marked up", () => {
    expect(fixSignoff("Love to Ammi", names, "Warmly,")).toBe("Warmly,");
    expect(fixSignoff("  ", names, "Warmly,")).toBe("Warmly,");
    expect(fixSignoff("x".repeat(GIFT_LIMITS.letterSignoff + 1), names, "Warmly,")).toBe("Warmly,");
    expect(fixSignoff("<b>Love</b>", names, "Warmly,")).toBe("Warmly,");
  });

  it("matches names as whole words, in any case", () => {
    expect(fixSignoff("love, PRIYA", names, "Warmly,")).toBe("love, PRIYA");
    // "Sam" inside another word is not a name.
    expect(fixSignoff("Same as always,", { to: "Sam", from: "Priya" }, "Warmly,")).toBe("Same as always,");
  });
});

describe("LetterStream and the prompt's own tags", () => {
  it("never shows a repeated tag, and marks the answer unusable", () => {
    for (const chunks of splits("<to>Mia</to>\n\nHi Mia, I hope you get a good game of chess soon.")) {
      const stream = new LetterStream();
      expect(feed(stream, chunks)).toBe("");
      expect(stream.problem).toBe("repeats the prompt's tags");
      expect(stream.finish("Jo")).toBeNull();
    }
  });

  it("still shows a heart made of a less-than sign", () => {
    const stream = new LetterStream();
    expect(feed(stream, ["Hi Mia, good luck at chess <", "3 from all of us here."])).toBe("Hi Mia, good luck at chess <3 from all of us here.");
    expect(stream.problem).toBeNull();
  });
});

describe("letter word limit", () => {
  it("stops a ramble that fits in 600 characters but runs past the word limit", () => {
    const words = Array.from({ length: LETTER_WORD_LIMIT + 1 }, () => "hi").join(" ");
    expect(words.length).toBeLessThan(GIFT_LIMITS.letterBody);
    const stream = new LetterStream();
    feed(stream, [`${words}.`]);
    expect(stream.tooLong).toBe(true);
    expect(stream.finish("Sam")).toBeNull();
  });

  it("allows a letter at the word limit, and sits well above what the prompt asks for", () => {
    const body = `Dear Ammi, ${Array.from({ length: LETTER_WORD_LIMIT - 2 }, () => "hi").join(" ")}.`;
    const stream = new LetterStream();
    feed(stream, [body]);
    expect(stream.finish("Sam")?.body).toBe(body);
    const promptMax = Number(/(\d+)$/.exec(LETTER_LENGTH.words)?.[1]);
    expect(promptMax).toBeLessThan(LETTER_WORD_LIMIT * 0.8);
  });
});
