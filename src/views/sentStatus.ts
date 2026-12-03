/**
 * Where a sent gift stands, for the list of gifts sent from this browser:
 * opened or not, how much has come back, or gone (gifts are deleted after
 * 60 days). Two small reads per gift: the gift itself and its room's log.
 * No DOM here: runs in tests.
 */
import { z } from "zod";
import { API, PHASES } from "../../shared/protocol";
import { loadGift, type FetchLike } from "../gift/api";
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

const EventsShape = z.object({
  phase: z.enum(PHASES),
  events: z.array(z.object({ k: z.string() }).passthrough()),
});

export async function checkSent(id: string, options: { fetch?: FetchLike; signal?: AbortSignal } = {}): Promise<SentStatus> {
  const loaded = await loadGift(id, options);
  if (loaded.kind === "missing") return { kind: "cleared" };
  if (loaded.kind === "failed") return { kind: "unknown" };
  if (loaded.kind === "locked") return { kind: "locked", openAt: loaded.openAt };
  // Only without this browser's owner key; the list is of gifts it made, so rare.
  if (loaded.kind === "limitReached") return { kind: "unknown" };

  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  try {
    const response = await doFetch(API.roomEvents(id), { headers: { accept: "application/json" }, signal: options.signal });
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
