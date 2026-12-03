import { ClientMessage, LIMITS } from "../../shared/protocol.ts";

/** Parses and validates one client frame; null when it is not acceptable. */
export function parseFrame(data: unknown): ClientMessage | null {
  if (typeof data !== "string") return null;
  if (data.length > LIMITS.maxMessageBytes) return null;
  if (Buffer.byteLength(data, "utf8") > LIMITS.maxMessageBytes) return null;
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  const result = ClientMessage.safeParse(json);
  return result.success ? result.data : null;
}

export function round4(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}

/** Drops control characters; the schema already trimmed and bounded it. */
export function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned || "Guest";
}

/** Keeps line breaks and tabs, drops other control characters. */
export function cleanNote(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
}
