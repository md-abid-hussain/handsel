import { describe, expect, it } from "vitest";
import { GIFT_LIMITS } from "../../shared/gift.ts";
import {
  COUPONS_SCHEMA,
  couponsPrompt,
  FACT_RULES,
  LANGUAGE_RULE,
  LETTER_LENGTH,
  letterPrompt,
  NO_META_RULE,
  SIGNOFF_EXAMPLE,
  SYSTEM_PROMPT,
} from "../../netlify/server/gifts/prompts.ts";
import { SIGNOFF_TEMPLATES } from "../../netlify/server/gifts/templates.ts";
import { REQUEST } from "./helpers.ts";

describe("letter prompt", () => {
  it("asks for a letter well inside the hard limit, in sentences and words", () => {
    const prompt = letterPrompt(REQUEST);
    expect(prompt).toContain(`never more than ${LETTER_LENGTH.maxWords} words (about ${LETTER_LENGTH.approxChars} characters)`);
    expect(prompt).toContain(`3 to ${LETTER_LENGTH.maxSentences} short sentences`);
    // About 6 characters a word in English, so the word cap stays under the character cap.
    expect(LETTER_LENGTH.maxWords * 6).toBeLessThanOrEqual(LETTER_LENGTH.approxChars + 30);
    expect(LETTER_LENGTH.approxChars).toBeLessThan(GIFT_LIMITS.letterBody * 0.75);
    expect(prompt).not.toContain("Keep this one especially short");
  });

  it("asks a second try to be shorter still", () => {
    const tight = letterPrompt(REQUEST, undefined, true);
    expect(tight).toContain(`at most ${LETTER_LENGTH.tightSentences} sentences and ${LETTER_LENGTH.tightWords} words`);
    expect(LETTER_LENGTH.tightWords).toBeLessThan(LETTER_LENGTH.maxWords);
  });

  it("forbids invented or implied facts, and prefers a general letter when the description is thin", () => {
    const prompt = letterPrompt(REQUEST);
    expect(prompt).toContain("Every statement about the recipient, the giver or anyone else must come from the description");
    expect(prompt).toMatch(/no deaths, illnesses, break-ups, moves, distances, ages, jobs/);
    expect(prompt).toContain("Someone mentioned in the past tense has not necessarily died or stopped");
    expect(prompt).toContain("Do not say what the giver does, did or will do unless the description says so");
    expect(prompt).toContain("write a warm, general letter");
    expect(SYSTEM_PROMPT).toContain("Never invent or hint at facts about anyone");
  });

  it("shows a sign-off without any name, saying the name is added underneath", () => {
    const prompt = letterPrompt({ ...REQUEST, from: "Priya" });
    expect(prompt).toContain(`<signoff>${SIGNOFF_EXAMPLE}</signoff>`);
    expect(SIGNOFF_EXAMPLE).not.toMatch(/\p{Lu}\p{Ll}+$/u);
    expect(prompt).toContain("without any name");
    expect(prompt).toContain("The giver's name is printed under it automatically");
    expect(prompt).not.toContain("Sam</signoff>");
  });

  it("keeps the hand-written sign-offs to closing words with no name either", () => {
    for (const signoff of SIGNOFF_TEMPLATES) {
      expect(signoff).not.toContain("{from}");
      expect(signoff).not.toContain("{to}");
      expect(signoff.length).toBeLessThanOrEqual(GIFT_LIMITS.letterSignoff);
    }
  });
});

describe("coupons prompt", () => {
  it("forbids promises that assume facts the description does not state", () => {
    const prompt = couponsPrompt(REQUEST);
    expect(prompt).toContain("A promise must not assume anything the description does not state");
    expect(prompt).toContain("where there are none, keep the promises general");
  });
});

describe("letter prompt, assumptions seen in real drafts", () => {
  it("names the assumptions to avoid: gender, feelings, closeness, distance, repeated tags", () => {
    const prompt = letterPrompt(REQUEST);
    expect(prompt).toContain("Do not guess anyone's gender or a family role the description does not name");
    expect(prompt).toContain("Do not tell the recipient how they feel or what something means to them");
    expect(prompt).toContain("do not describe the friendship or family beyond the words given");
    expect(prompt).toContain("Do not suggest where the giver is, or whether the two live near or far");
    expect(prompt).toContain("do not repeat the <to>, <from> or <description> tags");
  });
});

describe("rules shared by the letter and the coupons", () => {
  it("gives both the fact rules, the language rule and the rule against answering the description", () => {
    for (const prompt of [letterPrompt(REQUEST), couponsPrompt(REQUEST)]) {
      for (const rule of [...FACT_RULES, LANGUAGE_RULE, NO_META_RULE]) expect(prompt).toContain(rule);
    }
    expect(FACT_RULES.join(" ")).toContain('no "the way she did"');
    expect(FACT_RULES.join(" ")).toContain("no video calls");
  });
});

describe("coupons language", () => {
  it("asks for the description's language first, before the promises", () => {
    expect(Object.keys(COUPONS_SCHEMA.properties)[0]).toBe("language");
    expect(COUPONS_SCHEMA.required).toContain("language");
    expect(couponsPrompt(REQUEST)).toContain('"language": first, name the language the words inside <description> are written in');
  });
});
