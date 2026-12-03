/**
 * What a stored gift keeps back from the public: ticket codes and links, and
 * the answers that guard them (only as salted hashes). The public gift that
 * anyone with the link can load carries `code: ""`, `url: ""` and a `sealed`
 * flag saying which of them exist.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Gift, GiftObject, TicketObject } from "../../../shared/gift.ts";

export const AnswerHash = z.object({ salt: z.string(), hash: z.string() });
export type AnswerHash = z.infer<typeof AnswerHash>;

export const TicketSecret = z.object({
  code: z.string(),
  url: z.string(),
  answer: AnswerHash.optional(),
});
export type TicketSecret = z.infer<typeof TicketSecret>;

export const GiftSecret = z.object({ tickets: z.record(z.string(), TicketSecret) });
export type GiftSecret = z.infer<typeof GiftSecret>;

/**
 * Answers are compared loosely: case, spacing and punctuation do not matter
 * ("Mrs. Patel" = "mrs patel"). Letters with accents are kept as written.
 */
export function normaliseAnswer(answer: string): string {
  return answer
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{P}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function digest(salt: string, normalised: string): string {
  return createHash("sha256").update(`${salt}\n${normalised}`, "utf8").digest("hex");
}

/** A salted SHA-256 of the normalised answer; the answer itself is never stored. */
export function hashAnswer(answer: string, salt = randomBytes(16).toString("hex")): AnswerHash {
  return { salt, hash: digest(salt, normaliseAnswer(answer)) };
}

export function answerMatches(answer: string, stored: AnswerHash): boolean {
  const given = Buffer.from(digest(stored.salt, normaliseAnswer(answer)), "hex");
  const expected = Buffer.from(stored.hash, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function isTicket(object: GiftObject): object is TicketObject {
  return object.type === "ticket";
}

/** Tickets with a question lock whose answer is missing (or only punctuation). */
export function missingAnswers(gift: Gift, answers: Record<string, string> = {}): string[] {
  return gift.objects
    .filter(isTicket)
    .filter((t) => t.lock?.kind === "question" && normaliseAnswer(answers[t.id] ?? "") === "")
    .map((t) => t.id);
}

/**
 * Splits a gift into what may be shown and what must be kept back. Tickets
 * without a lock (from older clients) become scratch-locked. Tickets already
 * sealed keep their existing secret, so sealing twice changes nothing.
 */
export function sealGift(
  gift: Gift,
  answers: Record<string, string> = {},
  previous: GiftSecret = { tickets: {} },
): { gift: Gift; secret: GiftSecret } {
  const tickets: Record<string, TicketSecret> = {};
  const objects = gift.objects.map((object): GiftObject => {
    if (!isTicket(object)) return object;
    const kept = previous.tickets[object.id];
    const code = kept && object.code === "" ? kept.code : object.code;
    const url = kept && object.url === "" ? kept.url : object.url;
    const lock = object.lock ?? { kind: "scratch" as const };
    const secret: TicketSecret = { code, url };
    if (lock.kind === "question") {
      const answer = answers[object.id];
      if (answer !== undefined && normaliseAnswer(answer) !== "") secret.answer = hashAnswer(answer);
      else if (kept?.answer) secret.answer = kept.answer;
    }
    tickets[object.id] = secret;
    return { ...object, code: "", url: "", lock, sealed: { code: code !== "", url: url !== "" } };
  });
  return { gift: { ...gift, objects }, secret: { tickets } };
}

/* ---------- The sender's key, and places ---------- */

/** 256 random bits, base64url (43 characters). Returned to the sender once; only a hash is kept. */
export function newOwnerKey(): string {
  return randomBytes(32).toString("base64url");
}

/** A bearer key as the server accepts it: base64url, of a sane length. */
export const OWNER_KEY_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;

/** Salted SHA-256 of the key exactly as given (a key is case-sensitive, so it is not normalised). */
export function hashOwnerKey(key: string, salt = randomBytes(16).toString("hex")): AnswerHash {
  return { salt, hash: createHash("sha256").update(`owner\n${salt}\n${key}`, "utf8").digest("hex") };
}

export function ownerKeyMatches(key: string, stored: AnswerHash): boolean {
  const given = Buffer.from(hashOwnerKey(key, stored.salt).hash, "hex");
  const expected = Buffer.from(stored.hash, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A browser's place in a limited gift, as a salted hash of its client id: the id itself is never kept. */
export function placeHash(salt: string, clientId: string): string {
  return createHash("sha256").update(`place\n${salt}\n${clientId}`, "utf8").digest("base64url").slice(0, 32);
}

export function newSalt(): string {
  return randomBytes(16).toString("hex");
}
