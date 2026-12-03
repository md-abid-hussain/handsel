import { describe, expect, it } from "vitest";
import { formatEvent, KEEP_ALIVE, pause, sseResponse } from "../../netlify/server/gifts/sse.ts";
import { parseSse, readSse } from "./helpers.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("SSE framing", () => {
  it("writes one data line per event, newlines escaped", () => {
    const text = formatEvent({ type: "letter-delta", text: "Dear Ammi,\n\nhello\r\n" });
    expect(text).toBe('data: {"type":"letter-delta","text":"Dear Ammi,\\n\\nhello\\r\\n"}\n\n');
    expect(KEEP_ALIVE).toBe(": keep-alive\n\n");
  });

  it("streams events in order and closes after the job", async () => {
    const res = sseResponse(async (sink) => {
      sink.send({ type: "step", step: "wrapping", status: "started" });
      sink.send({ type: "letter-delta", text: "hi" });
      sink.send({ type: "error", code: "unavailable", message: "x" });
    });
    expect(res.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    const { events } = await readSse(res);
    expect(events.map((e) => e.type)).toEqual(["step", "letter-delta", "error"]);
  });

  it("ignores anything sent after the closing event", async () => {
    const res = sseResponse(async (sink) => {
      sink.send({ type: "error", code: "declined", message: "no" });
      expect(sink.open).toBe(false);
      sink.send({ type: "letter-delta", text: "late" });
      sink.send({ type: "error", code: "unavailable", message: "twice" });
    });
    const { events } = await readSse(res);
    expect(events).toEqual([{ type: "error", code: "declined", message: "no" }]);
  });

  it("closes with unavailable when the job ends without a closing event or throws", async () => {
    const quiet = await readSse(sseResponse(async () => {}));
    expect(quiet.events).toEqual([expect.objectContaining({ type: "error", code: "unavailable" })]);
    const thrown = await readSse(
      sseResponse(async (sink) => {
        sink.send({ type: "step", step: "letter", status: "started" });
        throw new Error("boom");
      }),
    );
    expect(thrown.events.map((e) => e.type)).toEqual(["step", "error"]);
  });

  it("sends keep-alive comments only while quiet", async () => {
    const res = sseResponse(
      async (sink) => {
        sink.send({ type: "step", step: "wrapping", status: "started" });
        await wait(70);
        sink.send({ type: "step", step: "wrapping", status: "done" });
        sink.send({ type: "error", code: "unavailable", message: "x" });
      },
      { keepAliveMs: 20 },
    );
    const raw = await res.text();
    const { comments, events } = parseSse(raw);
    expect(comments.length).toBeGreaterThanOrEqual(2);
    expect(comments.length).toBeLessThanOrEqual(4);
    expect(events).toHaveLength(3);
    // Comments come only between the first and second event.
    expect(raw.indexOf(": keep-alive")).toBeGreaterThan(raw.indexOf("started"));
    expect(raw.lastIndexOf(": keep-alive")).toBeLessThan(raw.indexOf('"done"'));
  });

  it("aborts the job's signal when the body is cancelled", async () => {
    let jobSignal: AbortSignal | null = null;
    const res = sseResponse(async (sink, signal) => {
      jobSignal = signal;
      sink.send({ type: "step", step: "wrapping", status: "started" });
      await pause(10_000, signal);
    });
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(jobSignal!.aborted).toBe(true);
  });

  it("aborts the job's signal when the request signal aborts", async () => {
    const request = new AbortController();
    let jobSignal: AbortSignal | null = null;
    const res = sseResponse(
      async (sink, signal) => {
        jobSignal = signal;
        sink.send({ type: "step", step: "wrapping", status: "started" });
        await pause(10_000, signal);
      },
      { signal: request.signal },
    );
    const reader = res.body!.getReader();
    await reader.read();
    request.abort();
    expect(jobSignal!.aborted).toBe(true);
    const next = await reader.read();
    expect(next.done).toBe(true);
  });
});

describe("pause", () => {
  it("resolves early when aborted", async () => {
    const controller = new AbortController();
    const started = Date.now();
    const p = pause(10_000, controller.signal);
    controller.abort();
    await p;
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
