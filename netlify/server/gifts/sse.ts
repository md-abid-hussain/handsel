/**
 * Server-sent events over a POST response: one JSON object per `data:` line,
 * a `: keep-alive` comment whenever the stream has been quiet for a while, and
 * exactly one closing `done` or `error` event.
 */
import type { GenerateEvent } from "../../../shared/gift.ts";

export const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  // Stops proxies that honour it from buffering the stream.
  "X-Accel-Buffering": "no",
};

export const KEEP_ALIVE = ": keep-alive\n\n";

/** JSON never contains a raw newline, so each event is exactly one `data:` line. */
export function formatEvent(event: GenerateEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export interface EventSink {
  /** False once the stream has ended or the client has gone. */
  readonly open: boolean;
  /** Sends an event. Ignored after the closing `done` or `error`. */
  send(event: GenerateEvent): void;
}

export type StreamJob = (sink: EventSink, signal: AbortSignal) => Promise<void>;

export interface SseOptions {
  /** Quiet time before a keep-alive comment. */
  keepAliveMs?: number;
  /** The request's own signal; aborts when the client disconnects. */
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

const UNAVAILABLE: GenerateEvent = {
  type: "error",
  code: "unavailable",
  message: "Something went wrong while making the gift. Please try again.",
};

/**
 * Responds at once with an event stream and runs `job` behind it. The job's
 * signal aborts when the client disconnects or cancels the body. If the job
 * finishes (or throws) without a closing event, an `unavailable` error closes
 * the stream, so every stream ends with exactly one `done` or `error`.
 */
export function sseResponse(job: StreamJob, options: SseOptions = {}): Response {
  const keepAliveMs = options.keepAliveMs ?? 10_000;
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ended = false;
  let closed = false;

  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const write = (text: string) => {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      clientGone();
      return;
    }
    stopTimer();
    timer = setTimeout(() => write(KEEP_ALIVE), keepAliveMs);
  };

  const finish = () => {
    if (closed) return;
    closed = true;
    stopTimer();
    try {
      controller?.close();
    } catch {
      // Already cancelled by the consumer.
    }
  };

  function clientGone() {
    if (closed) return;
    finish();
    abort.abort();
  }

  options.signal?.addEventListener("abort", clientGone, { once: true });

  const sink: EventSink = {
    get open() {
      return !closed && !ended;
    },
    send(event) {
      if (ended || closed) return;
      if (event.type === "done" || event.type === "error") ended = true;
      write(formatEvent(event));
    },
  };

  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      void Promise.resolve()
        .then(() => job(sink, abort.signal))
        .catch((error: unknown) => {
          // Never log the giver's text or model output: name and message only.
          if (!abort.signal.aborted) console.error("[gifts] job failed:", error instanceof Error ? error.name : "unknown");
        })
        .finally(() => {
          if (!ended) sink.send(UNAVAILABLE);
          options.signal?.removeEventListener("abort", clientGone);
          finish();
        });
    },
    cancel() {
      clientGone();
    },
  });

  return new Response(body, { status: 200, headers: { ...SSE_HEADERS, ...options.headers } });
}

/** Resolves after `ms`, or at once (without throwing) when `signal` aborts. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
