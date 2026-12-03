/** Small HTTP helpers shared by the gift routes. */
import { getContext } from "@netlify/server";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { z } from "zod";

export const NO_STORE = { "Cache-Control": "no-store" };
/** JSON request bodies; uploads have their own, larger caps. */
export const MAX_BODY_BYTES = 64 * 1024;

export function json(c: Context, body: unknown, status: ContentfulStatusCode = 200, headers: Record<string, string> = {}): Response {
  return c.json(body, status, { ...NO_STORE, ...headers });
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Reads and validates a JSON body. Issue paths are reported; the sender's text is not echoed. */
export async function readBody<S extends z.ZodType>(c: Context, schema: S): Promise<Parsed<z.infer<S>>> {
  let raw: unknown;
  try {
    raw = JSON.parse(await c.req.text());
  } catch {
    return { ok: false, response: json(c, { error: "bad_json" }, 400) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), code: i.code }));
    return { ok: false, response: json(c, { error: "bad_request", issues }, 400) };
  }
  return { ok: true, data: parsed.data };
}

/**
 * The caller's IP from the Netlify request context, else forwarding headers.
 * Used only to key rate limits: it can be spoofed outside the platform, so
 * nothing else may depend on it.
 */
export function defaultClientIp(request: Request): string {
  try {
    const ip = getContext().ip;
    if (ip) return ip;
  } catch {
    // Not inside a Netlify Server request (tests, scripts).
  }
  const headers = request.headers;
  return (
    headers.get("x-nf-client-connection-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headers.get("x-real-ip") ??
    "unknown"
  );
}

export function retryAfter(ms: number): Record<string, string> {
  return { "Retry-After": String(Math.max(1, Math.ceil(ms / 1000))) };
}
