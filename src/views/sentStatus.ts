/**
 * Where a sent gift stands, for the list of gifts sent from this browser:
 * opened or not, how much has come back, or gone (gifts are deleted after
 * 30 days (GIFT_LIMITS.keepDays), or by their sender). Two small reads per gift: the gift itself
 * and its room's log. With the sender's key the gift is read as its owner,
 * so checking never takes one of a limited gift's places. Also the sender's
 * delete. No DOM here: runs in tests.
 */
import { z } from "zod";
import { GIFT_API, GIFT_HEADERS } from "../../shared/gift";
import { API, PHASES } from "../../shared/protocol";
import { readGiftLoad, type FetchLike, type GiftLoad } from "../gift/api";
import { applySync, isOpened } from "./activity";

export type SentStatus =
  | { kind: "opened"; notes: number; reactions: number }
  | { kind: "waiting" }
  /** Time-locked and not yet openable. */
  | { kind: "locked"; openAt: string }
  /** The server no longer has it. */
  | { kind: "cleared" }
  /** The network or the server let us down. */
  | { kind: "unknown" };

interface Options {
  fetch?: FetchLike;
  signal?: AbortSignal;
  /** The sender's key, when this browser has one. */
  ownerKey?: string | null;
  now?: number;
}

const EventsShape = z.object({
  phase: z.enum(PHASES),
  events: z.array(z.object({ k: z.string() }).passthrough()),
});

function fetcher(options: Options): FetchLike {
  return options.fetch ?? ((url, init) => fetch(url, init));
}

async function loadAsSender(id: string, options: Options): Promise<GiftLoad> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.ownerKey) headers[GIFT_HEADERS.authorization] = `Bearer ${options.ownerKey}`;
  try {
    const response = await fetcher(options)(GIFT_API.gift(id), { headers, signal: options.signal });
    if (response.status === 404) return { kind: "missing" };
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      return { kind: "failed" };
    }
    return readGiftLoad(response.status, body);
  } catch {
    return { kind: "failed" };
  }
}

export async function checkSent(id: string, options: Options = {}): Promise<SentStatus> {
  const loaded = await loadAsSender(id, options);
  if (loaded.kind === "missing") return { kind: "cleared" };
  if (loaded.kind !== "gift" && loaded.kind !== "locked") return { kind: "unknown" };
  if (loaded.kind === "locked") return { kind: "locked", openAt: loaded.openAt };
  // Its sender is shown the whole gift even before its time; it is still shut to everyone else.
  const openAt = loaded.gift.openAt;
  if (openAt && new Date(openAt).getTime() > (options.now ?? Date.now())) return { kind: "locked", openAt };

  try {
    const response = await fetcher(options)(API.roomEvents(id), { headers: { accept: "application/json" }, signal: options.signal });
    if (!response.ok) throw new Error(String(response.status));
    const body = EventsShape.parse(await response.json());
    // The log's entries are the room's own events; applySync ignores kinds it doesn't know.
    const activity = applySync(loaded.state, body.events as never, body.phase);
    if (!isOpened(activity)) return { kind: "waiting" };
    const notes = activity.entries.filter((e) => e.kind === "note").length;
    const reactions = activity.entries.filter((e) => e.kind === "reacted").length;
    return { kind: "opened", notes, reactions };
  } catch {
    // The gift loaded; only the room's log didn't. What the stored state says still counts.
    const activity = applySync(loaded.state, [], "wrapped");
    return isOpened(activity) ? { kind: "opened", notes: 0, reactions: 0 } : { kind: "unknown" };
  }
}

export type DeleteResult = "deleted" | "wrong_key" | "busy" | "failed";

/** Deletes a gift for good with its sender's key. A gift that is already gone counts as deleted. */
export async function deleteSent(id: string, ownerKey: string, options: Omit<Options, "ownerKey"> = {}): Promise<DeleteResult> {
  try {
    const response = await fetcher(options)(GIFT_API.gift(id), {
      method: "DELETE",
      headers: { [GIFT_HEADERS.authorization]: `Bearer ${ownerKey}` },
      signal: options.signal,
    });
    if (response.status === 204 || response.status === 404) return "deleted";
    if (response.status === 401 || response.status === 403) return "wrong_key";
    if (response.status === 429) return "busy";
    return "failed";
  } catch {
    return "failed";
  }
}
