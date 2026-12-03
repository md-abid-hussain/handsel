import { useCallback, useEffect, useRef, useState } from "react";
import { loadGift, type GiftLoad } from "../gift/api";

/**
 * `deleted`: the gift was there earlier on this page and now is not, so the
 * person who sent it deleted it (a gift that never existed stays `missing`).
 */
export type GiftLoading = { kind: "loading" } | { kind: "deleted" } | GiftLoad;

/** After a gift was seen on this page, a 404 means it was deleted. Exported for tests. */
export function afterLoad(before: GiftLoading, loaded: GiftLoad): GiftLoading {
  const wasThere = before.kind === "gift" || before.kind === "locked" || before.kind === "limitReached" || before.kind === "deleted";
  return loaded.kind === "missing" && wasThere ? { kind: "deleted" } : loaded;
}

/**
 * Loads a gift once per id. `retry` asks again (after a failure, or when the
 * time lock is up); a gift seen and then gone reads as deleted.
 */
export function useGift(id: string): { result: GiftLoading; retry(): void } {
  const [result, setResult] = useState<GiftLoading>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const last = useRef<GiftLoading>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    // Asking again keeps what is on screen until the answer comes.
    if (last.current.kind === "loading" || last.current.kind === "failed") setResult({ kind: "loading" });
    void loadGift(id, { signal: controller.signal }).then((loaded) => {
      if (controller.signal.aborted) return;
      const next = afterLoad(last.current, loaded);
      last.current = next;
      setResult(next);
    });
    return () => controller.abort();
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { result, retry };
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * "Friday 25 December at 09:00", in the reader's own language and time zone;
 * "today at 15:56" or "tomorrow at 09:00" when it is that close.
 */
export function formatOpenAt(iso: string, now: Date = new Date()): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "a later date";
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(when);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(when, now)) return `today at ${time}`;
  if (sameDay(when, tomorrow)) return `tomorrow at ${time}`;
  const day = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(when);
  return `${day} at ${time}`;
}

/** The same, to follow "opens": "on Friday 25 December at 09:00", or "today at 15:56". */
export function opensWhen(iso: string, now: Date = new Date()): string {
  const said = formatOpenAt(iso, now);
  return said.startsWith("today ") || said.startsWith("tomorrow ") || said === "a later date" ? said : `on ${said}`;
}

/**
 * Whether the gift on screen has been deleted by its sender. The live room
 * says so when it closes for good ("gone"); and whenever the connection
 * drops, the gift is asked for once more, since a 404 then means the same.
 */
export function useDeleted(id: string, live: { status: string; error: string | null }): boolean {
  const [deleted, setDeleted] = useState(false);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (live.error === "gone") setDeleted(true);
  }, [live.error]);

  useEffect(() => {
    if (live.status === "open") {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current || (live.status !== "reconnecting" && live.status !== "closed")) return;
    wasOpen.current = false;
    const controller = new AbortController();
    void loadGift(id, { signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted && loaded.kind === "missing") setDeleted(true);
    });
    return () => controller.abort();
  }, [id, live.status]);

  return deleted;
}
