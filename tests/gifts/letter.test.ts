import { describe, expect, it } from "vitest";
import { GIFT_LIMITS, type GenerateEvent, type LetterObject } from "../../shared/gift.ts";
import { LETTER_TEMPLATES } from "../../netlify/server/gifts/templates.ts";
import { doneGift, FakeModel, GOOD_BRIEF, GOOD_LETTER_BODY, letterText, readSse, REQUEST, setup } from "./helpers.ts";

/** A letter of about 110 words, like the one the audit saw. */
const LONG_CHUNKS = [
  "Dear Ammi,\n\n",
  ...Array.from({ length: 12 }, () => "You make every ordinary day feel a little brighter and warmer. "),
  "\n<signoff>With love,</signoff>",
];

function letterOf(events: GenerateEvent[]): LetterObject {
  const letter = doneGift(events).gift.objects.find((o): o is LetterObject => o.type === "letter");
  if (!letter) throw new Error("no letter");
  return letter;
}

function letterStarts(events: GenerateEvent[]): number {
  return events.filter((e) => e.type === "step" && e.step === "letter" && e.status === "started").length;
}

describe("letter length", () => {
  it("stops a letter that runs past the limit and asks again, shorter, instead of trimming it", async () => {
    const fake = new FakeModel().on("letter", { kind: "text", chunks: LONG_CHUNKS });
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/generate", REQUEST));

    const calls = fake.callsFor("letter");
    expect(calls).toHaveLength(2);
    const prompts = calls.map((c) => c.params.messages[0]!.content as string);
    expect(prompts[0]).not.toContain("This is a second try, so keep it especially short");
    expect(prompts[1]).toContain("This is a second try, so keep it especially short");
    // The long answer was cut off early rather than waited for.
    expect(calls[0]!.signal?.aborted).toBe(true);

    expect(letterStarts(events)).toBe(2);
    expect(letterOf(events).body).toBe(GOOD_LETTER_BODY);
    expect(letterText(events)).toBe(GOOD_LETTER_BODY);
    expect(doneGift(events).source).toBe("model");
    for (const e of events) if (e.type === "letter-delta") expect(e.text.length).toBeLessThanOrEqual(GIFT_LIMITS.letterBody);
  });

  it("uses a whole hand-written letter, never a trimmed one, when both tries run long", async () => {
    const long = { kind: "text", chunks: LONG_CHUNKS } as const;
    const fake = new FakeModel().on("letter", long, long);
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/generate", REQUEST));
    const letter = letterOf(events);
    const templates = LETTER_TEMPLATES.map((t) => t.replaceAll("{to}", REQUEST.to));
    expect(templates).toContain(letter.body);
    expect(letterText(events)).toBe(letter.body);
    expect(doneGift(events).source).toBe("template");
  });
});

describe("letter sign-off", () => {
  it("drops a name in the sign-off that is not the sender's", async () => {
    const fake = new FakeModel().on("letter", {
      kind: "text",
      chunks: ["Dear Ammi,\n\nThank you for every song you hum in the garden.", "\n<signoff>With love, Sam</signoff>"],
    });
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/generate", { ...REQUEST, from: "Priya" }));
    expect(letterOf(events).signoff).toBe("With love,");
  });

  it("keeps a sign-off that already holds the sender's name, so the name is not printed twice", async () => {
    const { post } = setup();
    const { events } = await readSse(await post("/generate", REQUEST));
    expect(letterOf(events).signoff).toBe("With love, Sam");
  });

  it("gives hand-written letters a sign-off without a name", async () => {
    const { post } = setup({ fake: null });
    const { events } = await readSse(await post("/generate", REQUEST));
    const { signoff } = letterOf(events);
    expect(signoff).toMatch(/,$/);
    expect(signoff).not.toContain("Sam");
  });
});

describe("letter that repeats the prompt's tags", () => {
  it("is never shown and is asked for again", async () => {
    const fake = new FakeModel().on("letter", {
      kind: "text",
      chunks: ["<to>Ammi</to>\n\nHi Ammi,", " a letter that should never reach the screen."],
    });
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/generate", REQUEST));
    expect(fake.callsFor("letter")).toHaveLength(2);
    expect(events.some((e) => e.type === "letter-delta" && e.text.includes("<"))).toBe(false);
    expect(letterOf(events).body).toBe(GOOD_LETTER_BODY);
  });
});

describe("the brief, end to end", () => {
  const promptOf = (fake: FakeModel, step: "letter" | "coupons" | "brief" | "wrapping") =>
    fake.callsFor(step)[0]!.params.messages[0]!.content as string;

  it("reads the brief in the first call and writes the letter and coupons from it", async () => {
    const seen: unknown[] = [];
    const fake = new FakeModel();
    const { post } = setup({ fake, onBrief: (b) => seen.push(b) });
    await readSse(await post("/generate", REQUEST));
    expect(fake.calls.map((c) => c.step)).toEqual(["wrapping", "letter", "coupons", "tune"]);
    for (const step of ["letter", "coupons"] as const) {
      expect(promptOf(fake, step)).toContain("tone: warm and gentle");
      expect(promptOf(fake, step)).toContain("- grows roses");
      expect(promptOf(fake, step)).toContain("relationship: not stated");
    }
    expect(seen).toEqual([GOOD_BRIEF]);
  });

  it("asks each part with its own effort", async () => {
    const fake = new FakeModel();
    const { post } = setup({ fake });
    await readSse(await post("/generate", REQUEST));
    const effort = Object.fromEntries(fake.calls.map((c) => [c.step, c.params.output_config?.effort]));
    expect(effort).toEqual({ wrapping: "high", letter: "high", coupons: "high", tune: "low" });
  });

  it("reuses the brief on a re-roll instead of reading the description again", async () => {
    const fake = new FakeModel();
    const { post } = setup({ fake });
    const { gift } = doneGift((await readSse(await post("/generate", REQUEST))).events);
    await readSse(await post("/reroll", { gift, about: REQUEST.about, target: "letter" }));
    expect(fake.callsFor("brief")).toHaveLength(0);
    expect(fake.callsFor("letter")[1]!.params.messages[0]!.content).toContain("- hums old film songs");
  });

  it("writes from the description alone when the first call failed", async () => {
    const fake = new FakeModel().on("wrapping", { kind: "error", error: new Error("down") }, { kind: "error", error: new Error("down") });
    const { post } = setup({ fake });
    const { events } = await readSse(await post("/generate", REQUEST));
    expect(doneGift(events).source).toBe("template");
    expect(promptOf(fake, "letter")).not.toContain("<brief>");
    expect(promptOf(fake, "letter")).toContain("from what the description states");
  });

  it("declines a re-roll when the brief says the description is unsuitable", async () => {
    const fake = new FakeModel().on("brief", { kind: "json", value: { ...GOOD_BRIEF, suitable: false } });
    const { post } = setup({ fake });
    const gift = {
      v: 1,
      to: "Ammi",
      from: "Sam",
      wrapping: { paper: "dots", ribbon: "navy", melody: "lullaby", tune: null },
      objects: [{ type: "coupons", id: "cou1", title: "Old", promises: ["A walk", "A talk"] }],
    };
    const { events } = await readSse(await post("/reroll", { gift, about: REQUEST.about, target: "coupons" }));
    expect(events.at(-1)).toMatchObject({ type: "error", code: "declined" });
    expect(fake.callsFor("coupons")).toHaveLength(0);
  });
});
