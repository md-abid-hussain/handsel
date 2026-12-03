/**
 * Reads server-sent events out of a streamed POST response, chunk by chunk.
 *
 * The gift contract puts one complete JSON object on each `data:` line, so
 * every data line is handed over as soon as its line ends; blank lines
 * (event separators) are fine and simply skipped. Lines starting with `:`
 * are keep-alive comments. Other fields (`event:`, `id:`, `retry:`) are
 * ignored. A line may arrive split across any number of chunks, including
 * between the `\r` and `\n` of a CRLF.
 */
export interface SseParser {
  /** Feeds the next piece of decoded text. */
  push(chunk: string): void;
  /** The stream ended: handles a last line that had no line break. */
  end(): void;
}

export function createSseParser(onData: (data: string) => void): SseParser {
  let buffer = "";
  /** The previous chunk ended in `\r`, so a leading `\n` belongs to it. */
  let pendingCR = false;

  function handleLine(line: string) {
    if (line === "" || line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== "data") return;
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (value !== "") onData(value);
  }

  return {
    push(chunk) {
      let text = chunk;
      if (pendingCR && text.startsWith("\n")) text = text.slice(1);
      pendingCR = false;
      buffer += text;

      let start = 0;
      for (let i = 0; i < buffer.length; i++) {
        const c = buffer[i];
        if (c !== "\n" && c !== "\r") continue;
        handleLine(buffer.slice(start, i));
        if (c === "\r") {
          if (i + 1 === buffer.length) pendingCR = true;
          else if (buffer[i + 1] === "\n") i++;
        }
        start = i + 1;
      }
      buffer = buffer.slice(start);
    },
    end() {
      if (buffer !== "") handleLine(buffer);
      buffer = "";
      pendingCR = false;
    },
  };
}
