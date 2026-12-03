/**
 * Turns one parsed `data:` payload into a GenerateEvent, or null when it is
 * not one. Everything from the network is checked against the shared
 * schemas before it can reach the draft.
 */
import { z } from "zod";
import {
  GENERATE_STEPS,
  Gift,
  GiftObject,
  Wrapping,
  type GenerateErrorCode,
  type GenerateEvent,
} from "../../shared/gift";

const ERROR_CODES = ["bad_request", "declined", "rate_limited", "unavailable"] as const satisfies readonly GenerateErrorCode[];

const EventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), step: z.enum(GENERATE_STEPS), status: z.enum(["started", "done"]) }),
  z.object({ type: z.literal("letter-delta"), text: z.string() }),
  z.object({ type: z.literal("wrapping"), wrapping: Wrapping }),
  z.object({ type: z.literal("object"), object: GiftObject }),
  z.object({ type: z.literal("done"), gift: Gift, source: z.enum(["model", "template"]) }),
]);

export function toGenerateEvent(value: unknown): GenerateEvent | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.type === "error") {
    // An error is always worth showing, even with a code this build does not know.
    const code = ERROR_CODES.find((c) => c === record.code) ?? "unavailable";
    const message = typeof record.message === "string" ? record.message : "";
    return { type: "error", code, message };
  }
  const parsed = EventSchema.safeParse(value);
  return parsed.success ? (parsed.data as GenerateEvent) : null;
}

/** Parses the text of one data line. */
export function parseEventData(data: string): GenerateEvent | null {
  try {
    return toGenerateEvent(JSON.parse(data));
  } catch {
    return null;
  }
}
