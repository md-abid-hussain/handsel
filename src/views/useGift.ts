import { useCallback, useEffect, useState } from "react";
import { loadGift, type GiftLoad } from "../gift/api";

export type GiftLoading = { kind: "loading" } | GiftLoad;

/** Loads a gift once per id; `retry` asks again after a failure. */
export function useGift(id: string): { result: GiftLoading; retry(): void } {
  const [result, setResult] = useState<GiftLoading>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult({ kind: "loading" });
    void loadGift(id, { signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) setResult(loaded);
    });
    return () => controller.abort();
  }, [id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { result, retry };
}

/** "Friday 25 December at 09:00", in the reader's own language and time zone. */
export function formatOpenAt(iso: string): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "a later date";
  const day = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(when);
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(when);
  return `${day} at ${time}`;
}
