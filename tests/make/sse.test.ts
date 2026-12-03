import { describe, expect, it } from "vitest";
import { createSseParser } from "../../src/make/sse";

function collect(chunks: string[], end = true): string[] {
  const out: string[] = [];
  const parser = createSseParser((data) => out.push(data));
  for (const chunk of chunks) parser.push(chunk);
  if (end) parser.end();
  return out;
}

const A = '{"type":"step","step":"letter","status":"started"}';
const B = '{"type":"letter-delta","text":"Dear "}';
const STREAM = `data: ${A}\n\ndata: ${B}\n\n`;

describe("createSseParser", () => {
  it("reads whole events from one chunk", () => {
    expect(collect([STREAM])).toEqual([A, B]);
  });

  it("reads events split at every possible place", () => {
    for (let cut = 1; cut < STREAM.length; cut++) {
      expect(collect([STREAM.slice(0, cut), STREAM.slice(cut)])).toEqual([A, B]);
    }
  });

  it("reads events fed one character at a time", () => {
    expect(collect(STREAM.split(""))).toEqual([A, B]);
  });

  it("reads several events in one chunk", () => {
    const many = `data: ${A}\n\ndata: ${B}\n\ndata: ${A}\n\n`;
    expect(collect([many])).toEqual([A, B, A]);
  });

  it("ignores comments, including keep-alives between events", () => {
    expect(collect([`: ok\n\n: keep-alive\ndata: ${A}\n\n:\n\n`])).toEqual([A]);
  });

  it("ignores other fields and empty data", () => {
    expect(collect([`event: message\nid: 4\nretry: 1000\ndata:\ndata: ${A}\n\n`])).toEqual([A]);
  });

  it("accepts data with no space after the colon", () => {
    expect(collect([`data:${A}\n\n`])).toEqual([A]);
  });

  it("handles CRLF, even when split between the CR and the LF", () => {
    const crlf = `data: ${A}\r\n\r\ndata: ${B}\r\n\r\n`;
    const at = crlf.indexOf("\r") + 1;
    expect(collect([crlf.slice(0, at), crlf.slice(at)])).toEqual([A, B]);
    expect(collect([`data: ${A}\rdata: ${B}\r`])).toEqual([A, B]);
  });

  it("keeps a trailing partial line until more arrives", () => {
    const out: string[] = [];
    const parser = createSseParser((data) => out.push(data));
    parser.push(`data: ${A}\n\ndata: {"type":"letter-del`);
    expect(out).toEqual([A]);
    parser.push(`ta","text":"Dear "}\n\n`);
    expect(out).toEqual([A, B]);
  });

  it("hands over a last line with no line break when the stream ends", () => {
    expect(collect([`data: ${A}\n\ndata: ${B}`])).toEqual([A, B]);
    expect(collect([`data: ${A}\n\ndata: ${B}`], false)).toEqual([A]);
  });
});
