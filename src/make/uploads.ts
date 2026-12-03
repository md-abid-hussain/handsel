/**
 * Photos on their way to the server. Lives above the step screens, so a
 * photo keeps uploading while the giver moves on to another step.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import { GIFT_LIMITS } from "../../shared/gift";
import { newObjectId, type Action } from "./draft";
import { preparePhoto, rememberLocal, uploadMedia, type UploadProblem } from "./media";

export interface PendingPhoto {
  id: string;
  name: string;
  /** Shown while it is prepared and sent. */
  preview: string;
  status: "preparing" | "sending" | "failed";
  /** 0 to 1 while sending. */
  progress: number;
  problem: UploadProblem | null;
}

export interface PhotoUploads {
  pending: PendingPhoto[];
  /** Starts sending these; returns how many were left out because the box was full. */
  add(files: File[], room: number): number;
  retry(id: string): void;
  remove(id: string): void;
}

export function usePhotoUploads(dispatch: Dispatch<Action>): PhotoUploads {
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const files = useRef(new Map<string, File>());
  const stops = useRef(new Map<string, AbortController>());

  const patch = useCallback((id: string, change: Partial<PendingPhoto>) => {
    setPending((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));
  }, []);

  const send = useCallback(
    async (id: string) => {
      const file = files.current.get(id);
      if (!file) return;
      const stop = new AbortController();
      stops.current.set(id, stop);
      patch(id, { status: "preparing", progress: 0, problem: null });
      let photo: Blob;
      try {
        photo = await preparePhoto(file, GIFT_LIMITS.photoBytes);
      } catch (error) {
        if (!stop.signal.aborted) patch(id, { status: "failed", problem: error instanceof Error && error.message === "too large" ? "too_large" : "unreadable" });
        return;
      }
      if (stop.signal.aborted) return;
      patch(id, { status: "sending" });
      const result = await uploadMedia("photo", photo, { signal: stop.signal, onProgress: (progress) => patch(id, { progress }) });
      if (stop.signal.aborted) return;
      stops.current.delete(id);
      if (!result.ok) {
        patch(id, { status: "failed", problem: result.problem });
        return;
      }
      rememberLocal(result.key, URL.createObjectURL(photo));
      files.current.delete(id);
      setPending((list) => list.filter((p) => p.id !== id));
      dispatch({ type: "add-photo", id, key: result.key });
    },
    [dispatch, patch],
  );

  const add = useCallback(
    (chosen: File[], room: number) => {
      const taken = chosen.slice(0, Math.max(0, room));
      const fresh = taken.map((file) => {
        const id = newObjectId();
        files.current.set(id, file);
        return { id, name: file.name, preview: URL.createObjectURL(file), status: "preparing" as const, progress: 0, problem: null };
      });
      if (fresh.length > 0) {
        setPending((list) => [...list, ...fresh]);
        // One after another, so the photos land in the box in the order they were chosen.
        void (async () => {
          for (const item of fresh) await send(item.id);
        })();
      }
      return chosen.length - taken.length;
    },
    [send],
  );

  const remove = useCallback((id: string) => {
    stops.current.get(id)?.abort();
    stops.current.delete(id);
    files.current.delete(id);
    setPending((list) => list.filter((p) => p.id !== id));
  }, []);

  useEffect(() => {
    const running = stops.current;
    return () => running.forEach((stop) => stop.abort());
  }, []);

  return { pending, add, retry: (id) => void send(id), remove };
}
