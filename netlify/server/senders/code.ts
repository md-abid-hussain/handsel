/**
 * Sender codes: four words from SENDER_WORDS, about 44 bits. The server
 * never keeps a code. From it, a slow key derivation (scrypt) gives two
 * things: the id the sender's list is stored under, and the key that list is
 * encrypted with. Without the code, a copy of the store gives neither the
 * owner keys nor, short of trying codes at scrypt's pace, which code is which.
 */
import { randomInt, scrypt } from "node:crypto";
import { SENDER_WORDS } from "./words.ts";

const WORDS = new Set(SENDER_WORDS);
export const CODE_WORDS = 4;

/** A fresh code, e.g. "amber-otter-maple-seven". */
export function newSenderCode(): string {
  return Array.from({ length: CODE_WORDS }, () => SENDER_WORDS[randomInt(SENDER_WORDS.length)]).join("-");
}

/**
 * The code as the server knows it, from what a person typed or pasted: any
 * case, words separated by hyphens, spaces, dots or underscores. Null unless
 * it is exactly four known words.
 */
export function normaliseSenderCode(input: string | undefined | null): string | null {
  if (!input || input.length > 120) return null;
  const words = input.trim().toLowerCase().split(/[\s._-]+/).filter(Boolean);
  if (words.length !== CODE_WORDS || !words.every((w) => WORDS.has(w))) return null;
  return words.join("-");
}

/** scrypt's work factor. About 50 ms on a server core; tests may lower it. */
export interface ScryptCost {
  N: number;
  r: number;
  p: number;
}
export const DEFAULT_SCRYPT_COST: ScryptCost = { N: 2 ** 14, r: 8, p: 1 };

/**
 * A fixed salt: the list must be found from the code alone, so every code
 * uses the same one. Brute force is held back by scrypt's cost per guess.
 */
const SALT = "tear-here/sender-code/v1";

export interface CodeKeys {
  /** Where the list is stored (64 hex characters). */
  lookupId: string;
  /** AES-256-GCM key for the list. */
  key: Buffer;
}

export function deriveCodeKeys(code: string, cost: ScryptCost = DEFAULT_SCRYPT_COST): Promise<CodeKeys> {
  return new Promise((resolve, reject) => {
    scrypt(code, SALT, 64, { ...cost, maxmem: 256 * cost.N * cost.r }, (error, out) => {
      if (error) return reject(error);
      resolve({ lookupId: out.subarray(0, 32).toString("hex"), key: Buffer.from(out.subarray(32, 64)) });
    });
  });
}
