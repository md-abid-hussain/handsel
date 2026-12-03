/**
 * Talks to the server: streams the making (or re-making) of a box, and
 * saves the finished one. In development, `?mock` in the address swaps the
 * network for a pretend server (see mock.ts) so the flow works without one.
 */
import { GIFT_API, type GenerateErrorCode, type GenerateEvent, type Gift } from "../../shared/gift";
import { ROOM_ID_PATTERN } from "../../shared/protocol";
import type { StreamError } from "./draft";
import { parseEventData } from "./events";
import { createSseParser } from "./sse";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

let mockFetch: Promise<Fetch> | null = null;

/** True in development when the address has `?mock`: nothing leaves the browser. */
export function isMock(): boolean {
  return import.meta.env.DEV && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mock") !== null;
}

async function pickFetch(): Promise<Fetch> {
  if (import.meta.env.DEV) {
    const variant = new URLSearchParams(window.location.search).get("mock");
    if (variant !== null) {
      mockFetch ??= import("./mock").then((m) => m.createMockFetch(variant));
      return mockFetch;
    }
  }
  return (url, init) => window.fetch(url, init);
}

export type StreamResult = { kind: "ended" } | { kind: "aborted" } | { kind: "failed"; error: StreamError };

const KNOWN_CODES: readonly GenerateErrorCode[] = ["bad_request", "declined", "rate_limited", "unavailable"];

async function errorFromResponse(response: Response): Promise<StreamError> {
  let code: GenerateErrorCode | undefined;
  let message = "";
  try {
    const body = (await response.json()) as Record<string, unknown>;
    const said = body.code ?? body.error;
    code = KNOWN_CODES.find((c) => c === said);
    if (typeof body.message === "string") message = body.message;
  } catch {
    // Not JSON; the status says enough.
  }
  if (!code) {
    if (response.status === 429) code = "rate_limited";
    else if (response.status === 400 || response.status === 413 || response.status === 422) code = "bad_request";
    else code = "unavailable";
  }
  return { code, message };
}

/**
 * POSTs `body` and hands each streamed event to `onEvent` as it arrives.
 * Resolves once the stream has ended with `done` or `error` ("ended"), was
 * stopped through `signal` ("aborted"), or failed before it could end.
 */
export async function streamEvents(
  url: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: GenerateEvent) => void,
): Promise<StreamResult> {
  let finished = false;
  // Whether the server answered at all: a draft that never started didn't "drop".
  let reached = false;
  try {
    const doFetch = await pickFetch();
    const response = await doFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal,
    });
    reached = true;
    if (!response.ok) return { kind: "failed", error: await errorFromResponse(response) };
    if (!response.body) return { kind: "failed", error: { code: "unavailable", message: "" } };

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = createSseParser((data) => {
      if (finished) return;
      const event = parseEventData(data);
      if (!event) return;
      if (event.type === "done" || event.type === "error") finished = true;
      onEvent(event);
    });

    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
    if (finished) {
      reader.cancel().catch(() => {});
    } else {
      parser.push(decoder.decode());
      parser.end();
    }
    if (finished) return { kind: "ended" };
    return { kind: "failed", error: { code: "dropped", message: "" } };
  } catch {
    if (finished) return { kind: "ended" };
    if (signal.aborted) return { kind: "aborted" };
    return { kind: "failed", error: { code: reached ? "dropped" : "unavailable", message: "" } };
  }
}

/** `ownerKey`: the sender's key for deleting the gift later, when the server sends one. */
export type SaveResult = { ok: true; id: string; ownerKey: string | null } | { ok: false; reason: "offline" | "busy" | "refused" | "server" };

export async function saveGift(gift: Gift, answers: Record<string, string>, signal: AbortSignal): Promise<SaveResult> {
  try {
    const doFetch = await pickFetch();
    const response = await doFetch(GIFT_API.gifts, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.keys(answers).length > 0 ? { gift, answers } : { gift }),
      signal,
    });
    if (response.status === 429) return { ok: false, reason: "busy" };
    if (response.status === 400 || response.status === 413 || response.status === 422) return { ok: false, reason: "refused" };
    if (!response.ok) return { ok: false, reason: "server" };
    const body = (await response.json()) as { id?: unknown; ownerKey?: unknown };
    if (typeof body.id !== "string" || !ROOM_ID_PATTERN.test(body.id)) return { ok: false, reason: "server" };
    return { ok: true, id: body.id, ownerKey: typeof body.ownerKey === "string" ? body.ownerKey : null };
  } catch {
    return { ok: false, reason: "offline" };
  }
}
