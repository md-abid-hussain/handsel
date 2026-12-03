/**
 * Uploads and serving of photos and voice notes.
 *
 *   POST /uploads?kind=photo|voice   raw file body -> 201 { key }
 *   GET  /media/:key                 the bytes, cached for a year at the edge
 */
import type { Hono } from "hono";
import type { GiftsContext } from "./context.ts";
import { json, retryAfter } from "./http.ts";
import { DailyCap, WindowLimiter } from "./limits.ts";
import { claimants, MEDIA_LIMITS, readCapped, sniffMedia } from "./media.ts";

export interface MediaRouteOptions {
  uploadLimit: { limit: number; windowMs: number };
  /** Uploads per UTC day across everyone: a brake on storage use. */
  uploadDailyCap: number;
}

/**
 * One hour, in browsers and at the edge. A file never changes, so it could be
 * cached for a year, but a deleted gift's photos must stop being served: with
 * no purge on delete yet, the cache time is how long a deleted file can still
 * be fetched by someone who already has its URL. The tags let a purge target
 * one file or one gift's files (`Netlify-Cache-Tag`).
 */
export const MEDIA_CACHE = "public, max-age=3600";

export function mediaCacheTags(key: string, giftIds: readonly string[]): string {
  return ["gift-media", `media-${key}`, ...giftIds.map((id) => `gift-${id}`)].join(",");
}

/** One `bytes=a-b` range, or null for none, or "invalid". */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "") {
    // Suffix range: the last N bytes.
    const n = Number(m[2]);
    if (n === 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

export function registerMediaRoutes(app: Hono, ctx: GiftsContext, options: MediaRouteOptions): void {
  // In memory: these reset whenever the server restarts.
  const uploads = new WindowLimiter(options.uploadLimit.limit, options.uploadLimit.windowMs);
  const daily = new DailyCap(options.uploadDailyCap);

  app.post("/uploads", async (c) => {
    const kind = c.req.query("kind");
    if (kind !== "photo" && kind !== "voice") {
      return json(c, { error: "bad_request", issues: [{ path: "kind", code: "invalid" }] }, 400);
    }
    const now = ctx.now();
    const limit = uploads.take(ctx.clientIp(c.req.raw), now);
    if (!limit.ok) return json(c, { error: "rate_limited" }, 429, retryAfter(limit.retryAfterMs));
    if (daily.remaining(now) === 0) return json(c, { error: "rate_limited" }, 429, retryAfter(3_600_000));
    const max = MEDIA_LIMITS[kind];
    const declared = Number(c.req.header("content-length"));
    if (Number.isFinite(declared) && declared > max) return json(c, { error: "too_large", maxBytes: max }, 413);
    const read = await readCapped(c.req.raw.body, max);
    if (!read.ok) {
      return read.reason === "too_large"
        ? json(c, { error: "too_large", maxBytes: max }, 413)
        : json(c, { error: "bad_request", issues: [{ path: "body", code: "empty" }] }, 400);
    }
    // The bytes decide the type; the request's Content-Type is not trusted.
    const sniffed = sniffMedia(read.bytes);
    if (!sniffed || sniffed.kind !== kind) return json(c, { error: "unsupported_type" }, 415);
    daily.take(now);
    const meta = await ctx.media.put(read.bytes, sniffed);
    return json(c, { key: meta.key }, 201);
  });

  app.get("/media/:key", async (c) => {
    const key = c.req.param("key");
    const meta = await ctx.media.meta(key);
    const bytes = meta ? await ctx.media.bytes(key) : null;
    if (!meta || !bytes) return json(c, { error: "not_found" }, 404);

    const headers: Record<string, string> = {
      "Content-Type": meta.contentType,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      // Never run as a page, whatever happens to be in the file.
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Accept-Ranges": "bytes",
      "Cache-Control": MEDIA_CACHE,
      "Netlify-CDN-Cache-Control": MEDIA_CACHE,
      "Netlify-Cache-Tag": mediaCacheTags(key, claimants(meta)),
    };
    const range = parseRange(c.req.header("range"), bytes.byteLength);
    if (range === "invalid") {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${bytes.byteLength}` } });
    }
    if (range) {
      // Partial answers (Safari asks for audio this way) are not kept at the edge.
      const part = bytes.slice(range.start, range.end + 1);
      return new Response(part, {
        status: 206,
        headers: {
          ...headers,
          "Netlify-CDN-Cache-Control": "no-store",
          "Content-Range": `bytes ${range.start}-${range.end}/${bytes.byteLength}`,
          "Content-Length": String(part.byteLength),
        },
      });
    }
    return new Response(bytes.slice(), { status: 200, headers: { ...headers, "Content-Length": String(bytes.byteLength) } });
  });
}
